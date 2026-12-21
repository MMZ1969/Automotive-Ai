// components/SocialSignIn.tsx — "Continue with Apple / Google" (1.0.33).
// Login screen: existing accounts sign straight in; a brand-new person is asked
// DIYer or Mechanic (Alert) and agrees to the terms there. Create Account
// screen: uses the role picker, referral code and terms checkbox above it.
// Backend: POST /api/auth/social (backend/src/auth/social.controller.js).
import { useAuth } from "@context/AuthContext";
import { useTheme } from "@context/ThemeContext";
import {
  AppleAuthentication,
  appleAvailable,
  getAppleToken,
  getGoogleToken,
  googleConfigured,
  GoogleSigninButton,
  SocialProvider,
  SocialToken,
} from "@lib/socialAuth";
import { track } from "@lib/track";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";

type Props = {
  screen: "login" | "register";
  role?: "DIYER" | "MECHANIC";
  referralCode?: string;
  agreedToTerms?: boolean;
};

export default function SocialSignIn({ screen, role, referralCode, agreedToTerms }: Props) {
  const { socialLogin } = useAuth();
  const { colors } = useTheme();
  const [showApple, setShowApple] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { appleAvailable().then(setShowApple); }, []);

  if (!showApple && !googleConfigured) return null;

  const finish = async (provider: SocialProvider, tok: SocialToken, chosenRole?: "DIYER" | "MECHANIC") => {
    const res = await socialLogin({
      provider,
      idToken: tok.idToken,
      authorizationCode: tok.authorizationCode,
      name: tok.name,
      role: chosenRole,
      referralCode: referralCode?.trim() || undefined,
      agreedToTerms: chosenRole ? true : undefined,
    });
    track("social_ok", { provider, created: !!res.created, role: res.user?.role });
    if (res.created) {
      // Keep onboarding-funnel.js rows comparable: a social signup is a
      // submit + created account + logged in, with no code screen.
      track("register_submit", { role: res.user?.role, via: provider });
      track("register_ok", { role: res.user?.role, via: provider });
      track("verified", { via: provider });
    }
    // Navigation: RouteGuard in app/_layout.tsx moves a logged-in user on.
  };

  const run = async (provider: SocialProvider) => {
    if (busy) return;
    if (screen === "register" && !agreedToTerms) {
      Alert.alert("Terms Required", "You must agree to the Terms of Service and Community Guidelines to create an account.");
      return;
    }
    track("social_tap", { provider, screen });
    setBusy(true);
    let tok: SocialToken | null = null;
    try {
      tok = provider === "apple" ? await getAppleToken() : await getGoogleToken();
      if (!tok) { track("social_cancel", { provider }); return; }
      await finish(provider, tok, screen === "register" ? role : undefined);
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.needsRole && tok) {
        const t = tok;
        track("social_role_prompt", { provider });
        Alert.alert(
          "Create your AutoAI account",
          "Do you work on your own car, or other people's? By continuing you agree to the Terms of Service and Privacy Policy.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "DIYer", onPress: () => finish(provider, t, "DIYER").catch(showError(provider)) },
            { text: "Mechanic", onPress: () => finish(provider, t, "MECHANIC").catch(showError(provider)) },
          ]
        );
      } else {
        showError(provider)(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const showError = (provider: SocialProvider) => (err: any) => {
    const msg = err?.response?.data?.message;
    track("social_error", { provider, reason: String(msg || err?.code || err?.message || "unknown").slice(0, 80) });
    console.warn("SOCIAL SIGN-IN ERROR:", provider, err?.code || "", err?.message || err);
    Alert.alert("Sign-in failed", msg || "Something went wrong. Please try again, or use your email instead.");
  };

  return (
    <View style={{ width: "100%", marginVertical: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 14 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        <Text style={{ color: colors.textMuted, marginHorizontal: 10, fontSize: 13 }}>or</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      </View>

      {showApple && AppleAuthentication && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
          cornerRadius={12}
          style={{ width: "100%", height: 50, marginBottom: 12, opacity: busy ? 0.5 : 1 }}
          onPress={() => run("apple")}
        />
      )}

      {googleConfigured && GoogleSigninButton && (
        <GoogleSigninButton
          size={GoogleSigninButton.Size.Wide}
          color={GoogleSigninButton.Color.Light}
          disabled={busy}
          onPress={() => run("google")}
          style={{ width: "100%", height: 52, marginBottom: 4 }}
        />
      )}

      {busy && <ActivityIndicator color={colors.blue} style={{ marginTop: 8 }} />}
    </View>
  );
}
