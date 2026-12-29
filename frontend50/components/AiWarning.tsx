// The AI answer warning box (1.0.34). Always shown, never dismissible, and its
// text is at least as large as the answer text (15 vs 14). See lib/aiWarning.ts.
import { aiWarningText, type AiWarningLevel } from "@lib/aiWarning";
import { Text, View } from "react-native";

export default function AiWarning({ level }: { level: AiWarningLevel }) {
  const safety = level === "safety";
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: safety ? "#2a0a0a" : "#2a1f00",
        borderColor: safety ? "#ef4444" : "#f59e0b",
        borderWidth: 1.5,
        borderRadius: 12,
        padding: 14,
        flexDirection: "row",
        gap: 10,
        alignItems: "flex-start",
      }}
    >
      <Text style={{ fontSize: 18 }}>⚠️</Text>
      <Text style={{ color: safety ? "#fecaca" : "#fde68a", fontSize: 15, lineHeight: 22, fontWeight: safety ? "700" : "600", flex: 1 }}>
        {aiWarningText(level)}
      </Text>
    </View>
  );
}
