// contest-standings.js — READ ONLY. Monthly contest standings from the points
// log (PointEvent, added 12/20). Only points earned inside the contest month
// count, with the anti-gaming rules from the official rules page
// (docs/contest-rules.html). Keep the numbers below in sync with that page.
//
//   node contest-standings.js 2027-01        January 2027 contest
//   node contest-standings.js                current month (so far)
//   node contest-standings.js 2027-01 --all  also list people below the minimum
//
// Output: console + reports/contest-YYYY-MM.txt
import "dotenv/config";
import { mkdirSync, writeFileSync } from "fs";
import { pathToFileURL } from "url";
import { TEST_ACCOUNT_EMAILS } from "./src/lib/testAccounts.js";

// ── Contest rules (mirror docs/contest-rules.html) ──
export const RULES = {
  TIME_ZONE: "America/New_York",
  MIN_POINTS: 50,            // need at least this many contest points to qualify
  MIN_FROM_OTHERS: 20,       // ...and at least this many earned from other members
  SELF_DAILY_CAP: 10,        // self-earned points count up to this much per day
  PER_PERSON_CAP: 10,        // points from any one other member count up to this per month
  // Michael's own people are not eligible (also excluded: admins, test accounts).
  EXCLUDED_USER_IDS: [1, 6, 8, 69, 100],
};
export const FROM_OTHERS = new Set([
  "post_like", "comment_like", "comment_received", "review_received",
  "job_completed", "part_sold", "referral", "referral_welcome",
]);
// Not contest points (attorney review 12/24; rules Section 5): anything tied to
// a job or a part sale, because those can involve payment and "a purchase does
// not improve your chances". They stay on the profile/leaderboard.
export const NOT_IN_CONTEST = new Set(["review_received", "job_completed", "part_sold", "job_confirmed"]);
// Everything else (post, question, diagnosis, photo_diagnosis, part_listed,
// car_show) is self-earned and capped per day.

// Offset of a time zone at a given instant, in minutes (e.g. -300 for EST).
function tzOffsetMinutes(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(date).filter((p) => p.type !== "literal").map((p) => [p.type, p.value])
  );
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUTC - date.getTime()) / 60000);
}
// Midnight at the start of y-m-d in the contest time zone, as a Date.
function zonedMidnight(y, m, d, timeZone) {
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - tzOffsetMinutes(guess, timeZone) * 60000);
}
export function contestWindow(month, timeZone = RULES.TIME_ZONE) {
  const [y, m] = month.split("-").map(Number);
  const start = zonedMidnight(y, m, 1, timeZone);
  const end = m === 12 ? zonedMidnight(y + 1, 1, 1, timeZone) : zonedMidnight(y, m + 1, 1, timeZone);
  return { start, end };
}
const dayKey = (date, timeZone) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

// Pure scoring. events: PointEvent rows in the window, oldest first.
// eligible: Map userId -> user (who can win). realActors: Set of userIds whose
// likes/comments/reviews count (verified, not banned, not test accounts).
export function computeStandings(events, eligible, realActors, rules = RULES) {
  const byUser = new Map();
  const get = (id) => {
    if (!byUser.has(id)) byUser.set(id, { self: 0, others: 0, selfByDay: new Map(), fromActor: new Map(), lastAt: null, dropped: 0 });
    return byUser.get(id);
  };
  for (const e of events) {
    if (!eligible.has(e.userId)) continue;
    if (NOT_IN_CONTEST.has(e.reason)) continue;
    const s = get(e.userId);
    let pts = e.points;
    if (FROM_OTHERS.has(e.reason)) {
      // Must come from a different, real member; capped per person per month.
      if (!e.actorId || e.actorId === e.userId || !realActors.has(e.actorId)) { s.dropped += Math.max(pts, 0); continue; }
      const sofar = s.fromActor.get(e.actorId) || 0;
      const allowed = pts > 0 ? Math.max(0, Math.min(pts, rules.PER_PERSON_CAP - sofar)) : pts; // take-backs always apply
      s.dropped += pts - allowed;
      s.fromActor.set(e.actorId, sofar + allowed);
      s.others += allowed;
      pts = allowed;
    } else {
      const day = dayKey(new Date(e.createdAt), rules.TIME_ZONE);
      const sofar = s.selfByDay.get(day) || 0;
      const allowed = pts > 0 ? Math.max(0, Math.min(pts, rules.SELF_DAILY_CAP - sofar)) : pts;
      s.dropped += pts - allowed;
      s.selfByDay.set(day, sofar + allowed);
      s.self += allowed;
      pts = allowed;
    }
    if (pts > 0) s.lastAt = new Date(e.createdAt);
  }
  const rows = [...byUser.entries()].map(([userId, s]) => {
    const others = Math.max(0, s.others);
    const self = Math.max(0, s.self);
    const total = others + self;
    return {
      userId, user: eligible.get(userId), total, others, self, dropped: s.dropped, lastAt: s.lastAt,
      people: [...s.fromActor.values()].filter((v) => v > 0).length,
      qualifies: total >= rules.MIN_POINTS && others >= rules.MIN_FROM_OTHERS,
    };
  });
  // Ranking: total, then points from others, then whoever got there first.
  rows.sort((a, b) => b.total - a.total || b.others - a.others || (a.lastAt?.getTime() ?? 0) - (b.lastAt?.getTime() ?? 0));
  return rows;
}

async function main() {
  const { default: prisma } = await import("./src/lib/prisma.js");
  const arg = process.argv.slice(2).find((a) => /^\d{4}-\d{2}$/.test(a));
  const showAll = process.argv.includes("--all");
  const now = new Date();
  const month = arg || dayKey(now, RULES.TIME_ZONE).slice(0, 7);
  const { start, end } = contestWindow(month);
  const out = [];
  const log = (s = "") => { console.log(s); out.push(s); };
  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, role: true, email: true, emailVerified: true, isBanned: true, isAdmin: true },
    });
    const real = users.filter((u) => u.emailVerified && !u.isBanned && !TEST_ACCOUNT_EMAILS.includes(u.email));
    const realActors = new Set(real.map((u) => u.id));
    const eligible = new Map(real.filter((u) => !u.isAdmin && !RULES.EXCLUDED_USER_IDS.includes(u.id)).map((u) => [u.id, u]));
    const events = await prisma.pointEvent.findMany({
      where: { createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: "asc" },
    });
    const rows = computeStandings(events, eligible, realActors);
    const fmt = (d) => d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    log(`══════ CONTEST ${month} — ${fmt(start)} → ${fmt(end)} (${RULES.TIME_ZONE}) ══════`);
    log(`Run ${fmt(now)}${now < end ? "  (contest still running)" : ""}  ·  ${events.length} point events in range`);
    log(`To qualify: ${RULES.MIN_POINTS}+ contest points, ${RULES.MIN_FROM_OTHERS}+ of them from other members.`);
    log(`Caps: self-earned ${RULES.SELF_DAILY_CAP}/day · from any one person ${RULES.PER_PERSON_CAP}/month\n`);
    const shown = rows.filter((r) => showAll || r.qualifies || r.total >= RULES.MIN_POINTS / 2).slice(0, showAll ? 100 : 20);
    if (!shown.length) log("  Nobody close to the minimum yet.");
    shown.forEach((r, i) => {
      log(`  ${String(i + 1).padStart(2)}. ${String(r.total).padStart(4)} pts  (others ${r.others} from ${r.people} people · self ${r.self}${r.dropped ? ` · ${r.dropped} over caps` : ""})  ${r.qualifies ? "✓ QUALIFIES" : "  below minimum"}  #${r.userId} ${r.user.name ?? "(no name)"} [${r.user.role}]`);
    });
    const winner = rows.find((r) => r.qualifies);
    log(`\n${winner ? `Leader: #${winner.userId} ${winner.user.name} — confirm eligibility (US resident, 18+ and age of majority in their state; not Sponsor/admin/family) before awarding.` : "No one qualifies yet — per the rules, no prize is awarded for a month nobody qualifies."}`);
    // Contest Rules §3: a potential winner must have accepted the current Terms
    // in the app before being confirmed (1.0.34 acceptance screen).
    if (winner) {
      const { CURRENT_TERMS_VERSION } = await import("./src/lib/terms.js");
      const accepted = await prisma.termsAcceptance.findFirst({
        where: { userId: winner.userId, version: CURRENT_TERMS_VERSION },
        orderBy: { acceptedAt: "desc" },
      });
      log(accepted
        ? `Terms: ✓ accepted version ${CURRENT_TERMS_VERSION} on ${fmt(accepted.acceptedAt)}`
        : `Terms: ✗ has NOT accepted version ${CURRENT_TERMS_VERSION} — can't be confirmed until they accept it in the app (1.0.34+).`);
    }
    mkdirSync("reports", { recursive: true });
    writeFileSync(`reports/contest-${month}.txt`, out.join("\n") + "\n", "utf8");
    log(`Saved to reports/contest-${month}.txt`);
  } catch (err) {
    console.error("ERROR:", err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
