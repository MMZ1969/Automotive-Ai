// src/auth/social.controller.js
// POST /api/auth/social — Sign in with Apple / Google (added 12/13 for 1.0.33).
//
// Body: { provider: "google" | "apple", idToken, authorizationCode? (Apple), role?, name?, referralCode?, agreedToTerms? }
//
// 1. Verify the provider's ID token (signature via the provider's public keys,
//    issuer, audience, expiry) with `jose`. Nothing from the client is trusted
//    except what's inside a valid token, plus role/name/referralCode for new
//    accounts.
// 2. Existing account with this googleId/appleId → log in.
// 3. Existing account with the same email (case-insensitive or same inbox per
//    emailNormalize) → link the provider and log in. Google/Apple already
//    proved the email, so an unverified account becomes verified. If it was
//    unverified, its password is replaced with a random one: someone could
//    have registered this address without owning the inbox (pre-account
//    takeover), and their password must not keep working.
// 4. No account → needs a role and terms. Without them we answer 409
//    { needsRole: true } and the app asks "DIYer or Mechanic?", then resends.
//    New accounts get a random password (they can set one via Forgot
//    Password), emailVerified: true, and no code email.
//
// Env (Railway):
//   GOOGLE_CLIENT_IDS  comma-separated OAuth client IDs whose tokens we accept
//                      (the Web client ID — the app sets it as webClientId, so
//                      Google ID tokens carry it as `aud` on iOS and Android —
//                      plus the iOS client ID to be safe).
//   APPLE_AUDIENCES    optional, comma-separated; defaults to the bundle ID.
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { normalizeEmail } from "../lib/emailNormalize.js";
import prisma from "../lib/prisma.js";
import { signToken } from "../lib/authToken.js";
import { exchangeAppleCode } from "../lib/appleTokens.js";

// jose 6 uses the Web Crypto global (globalThis.crypto). Older Node versions
// (Railway's runtime) don't expose it by default — every token check failed
// with "crypto is not defined" on 12/13. Node's own implementation fills it in.
if (!globalThis.crypto) globalThis.crypto = crypto.webcrypto;

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const APPLE_JWKS = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));

const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
const GOOGLE_AUDIENCES = list(process.env.GOOGLE_CLIENT_IDS);
const APPLE_AUDIENCES = list(process.env.APPLE_AUDIENCES || "app.automotiveai");

const PROVIDER_FIELD = { google: "googleId", apple: "appleId" };

// Apple: trade the one-time authorizationCode for a refresh token and keep it,
// so account deletion can revoke it (Apple requirement). Runs after the
// response so sign-in isn't slowed down; failures are only logged.
function saveAppleRefreshToken(provider, code, userId) {
  if (provider !== "apple" || typeof code !== "string" || !code) return;
  exchangeAppleCode(code)
    .then((token) => token && prisma.user.update({ where: { id: userId }, data: { appleRefreshToken: token } }))
    .then((r) => r && console.log(`APPLE TOKEN SAVED | user=${userId}`))
    .catch((e) => console.error(`APPLE TOKEN SAVE FAILED | user=${userId} | ${e.message}`));
}
const ROLES = ["DIYER", "MECHANIC"];

// Same filter as register() — keeps Google display names off the leaderboard
// if they'd fail the username check there.
const BANNED_WORDS = [
  "fuck", "shit", "ass", "bitch", "dick", "cock", "pussy",
  "cunt", "bastard", "nigger", "nigga", "faggot", "retard",
  "whore", "slut", "piss", "crap", "douche",
];
const isProfane = (t) => !!t && BANNED_WORDS.some((w) => t.toLowerCase().includes(w));

class AuthError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

async function verifyProviderToken(provider, idToken) {
  if (typeof idToken !== "string" || idToken.length < 20) throw new AuthError(400, "Sign-in failed. Please try again.");
  try {
    if (provider === "google") {
      if (!GOOGLE_AUDIENCES.length) throw new AuthError(503, "Google sign-in isn't set up yet.");
      const { payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: GOOGLE_AUDIENCES,
      });
      const verified = payload.email_verified === true || payload.email_verified === "true";
      return { sub: String(payload.sub), email: verified ? payload.email : null, name: payload.name || payload.given_name || null };
    }
    const { payload } = await jwtVerify(idToken, APPLE_JWKS, {
      issuer: "https://appleid.apple.com",
      audience: APPLE_AUDIENCES,
    });
    // Apple only issues verified emails (real or a privaterelay.appleid.com relay).
    return { sub: String(payload.sub), email: payload.email || null, name: null };
  } catch (err) {
    if (err instanceof AuthError) throw err;
    console.error(`SOCIAL TOKEN INVALID | ${provider} | ${err?.code || ""} ${err?.message || err}`);
    throw new AuthError(401, "Sign-in failed. Please try again.");
  }
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    profilePhoto: user.profilePhoto,
    repPoints: user.repPoints,
    isAdmin: user.isAdmin,
    location: user.location,
    isVerified: user.isVerified,
    isCertified: user.isCertified,
    isBanned: user.isBanned,
    hasCompletedOnboarding: user.hasCompletedOnboarding,
    referralCode: user.referralCode,
  };
}

async function isBannedEmail(emailNormalized) {
  const rows = await prisma.bannedEmail.findMany({ select: { email: true } });
  return rows.some((b) => normalizeEmail(b.email) === emailNormalized);
}

async function newReferralCode() {
  for (let i = 0; i < 6; i++) {
    const code = crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
    if (!(await prisma.user.findUnique({ where: { referralCode: code } }))) return code;
  }
  return null;
}

function pickName(...candidates) {
  for (const c of candidates) {
    const n = typeof c === "string" ? c.replace(/\s+/g, " ").trim().slice(0, 30) : "";
    if (n.length >= 2 && !isProfane(n)) return n;
  }
  return "Driver";
}

export const socialAuth = async (req, res) => {
  const provider = req.body?.provider;
  try {
    const field = PROVIDER_FIELD[provider];
    if (!field) return res.status(400).json({ message: "Unknown sign-in provider." });

    const claims = await verifyProviderToken(provider, req.body.idToken);
    const randomPasswordHash = () => bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);

    // 2. Known provider account.
    let user = await prisma.user.findUnique({ where: { [field]: claims.sub } });

    // 3. Same email → link.
    if (!user && claims.email) {
      const emailNormalized = normalizeEmail(claims.email);
      const match =
        (await prisma.user.findFirst({ where: { email: { equals: claims.email.trim(), mode: "insensitive" } } })) ||
        (await prisma.user.findFirst({ where: { emailNormalized } }));
      if (match) {
        if (match[field] && match[field] !== claims.sub) {
          return res.status(409).json({ message: `This email is already linked to a different ${provider === "apple" ? "Apple ID" : "Google account"}. Log in with your email and password instead.` });
        }
        const data = { [field]: claims.sub };
        if (!match.emailVerified) {
          data.emailVerified = true;
          data.verificationToken = null;
          data.verificationCodeExpiry = null;
          data.password = await randomPasswordHash(); // see header: unverified owner may not be the inbox owner
        }
        user = await prisma.user.update({ where: { id: match.id }, data });
        console.log(`SOCIAL LINK | ${provider} | user=${user.id}${match.emailVerified ? "" : " | was unverified"}`);
      }
    }

    if (user) {
      if (user.isBanned) return res.status(403).json({ message: "This account has been banned." });
      res.json({ token: signToken(user), user: publicUser(user), created: false });
      saveAppleRefreshToken(provider, req.body.authorizationCode, user.id);
      return;
    }

    // 4. New account.
    if (!claims.email) {
      return res.status(400).json({ message: "We couldn't get an email address from that account. Please sign up with your email instead." });
    }
    const emailNormalized = normalizeEmail(claims.email);
    if (await isBannedEmail(emailNormalized)) {
      return res.status(403).json({ message: "This email address is not permitted to register." });
    }

    const role = typeof req.body.role === "string" ? req.body.role.toUpperCase() : "";
    if (!ROLES.includes(role)) {
      return res.status(409).json({ needsRole: true, message: "Choose DIYer or Mechanic to finish creating your account." });
    }
    if (req.body.agreedToTerms !== true) {
      return res.status(400).json({ message: "You must agree to the Terms of Service to create an account." });
    }

    let referredById = null;
    const cleanReferralCode = typeof req.body.referralCode === "string" ? req.body.referralCode.replace(/\s+/g, "").toUpperCase() : "";
    if (cleanReferralCode) {
      const referrer = await prisma.user.findUnique({ where: { referralCode: cleanReferralCode }, select: { id: true, email: true } });
      if (referrer && normalizeEmail(referrer.email) !== emailNormalized) referredById = referrer.id;
    }

    const created = await prisma.user.create({
      data: {
        email: claims.email.trim(),
        emailNormalized,
        password: await randomPasswordHash(),
        name: pickName(req.body.name, claims.name, claims.email.split("@")[0]),
        role,
        emailVerified: true,
        [field]: claims.sub,
        referredById,
        referralCode: await newReferralCode(),
      },
    });
    console.log(`SOCIAL SIGNUP | ${provider} | user=${created.id} | ${role}`);
    res.json({ token: signToken(created), user: publicUser(created), created: true });
    saveAppleRefreshToken(provider, req.body.authorizationCode, created.id);
    return;
  } catch (err) {
    if (err instanceof AuthError) return res.status(err.status).json({ message: err.message, ...err.extra });
    console.error(`SOCIAL AUTH ERROR | ${provider} |`, err);
    return res.status(500).json({ message: "Server error" });
  }
};
