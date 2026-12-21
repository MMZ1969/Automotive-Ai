// lib/socialAuth.ts — get an ID token from Apple or Google (1.0.33).
// The backend (POST /api/auth/social) verifies it; nothing here is trusted.
// Each getter returns null when the person closes the sheet.
import Constants from "expo-constants";
import { Platform } from "react-native";

// Native modules are loaded inside try/catch: an app binary built without one
// (an old dev build, a store build from before 1.0.33) must not crash the
// Login/Create Account screens — the button just stays hidden.
let AppleAuthentication: typeof import("expo-apple-authentication") | null = null;
try { AppleAuthentication = require("expo-apple-authentication"); } catch (e) { console.warn("expo-apple-authentication not in this build"); }
let G: typeof import("@react-native-google-signin/google-signin") | null = null;
try { G = require("@react-native-google-signin/google-signin"); } catch (e) { console.warn("google-signin not in this build"); }

export { AppleAuthentication };
export const GoogleSigninButton = G?.GoogleSigninButton ?? null;

export type SocialProvider = "apple" | "google";
export type SocialToken = { idToken: string; name?: string; authorizationCode?: string };

const extra: any = Constants.expoConfig?.extra || {};
const GOOGLE_WEB_CLIENT_ID: string | undefined = extra.googleWebClientId;
const GOOGLE_IOS_CLIENT_ID: string | undefined = extra.googleIosClientId;

// Google needs the Web client ID (idToken audience) on both platforms; iOS
// also needs its own client. Hide the button until app.config.js has them.
export const googleConfigured = !!G && !!GOOGLE_WEB_CLIENT_ID && (Platform.OS !== "ios" || !!GOOGLE_IOS_CLIENT_ID);

let googleReady = false;
function configureGoogle() {
  if (googleReady || !googleConfigured || !G) return;
  G.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID });
  googleReady = true;
}

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios" || !AppleAuthentication) return false;
  try { return await AppleAuthentication.isAvailableAsync(); } catch { return false; }
}

export async function getAppleToken(): Promise<SocialToken | null> {
  if (!AppleAuthentication) throw new Error("Apple sign-in not in this build");
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!cred.identityToken) throw new Error("Apple returned no identity token");
    // Apple sends the name only the very first time someone signs in to the app.
    const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(" ") || undefined;
    // authorizationCode: one-time, ~5 min; the server trades it for a refresh
    // token so account deletion can revoke Sign in with Apple (Apple rule).
    return { idToken: cred.identityToken, name, authorizationCode: cred.authorizationCode || undefined };
  } catch (e: any) {
    if (e?.code === "ERR_REQUEST_CANCELED") return null;
    throw e;
  }
}

export async function getGoogleToken(): Promise<SocialToken | null> {
  if (!G) throw new Error("Google sign-in not in this build");
  const { GoogleSignin, isCancelledResponse, isErrorWithCode, isSuccessResponse, statusCodes } = G;
  configureGoogle();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (isCancelledResponse(res)) return null;
    if (!isSuccessResponse(res) || !res.data.idToken) throw new Error("Google returned no ID token");
    const token = { idToken: res.data.idToken, name: res.data.user?.name || undefined };
    // Sign out of the Google SDK (not of AutoAI) so the account picker shows
    // next time — shared phones, or someone with several Google accounts.
    GoogleSignin.signOut().catch(() => {});
    return token;
  } catch (e: any) {
    if (isErrorWithCode(e) && e.code === statusCodes.IN_PROGRESS) return null;
    throw e;
  }
}
