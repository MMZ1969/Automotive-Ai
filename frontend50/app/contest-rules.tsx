// Official contest rules shown inside the app (1.0.34). Apple requires the
// rules to be presented in the app, not only on the website (attorney memo
// 12/24). GENERATED from docs/contest-rules.html (Last Updated Dec 27, 2026):
// if the rules page changes, regenerate this list so the two stay identical.
import { useTheme } from "@context/ThemeContext";
import { useRouter } from "expo-router";
import { Linking, ScrollView, Text, TouchableOpacity, View } from "react-native";

export const CONTEST_RULES_URL = "https://automotiveai.app/contest-rules.html";

type Block = { t: "title" | "h" | "p" | "li" | "th" | "tr"; x: string; v?: string };
const RULES: Block[] = [
 {
  "t": "title",
  "x": "Monthly Points Contest — Official Rules"
 },
 {
  "t": "p",
  "x": "Contest Period: January 1, 2027 – January 31, 2027 | Last Updated: December 27, 2026"
 },
 {
  "t": "p",
  "x": "In short: earn points in the AutoAI app by helping other members during the month. The member with the most qualifying points wins a $50 auto parts gift card."
 },
 {
  "t": "p",
  "x": "Free to enter. No purchase necessary. Open to legal residents of the 50 United States and the District of Columbia, 18 or older."
 },
 {
  "t": "p",
  "x": "The summary is for convenience. The full rules below govern."
 },
 {
  "t": "h",
  "x": "1. Sponsor"
 },
 {
  "t": "p",
  "x": "The contest is sponsored by Michael A. Zimmerman, doing business as AutoAI, Milmay, New Jersey, USA (\"Sponsor\"). Contact the Sponsor by email at the address in Section 13. Apple Inc. and Google LLC are not sponsors of this contest and are not involved with it in any way. The gift card retailers named below are not sponsors either and do not endorse this contest."
 },
 {
  "t": "h",
  "x": "2. No Purchase Necessary"
 },
 {
  "t": "p",
  "x": "No purchase or payment of any kind is necessary to enter or win. The AutoAI app is free to download and use, and every way of earning contest points in it is free. A purchase does not improve your chances of winning."
 },
 {
  "t": "h",
  "x": "3. Who Can Enter"
 },
 {
  "t": "li",
  "x": "Legal residents of the 50 United States and the District of Columbia. Residents of other countries, including Canada, may use AutoAI and earn points but are not eligible to win."
 },
 {
  "t": "li",
  "x": "18 years of age or older, and at least the age of majority in their state of residence, at the start of the Contest Period."
 },
 {
  "t": "li",
  "x": "Holding an AutoAI account with a verified email address that is in good standing (not banned or suspended)."
 },
 {
  "t": "li",
  "x": "A potential winner must have accepted the current AutoAI Terms of Service in the app before being confirmed as the winner."
 },
 {
  "t": "li",
  "x": "One account per person. People found using more than one account are disqualified."
 },
 {
  "t": "li",
  "x": "Not eligible: the Sponsor, AutoAI administrators and moderators, and their immediate family members (spouse, parents, children, siblings) and people living in the same household."
 },
 {
  "t": "p",
  "x": "Void where prohibited or restricted by law."
 },
 {
  "t": "h",
  "x": "4. Contest Period"
 },
 {
  "t": "p",
  "x": "The contest starts at 12:00:00 a.m. Eastern Time (ET) on January 1, 2027 and ends at 11:59:59 p.m. ET on January 31, 2027. Only points earned during the Contest Period count. Points earned before the contest starts do not count toward the contest, although they stay on your AutoAI profile and leaderboard as usual. These rules cover this Contest Period only. Each later monthly contest will run under its own rules and dates, posted before it starts."
 },
 {
  "t": "h",
  "x": "5. How to Enter and Earn Points"
 },
 {
  "t": "p",
  "x": "Every eligible member with an AutoAI account is automatically entered. A member who does not want to take part may opt out by emailing the address in Section 13. You earn contest points through the following activity:"
 },
 {
  "t": "th",
  "x": "Points from other members",
  "v": "Points"
 },
 {
  "t": "tr",
  "x": "Another member gives your post or comment a checkered flag 🏁",
  "v": "+2"
 },
 {
  "t": "tr",
  "x": "Another member comments on your post",
  "v": "+1"
 },
 {
  "t": "tr",
  "x": "Someone you referred joins and gets started",
  "v": "+10"
 },
 {
  "t": "tr",
  "x": "Joining with another member's referral code and getting started",
  "v": "+5"
 },
 {
  "t": "th",
  "x": "Points from your own activity",
  "v": "Points"
 },
 {
  "t": "tr",
  "x": "Asking a question post",
  "v": "+2"
 },
 {
  "t": "tr",
  "x": "Other posts and part listings",
  "v": "+1"
 },
 {
  "t": "tr",
  "x": "Running an AI diagnosis (text or photo)",
  "v": "+5"
 },
 {
  "t": "tr",
  "x": "Posting a car show",
  "v": "+10"
 },
 {
  "t": "p",
  "x": "If a checkered flag is taken back during the Contest Period, the points it gave are subtracted. Points tied to a job or a part sale (completing, confirming, or being reviewed on a job, or selling a part) stay on your AutoAI profile but do not count as contest points. No contest points are given for performing vehicle work, and no one should start a repair to earn points."
 },
 {
  "t": "h",
  "x": "6. Limits That Keep It Fair"
 },
 {
  "t": "li",
  "x": "Own activity: points from your own activity count for up to 10 points per day (ET)."
 },
 {
  "t": "li",
  "x": "Any one person: points from any single other member count for up to 10 points for the whole month."
 },
 {
  "t": "li",
  "x": "Real members only: points from accounts that are unverified, banned, test accounts, or that belong to you do not count."
 },
 {
  "t": "li",
  "x": "Minimum to win: you need at least 50 contest points, and at least 20 of them must come from other members."
 },
 {
  "t": "p",
  "x": "Points shown on the in-app leaderboard are all-time totals and can differ from contest points. The Sponsor's records of contest points are final."
 },
 {
  "t": "h",
  "x": "7. Prize"
 },
 {
  "t": "p",
  "x": "One (1) prize: a $50 USD gift card from the winner's choice of AutoZone, 1A Auto, or O'Reilly Auto Parts (approximate retail value: $50 USD). If a listed retailer's card is not available to the winner, the Sponsor will substitute a gift card of equal value from another auto parts or general retailer. Gift cards are subject to the retailer's terms. The prize cannot be transferred or exchanged for cash. Taxes, if any, are the winner's responsibility."
 },
 {
  "t": "h",
  "x": "8. How the Winner Is Picked"
 },
 {
  "t": "p",
  "x": "After the Contest Period ends, the eligible member with the most contest points who meets the minimum in Section 6 is the potential winner. Ties are decided first by the most points from other members, then by who reached their final total first. If no member meets the minimum, no prize is awarded for that month. The chances of winning depend on the number of eligible members and the contest points each one earns."
 },
 {
  "t": "h",
  "x": "9. Notifying and Confirming the Winner"
 },
 {
  "t": "li",
  "x": "The potential winner will be contacted within 7 days after the contest ends, through an AutoAI in-app message and the email address on their account."
 },
 {
  "t": "li",
  "x": "They must reply within 7 days, confirm their full name, age and place of residence, and choose their gift card. If they don't reply in time, can't be confirmed as eligible, or decline the prize, it goes to the next eligible member in the standings."
 },
 {
  "t": "li",
  "x": "The gift card will be sent by email within 14 days after the winner is confirmed."
 },
 {
  "t": "h",
  "x": "10. Disqualification"
 },
 {
  "t": "p",
  "x": "The Sponsor may disqualify anyone who, in the Sponsor's reasonable judgment, uses more than one account, uses fake or coordinated accounts, trades checkered flags, posts spam or low-effort content to collect points, sends unsolicited bulk referral invitations, uses bots or automation, or breaks the AutoAI Terms of Service or Community Guidelines. Points gained that way are removed."
 },
 {
  "t": "h",
  "x": "11. Your Information"
 },
 {
  "t": "p",
  "x": "Information collected for this contest is used only to run it and award the prize, as described in our Privacy Policy. The winner's first name and the first letter of their last name (or their AutoAI display name) may be announced in the app."
 },
 {
  "t": "h",
  "x": "12. General Conditions"
 },
 {
  "t": "li",
  "x": "By taking part, members agree to these rules and to the Sponsor's decisions, which are final on all contest matters. The Sponsor may correct a scoring or clerical error before the prize is sent."
 },
 {
  "t": "li",
  "x": "The Sponsor may cancel, suspend or change the contest if fraud, technical problems or anything else outside its control affects how fair the contest is, and will post any change on this page. If the contest is cancelled before it ends, the prize will be awarded under Section 8 using the valid contest points earned up to the cancellation date."
 },
 {
  "t": "li",
  "x": "The Sponsor is not responsible for lost, late or misdirected messages, or for technical failures of the app, devices or networks."
 },
 {
  "t": "li",
  "x": "Participants release the Sponsor, Apple Inc. and Google LLC from any liability related to the contest or the prize, except liability for fraud, gross negligence, recklessness, intentional misconduct, or violation of a consumer protection statute. Subject to the same exceptions, the Sponsor's total liability related to the contest is limited to the $50 value of the prize."
 },
 {
  "t": "li",
  "x": "These rules are governed by the laws of the State of New Jersey, USA, without regard to its conflict of law rules. Any dispute about the contest will be handled as described in Section 18 of the AutoAI Terms of Service."
 },
 {
  "t": "h",
  "x": "13. Winner's Name and Questions"
 },
 {
  "t": "p",
  "x": "To get the winner's name, or with any questions about the contest, contact us:"
 },
 {
  "t": "p",
  "x": "📧 Email: mazziemoto@gmail.com"
 },
 {
  "t": "p",
  "x": "🌐 Website: automotiveai.app"
 },
 {
  "t": "p",
  "x": "📱 App: AutoAI - Auto Intelligence"
 }
];

export default function ContestRules() {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
      <View style={{ marginTop: 20, marginBottom: 16 }}>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={{ color: colors.blue, fontSize: 16 }}>← Back</Text>
        </TouchableOpacity>
      </View>
      {RULES.map((b, i) => {
        if (b.t === "title") return <Text key={i} style={{ color: colors.text, fontSize: 22, fontWeight: "900", marginBottom: 8 }}>{b.x}</Text>;
        if (b.t === "h") return <Text key={i} style={{ color: colors.text, fontSize: 17, fontWeight: "800", marginTop: 20, marginBottom: 6 }}>{b.x}</Text>;
        if (b.t === "li") return (
          <View key={i} style={{ flexDirection: "row", gap: 8, marginBottom: 6, paddingRight: 8 }}>
            <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>•</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21, flex: 1 }}>{b.x}</Text>
          </View>
        );
        if (b.t === "th" || b.t === "tr") return (
          <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, paddingHorizontal: 10, marginTop: b.t === "th" ? 10 : 0, backgroundColor: b.t === "th" ? colors.card : "transparent", borderBottomWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: b.t === "th" ? colors.text : colors.textSecondary, fontWeight: b.t === "th" ? "800" : "400", fontSize: 14, flex: 1 }}>{b.x}</Text>
            <Text style={{ color: b.t === "th" ? colors.text : colors.green, fontWeight: "700", fontSize: 14 }}>{b.v}</Text>
          </View>
        );
        return <Text key={i} style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginBottom: 8 }}>{b.x}</Text>;
      })}
      <TouchableOpacity onPress={() => Linking.openURL(CONTEST_RULES_URL)} style={{ marginTop: 16 }}>
        <Text style={{ color: colors.blue, fontSize: 14 }}>Also on the web: automotiveai.app/contest-rules.html</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
