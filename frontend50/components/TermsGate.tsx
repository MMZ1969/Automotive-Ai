// Terms of Service acceptance screen (1.0.34), per the attorney's v.2 memo.
//
// Shown in place of the app (like BannedScreen) when a signed-in user hasn't
// accepted the current Terms version. The user can't continue until the box
// is checked. Title, plain-language summary and box text all come from the
// server (backend/src/lib/terms.js), so new Terms need no app build.
//
// Fails open: if the status call fails (offline, old backend), the app runs
// normally and asks again next launch. The contest report checks acceptance
// before a winner is confirmed, so nothing depends on this screen alone.
import { useAuth } from "@context/AuthContext";
import { useTheme } from "@context/ThemeContext";
import api from "@lib/api";
import { track } from "@lib/track";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export type TermsStatus = {
  version: string;
  accepted: boolean;
  title: string;
  summary: string[];
  boxText: string;
  termsUrl: string;
};

// Loads the status for the signed-in user. null = not needed / unknown.
// A failed check (offline, 429 from the rate limiter) is retried every 20 s,
// up to 6 times, so a busy moment at login doesn't skip the screen for the
// whole session. Until a check succeeds the app runs normally (fail open).
const RETRY_MS = 20000;
const MAX_TRIES = 6;

export function useTermsStatus(userId: number | undefined) {
  const [status, setStatus] = useState<TermsStatus | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = async (attempt = 1) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!userId) { setStatus(null); return; }
    try {
      const res = await api.get("/api/terms/status");
      setStatus(res.data as TermsStatus);
    } catch {
      // Keep whatever we last knew; try again shortly.
      if (attempt < MAX_TRIES) timer.current = setTimeout(() => load(attempt + 1), RETRY_MS);
    }
  };

  useEffect(() => {
    setStatus(null); // a different (or no) user: forget the last one's status
    load();
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [userId]);

  return { status, reload: () => load(), markAccepted: () => setStatus((s) => (s ? { ...s, accepted: true } : s)) };
}

export default function TermsGate({ status, onAccepted, onStale }: { status: TermsStatus; onAccepted: () => void; onStale: () => void }) {
  const { logout } = useAuth();
  const { colors } = useTheme();
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { track("terms_view", { version: status.version }); }, [status.version]);

  const accept = async () => {
    if (!checked || saving) return;
    setSaving(true);
    try {
      await api.post("/api/terms/accept", { version: status.version, boxText: status.boxText });
      track("terms_accept", { version: status.version });
      onAccepted();
    } catch (err: any) {
      if (err?.response?.status === 409) {
        setChecked(false);
        Alert.alert("Terms updated", "The Terms changed while this screen was open. Please review the latest version.");
        onStale();
      } else {
        Alert.alert("Couldn't save", "Please check your connection and try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: 40 }}>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: "900", marginBottom: 8 }}>{status.title}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginBottom: 20 }}>
          Please read the key points below. To keep using AutoAI, you need to accept the updated Terms.
        </Text>

        <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 16 }}>
          {status.summary.map((line, i) => (
            <View key={i} style={{ flexDirection: "row", marginBottom: i === status.summary.length - 1 ? 0 : 12 }}>
              <Text style={{ color: colors.blue, fontSize: 15, marginRight: 8, lineHeight: 22 }}>•</Text>
              <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22, flex: 1 }}>{line}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity onPress={() => Linking.openURL(status.termsUrl)} style={{ marginBottom: 24 }}>
          <Text style={{ color: colors.blue, fontSize: 15, fontWeight: "700", textDecorationLine: "underline" }}>Read the full Terms of Service</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setChecked(!checked)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 24 }}
        >
          <View style={{ width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: checked ? colors.blue : colors.border, backgroundColor: checked ? colors.blue : "transparent", justifyContent: "center", alignItems: "center", marginTop: 1 }}>
            {checked && <Text style={{ color: "white", fontSize: 15, fontWeight: "700" }}>✓</Text>}
          </View>
          <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22, flex: 1 }}>{status.boxText}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={accept}
          disabled={!checked || saving}
          style={{ backgroundColor: checked ? colors.blue : colors.card, padding: 16, borderRadius: 12, marginBottom: 16 }}
        >
          {saving
            ? <ActivityIndicator color="white" />
            : <Text style={{ color: checked ? "white" : colors.textMuted, textAlign: "center", fontWeight: "bold", fontSize: 16 }}>Continue</Text>}
        </TouchableOpacity>

        <TouchableOpacity onPress={logout} style={{ padding: 12 }}>
          <Text style={{ color: colors.textSecondary, textAlign: "center", fontSize: 14 }}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}
