// src/lib/appleTokens.js — Sign in with Apple server-to-server calls (1.0.33).
//
// Apple requires apps that offer Sign in with Apple to revoke the user's Apple
// tokens when they delete their account. That needs a refresh token, which we
// get by trading the one-time authorizationCode the app sends at sign-in
// (valid ~5 minutes, single use). Both calls authenticate with a short-lived
// "client secret" JWT signed by our Sign in with Apple key (.p8).
//
// Env (Railway):
//   APPLE_TEAM_ID      e.g. 3UW3K4WZR7
//   APPLE_KEY_ID       Key ID of the Sign in with Apple key
//   APPLE_PRIVATE_KEY  full contents of the .p8 file (BEGIN/END lines included;
//                      literal "\n" sequences are turned into line breaks)
//   APPLE_CLIENT_ID    optional, defaults to the bundle ID app.automotiveai
// Without them everything here is a logged no-op: sign-in and account deletion
// keep working; tokens just aren't stored/revoked.
import crypto from "crypto";
import { importPKCS8, SignJWT } from "jose";

// jose 6 needs the Web Crypto global; older Node on Railway doesn't expose it.
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;

const CLIENT_ID = process.env.APPLE_CLIENT_ID || "app.automotiveai";

export function appleTokensConfigured() {
  return !!(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

// Rebuild a clean PEM from however the .p8 was pasted: with or without the
// BEGIN/END lines, quotes, literal "\n", or line breaks turned into spaces.
function normalizePem(raw) {
  const b64 = raw
    .replace(/\\n/g, "\n")
    .replace(/-----(BEGIN|END) [A-Z ]*-----/g, "")
    .replace(/[^A-Za-z0-9+/=]/g, "");
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----`;
}

let keyPromise = null;
async function clientSecret() {
  if (!keyPromise) {
    keyPromise = importPKCS8(normalizePem(process.env.APPLE_PRIVATE_KEY), "ES256").catch((e) => { keyPromise = null; throw e; });
  }
  const key = await keyPromise;
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: process.env.APPLE_KEY_ID })
    .setIssuer(process.env.APPLE_TEAM_ID)
    .setSubject(CLIENT_ID)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
}

async function applePost(path, fields) {
  const body = new URLSearchParams({ client_id: CLIENT_ID, client_secret: await clientSecret(), ...fields });
  const res = await fetch(`https://appleid.apple.com${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

// Trade the sign-in authorizationCode for a refresh token. Returns null on failure.
export async function exchangeAppleCode(code) {
  if (!appleTokensConfigured() || !code) return null;
  try {
    const data = await applePost("/auth/token", { code, grant_type: "authorization_code" });
    return data.refresh_token || null;
  } catch (err) {
    console.error(`APPLE CODE EXCHANGE FAILED | ${err.message}`);
    return null;
  }
}

// Revoke on account deletion. Never throws: deletion goes ahead either way.
export async function revokeAppleToken(refreshToken, userId) {
  if (!refreshToken) return;
  if (!appleTokensConfigured()) {
    console.error(`APPLE REVOKE SKIPPED (not configured) | user=${userId}`);
    return;
  }
  try {
    await applePost("/auth/revoke", { token: refreshToken, token_type_hint: "refresh_token" });
    console.log(`APPLE REVOKED | user=${userId}`);
  } catch (err) {
    console.error(`APPLE REVOKE FAILED | user=${userId} | ${err.message}`);
  }
}

// Startup self-check: sign one client secret so a bad key shows up in the
// deploy logs instead of on the first account deletion. No network call.
if (appleTokensConfigured()) {
  clientSecret()
    .then(() => console.log(`APPLE KEY OK | kid=${process.env.APPLE_KEY_ID} | team=${process.env.APPLE_TEAM_ID}`))
    .catch((err) => console.error(`APPLE KEY BAD | ${err.message} | base64 chars=${normalizePem(process.env.APPLE_PRIVATE_KEY).replace(/-----[^-]+-----|\s/g, "").length} (a .p8 is about 200)`));
}
