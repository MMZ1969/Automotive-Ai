// MechanicBadge — the one place mechanic badge levels are defined.
// Wording per the attorney's memo (12/27/2026) and Terms of Service §7:
//   🏁 Credential Reviewed (gold)  isCertified: a certificate / license number reviewed by hand
//   📷 Work Photo Reviewed (blue)  isVerified only: a photo of professional work reviewed by hand
//   🔧 Mechanic (grey)             signed up as a mechanic, not reviewed (no badge chip)
// "Verified Mechanic" / "Certified Mechanic" must not appear anywhere in the app.
// The short limit (LIMIT) shows beside every badge chip without a tap; the
// longer note opens on tap. Badge, note and Terms must match what we actually do.
import api from "@lib/api";
import React from "react";
import { Alert, Text, TouchableOpacity, View } from "react-native";

export type MechanicTier = "certified" | "verified" | "mechanic" | "diyer";

type BadgeUser = { id?: number | null; role?: string | null; isVerified?: boolean | null; isCertified?: boolean | null } | null | undefined;

export function mechanicTier(u: BadgeUser): MechanicTier {
  if (!u || u.role !== "MECHANIC") return "diyer";
  if (u.isCertified) return "certified";
  if (u.isVerified) return "verified";
  return "mechanic";
}

export const TIER_STYLE = {
  certified: { emoji: "🏁", label: "Credential Reviewed", short: "Credential Reviewed", limit: "Not confirmed with the issuer", color: "#f59e0b", bg: "#3a2600", border: "#f59e0b", text: "#fde68a" },
  verified: { emoji: "📷", label: "Work Photo Reviewed", short: "Work Photo Reviewed", limit: "Not confirmed who did the work", color: "#3b82f6", bg: "#1e3a8a", border: "#60a5fa", text: "#ffffff" },
  mechanic: { emoji: "🔧", label: "Mechanic", short: "Mechanic", limit: "", color: "#9ca3af", bg: "#1f2937", border: "#9ca3af", text: "#ffffff" },
} as const;

function formatDate(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// The attorney's tap-for-details note, with the review date when we have it.
export function badgeNote(tier: "certified" | "verified", reviewedAt?: string | null) {
  const when = formatDate(reviewedAt);
  const on = when ? ` on ${when}` : "";
  return tier === "certified"
    ? `AutoAI reviewed by hand a certificate or license number this mechanic sent us${on}. We did not confirm it with the issuer or check the mechanic's current licensing, insurance, background, or work quality.`
    : `AutoAI reviewed by hand a photo of professional work this mechanic sent us${on}. We did not confirm who did the work or check the mechanic's current licensing, insurance, background, or work quality.`;
}

export async function showBadgeNote(tier: "certified" | "verified", userId?: number | null) {
  let reviewedAt: string | null = null;
  if (userId) {
    try {
      // Slow network: after 3 s show the note without the date. A race, not an
      // axios timeout, because a timeout would trip api.ts's fallback host.
      const res: any = await Promise.race([
        api.get(`/api/users/${userId}/badge`),
        new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      reviewedAt = res?.data?.reviewedAt ?? null;
    } catch {}
  }
  const t = TIER_STYLE[tier];
  Alert.alert(`${t.emoji} ${t.label}`, badgeNote(tier, reviewedAt));
}

// Renders the badge chip plus its short limit; nothing for unchecked mechanics
// or DIYers. Tap for the full note.
// size: "md" (post headers), "sm" (comments, lists), "xs" (replies).
export default function MechanicBadge({ user, size = "md", glow = false, short = false }: {
  user: BadgeUser;
  size?: "md" | "sm" | "xs";
  glow?: boolean;
  short?: boolean;
}) {
  const tier = mechanicTier(user);
  if (tier !== "certified" && tier !== "verified") return null;
  const t = TIER_STYLE[tier];
  const pad = size === "md" ? { paddingHorizontal: 8, paddingVertical: 3 } : size === "sm" ? { paddingHorizontal: 6, paddingVertical: 2 } : { paddingHorizontal: 5, paddingVertical: 1 };
  const fontSize = size === "md" ? 10 : size === "sm" ? 9 : 8;
  return (
    <TouchableOpacity
      onPress={() => showBadgeNote(tier, user?.id)}
      accessibilityRole="button"
      accessibilityLabel={`${t.label}. ${t.limit}. Tap for details.`}
      style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4, flexShrink: 1 }}
    >
      <View style={{
        ...pad, borderRadius: size === "md" ? 8 : 6, borderWidth: 1, borderColor: t.border, backgroundColor: t.bg,
        ...(glow ? { shadowColor: t.color, shadowOpacity: 0.45, shadowRadius: 4, elevation: 4 } : {}),
      }}>
        <Text style={{ color: t.text, fontSize, fontWeight: "700" }}>{t.emoji} {short || size === "xs" ? t.short : t.label}</Text>
      </View>
      <Text style={{ color: "#9ca3af", fontSize, fontStyle: "italic" }}>{t.limit} ⓘ</Text>
    </TouchableOpacity>
  );
}
