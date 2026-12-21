import SocialSignIn from "@components/SocialSignIn";
import { useAuth } from "@context/AuthContext";
import { useTheme } from "@context/ThemeContext";
import { suggestEmailFix } from "@lib/emailTypo";
import { track } from "@lib/track";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Linking, Text, TextInput, TouchableOpacity, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

// Same rule as the server (validatePassword in backend auth.controller.js).
// 1.0.33: just 10+ characters. Number/symbol rules dropped after the 12/20
// funnel still showed 21 symbol and 9 number blocks with the checklist.
// Shown live under the field; key = the register_blocked reason logged.
const PASSWORD_RULES = [
  { key: "password_length", label: "10+ characters (a short phrase works)", ok: (p: string) => p.length >= 10, message: "Password must be at least 10 characters." },
];

export default function Register() {
  const { register } = useAuth();
  const { colors } = useTheme();
  const params = useLocalSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"DIYER" | "MECHANIC">("DIYER");
  const [loading, setLoading] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Pre-filled from an automotiveai://invite?code=XXXX deep link when
  // present (see app/invite.tsx), but always editable — someone can also
  // type a code in manually if a friend just told them verbally.
  const [referralCode, setReferralCode] = useState(
    typeof params.code === "string" ? params.code.toUpperCase() : ""
  );

  useEffect(() => { track("register_view"); }, []);

  const handleRegister = async (emailOverride?: string) => {
    const cleanEmail = (emailOverride ?? email).trim();
    if (!name || !cleanEmail || !password) { track("register_blocked", { reason: "missing_fields" }); Alert.alert("Missing fields", "All fields are required."); return; }
    // gmail.comn / gmail.coms etc. — the code would bounce and the person
    // would be stuck. Offer the one-tap fix before we create anything.
    const fix = suggestEmailFix(cleanEmail);
    if (fix) {
      track("register_blocked", { reason: "email_typo" });
      Alert.alert("Check your email", `Did you mean ${fix}?`, [
        { text: "Edit", style: "cancel" },
        { text: `Use ${fix}`, onPress: () => { setEmail(fix); handleRegister(fix); } },
      ]);
      return;
    }
    if (!agreedToTerms) { track("register_blocked", { reason: "terms" }); Alert.alert("Terms Required", "You must agree to the Terms of Service and Community Guidelines to create an account."); return; }
    const failed = PASSWORD_RULES.find((r) => !r.ok(password));
    if (failed) { track("register_blocked", { reason: failed.key }); Alert.alert("Weak Password", failed.message); return; }
    try {
      setLoading(true);
      track("register_submit", { role });
      await register({ name, email: cleanEmail, password, role, referralCode: referralCode.trim() || undefined });
    } catch (err: any) {
      if (err?.needsVerification) {
        track("register_ok", { role });
        // Verification code entry lives on its own persistent route now —
        // not local state here — so it survives this screen unmounting,
        // the app backgrounding, a force-close, anything. See
        // app/(auth)/verify-email.tsx.
        router.push({ pathname: "/(auth)/verify-email", params: { email: cleanEmail } });
      } else {
        // Show the server's reason ("Email already in use", "Please use a real,
        // permanent email address...") instead of axios's generic
        // "Request failed with status code 400".
        const serverMessage = err?.response?.data?.message || err?.response?.data?.error;
        track("register_error", { reason: String(serverMessage || err?.message || "unknown").slice(0, 80) });
        if (serverMessage === "Email already in use") {
          // 12/20 funnel: 11 hits — mostly people who already have an account.
          Alert.alert(
            "You already have an account",
            `${cleanEmail} is already signed up. Log in, or reset your password if you forgot it. Signed up with Apple or Google? Use that button instead.`,
            [
              { text: "Cancel", style: "cancel" },
              { text: "Forgot password", onPress: () => router.push({ pathname: "/forgot-password", params: { email: cleanEmail } }) },
              { text: "Log in", onPress: () => router.push({ pathname: "/(auth)/login", params: { email: cleanEmail } }) },
            ],
          );
        } else {
          Alert.alert("Registration failed", serverMessage || err.message || "Try again.");
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAwareScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 20, justifyContent: "center", flexGrow: 1 }} keyboardShouldPersistTaps="handled" bottomOffset={24}>
      <Text style={{ fontSize: 32, fontWeight: "bold", color: colors.text, marginBottom: 24, textAlign: "center" }}>Create Account</Text>

      <TextInput
        placeholder="Name" placeholderTextColor={colors.textMuted}
        style={{ backgroundColor: colors.input, color: colors.text, padding: 12, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}
        value={name} onChangeText={setName}
      />
      <TextInput
        placeholder="Email" placeholderTextColor={colors.textMuted}
        style={{ backgroundColor: colors.input, color: colors.text, padding: 12, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}
        value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
        autoCorrect={false} autoComplete="email" textContentType="emailAddress"
      />

      {/* PASSWORD WITH EYE */}
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: colors.input, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: colors.border }}>
        <TextInput
          placeholder="Password" placeholderTextColor={colors.textMuted}
          secureTextEntry={!showPassword}
          style={{ flex: 1, color: colors.text, padding: 12 }}
          value={password} onChangeText={setPassword}
        />
        <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ paddingHorizontal: 14 }}>
          <Text style={{ fontSize: 18 }}>{showPassword ? "🙈" : "👁️"}</Text>
        </TouchableOpacity>
      </View>

      {/* PASSWORD RULES — live checklist, visible before typing */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, marginTop: -4, marginBottom: 14, paddingHorizontal: 2 }}>
        {PASSWORD_RULES.map((r) => {
          const met = r.ok(password);
          return (
            <Text key={r.key} style={{ fontSize: 13, color: met ? colors.green : colors.textMuted, fontWeight: met ? "600" : "400" }}>
              {met ? "✓" : "○"} {r.label}
            </Text>
          );
        })}
      </View>

      {/* ROLE PICKER */}
      <Text style={{ color: colors.textSecondary, fontSize: 14, marginBottom: 10, marginTop: 4 }}>I am a...</Text>
      <View style={{ flexDirection: "row", gap: 10, marginBottom: 20 }}>
        <TouchableOpacity
          onPress={() => setRole("DIYER")}
          style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: "center", backgroundColor: role === "DIYER" ? colors.greenMuted ?? "#064e3b" : colors.input, borderWidth: 1, borderColor: role === "DIYER" ? colors.green : colors.border }}
        >
          <Text style={{ fontSize: 28, marginBottom: 6 }}>🔧</Text>
          <Text style={{ color: colors.text, fontWeight: "bold", fontSize: 16 }}>DIYer</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 3, textAlign: "center" }}>I work on my own car</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setRole("MECHANIC")}
          style={{ flex: 1, padding: 14, borderRadius: 10, alignItems: "center", backgroundColor: role === "MECHANIC" ? colors.blueMuted ?? "#1e3a8a" : colors.input, borderWidth: 1, borderColor: role === "MECHANIC" ? colors.blue : colors.border }}
        >
          <Text style={{ fontSize: 28, marginBottom: 6 }}>🏁</Text>
          <Text style={{ color: colors.text, fontWeight: "bold", fontSize: 16 }}>Mechanic</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 3, textAlign: "center" }}>I work on others' cars</Text>
        </TouchableOpacity>
      </View>

      {/* MECHANIC VERIFICATION NOTE */}
      {role === "MECHANIC" && (
        <View style={{ backgroundColor: colors.blueMuted ?? "#1e3a8a", borderWidth: 1, borderColor: colors.blue, borderRadius: 10, padding: 14, marginTop: -8, marginBottom: 20 }}>
          <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700", marginBottom: 4 }}>🏁 Get the Verified Badge</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 19 }}>
            After signing up, apply for verification in Settings to earn the verified badge, appear on the Near Me map, and get more job requests from drivers near you.
          </Text>
        </View>
      )}

      {/* REFERRAL CODE (optional) */}
      <Text style={{ color: colors.textSecondary, fontSize: 14, marginBottom: 8 }}>Referral Code (optional)</Text>
      <TextInput
        placeholder="Got a code from a friend?" placeholderTextColor={colors.textMuted}
        autoCapitalize="characters"
        style={{ backgroundColor: colors.input, color: colors.text, padding: 12, borderRadius: 8, marginBottom: 20, borderWidth: 1, borderColor: colors.border }}
        value={referralCode} onChangeText={setReferralCode}
      />

      {/* TERMS */}
      <TouchableOpacity onPress={() => setAgreedToTerms(!agreedToTerms)} style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 20, gap: 12 }}>
        <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: agreedToTerms ? colors.blue : colors.border, backgroundColor: agreedToTerms ? colors.blue : "transparent", justifyContent: "center", alignItems: "center", marginTop: 2 }}>
          {agreedToTerms && <Text style={{ color: "white", fontSize: 14, fontWeight: "700" }}>✓</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 20 }}>
            I agree to the{" "}
            <Text style={{ color: colors.blue, textDecorationLine: "underline" }} onPress={() => Linking.openURL("https://mmz1969.github.io/Automotive-Ai/terms.html")}>Terms of Service</Text>
            {" "}and{" "}
            <Text style={{ color: colors.blue, textDecorationLine: "underline" }} onPress={() => Linking.openURL("https://mmz1969.github.io/Automotive-Ai/privacy-policy.html")}>Privacy Policy</Text>
            . I understand there is zero tolerance for objectionable content or abusive behavior.
          </Text>
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        style={{ backgroundColor: loading || !agreedToTerms ? colors.card : colors.blue, padding: 16, borderRadius: 12, marginTop: 4 }}
        onPress={() => handleRegister()}
        disabled={loading || !agreedToTerms}
      >
        <Text style={{ color: "white", textAlign: "center", fontWeight: "bold", fontSize: 16 }}>{loading ? "Creating account..." : "Sign Up"}</Text>
      </TouchableOpacity>

      {/* CONTINUE WITH APPLE / GOOGLE (1.0.33) — uses the role, referral code and terms above */}
      <SocialSignIn screen="register" role={role} referralCode={referralCode} agreedToTerms={agreedToTerms} />

      <TouchableOpacity onPress={() => router.push("/(auth)/login")}>
        <Text style={{ color: colors.blue, textAlign: "center", marginTop: 16, fontSize: 16 }}>Already have an account? Login</Text>
      </TouchableOpacity>
    </KeyboardAwareScrollView>
  );
}
