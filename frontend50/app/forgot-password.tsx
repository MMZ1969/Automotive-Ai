import { useTheme } from "@context/ThemeContext";
import api from "@lib/api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Text, TextInput, TouchableOpacity, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim()) { Alert.alert("Enter your email", "Please enter the email address for your account."); return; }
    try {
      setSubmitting(true);
      await api.post("/api/auth/forgot-password", { email: email.trim().toLowerCase() });
      setSent(true);
    } catch (err) {
      Alert.alert("Error", "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: 60, paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={{ color: colors.blue, fontSize: 16 }}>← Back</Text>
        </TouchableOpacity>
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: "900" }}>Forgot Password</Text>
      </View>

      <KeyboardAwareScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, padding: 24 }} keyboardShouldPersistTaps="handled" bottomOffset={24}>
        {!sent ? (
          <>
            <Text style={{ fontSize: 48, textAlign: "center", marginBottom: 16 }}>🔧</Text>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: "900", textAlign: "center", marginBottom: 8 }}>Reset Your Password</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 15, textAlign: "center", marginBottom: 32, lineHeight: 22 }}>
              Enter the email address for your account and we'll send you a reset link.
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 8 }}>Email Address</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="your@email.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              style={{ backgroundColor: colors.input, color: colors.text, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, fontSize: 16, marginBottom: 24 }}
            />
            <TouchableOpacity
              onPress={handleSubmit}
              disabled={submitting || !email.trim()}
              style={{ backgroundColor: submitting || !email.trim() ? colors.card : colors.blue, paddingVertical: 16, borderRadius: 12, alignItems: "center" }}
            >
              {submitting ? <ActivityIndicator color="white" /> : <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>Send Reset Link</Text>}
            </TouchableOpacity>
          </>
        ) : (
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 20 }}>
            <Text style={{ fontSize: 64, marginBottom: 24 }}>📧</Text>
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: "900", textAlign: "center", marginBottom: 12 }}>Check Your Email!</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 15, textAlign: "center", lineHeight: 24, marginBottom: 32 }}>
              If an account exists for {email}, you'll receive a password reset link shortly.
            </Text>
            <TouchableOpacity onPress={() => router.back()} style={{ backgroundColor: colors.blue, paddingVertical: 16, paddingHorizontal: 32, borderRadius: 12, alignItems: "center" }}>
              <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>Back to Login</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}