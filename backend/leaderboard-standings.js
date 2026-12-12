// leaderboard-standings.js — READ ONLY. Current rep standings, using the same
// rules as the in-app leaderboard (verified email, not banned, no test
// accounts), for writing a "where we stand" post.
//
//   node leaderboard-standings.js        top 5 per role
//   node leaderboard-standings.js 10     top 10 per role
//
// Output: console + reports/leaderboard-standings.txt
// Admin accounts (you) are marked [ADMIN] so you can leave yourself out of the post.
import "dotenv/config";
import { mkdirSync, writeFileSync } from "fs";
import prisma from "./src/lib/prisma.js";
import { TEST_ACCOUNT_EMAILS } from "./src/lib/testAccounts.js";

const TOP = Math.max(1, Number(process.argv[2]) || 5);
const out = [];
const log = (s = "") => { console.log(s); out.push(s); };

try {
  log(`══════ LEADERBOARD STANDINGS — ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC ══════`);
  for (const role of ["DIYER", "MECHANIC"]) {
    const users = await prisma.user.findMany({
      where: { role, email: { notIn: TEST_ACCOUNT_EMAILS }, emailVerified: true, isBanned: false },
      orderBy: { repPoints: "desc" },
      take: TOP + 1, // +1 so the list is still TOP long if you're in it
      select: { id: true, name: true, repPoints: true, isAdmin: true, createdAt: true, lastSeenAt: true },
    });
    log(`\n${role === "DIYER" ? "DIYERS" : "MECHANICS"}`);
    users.forEach((u, i) => {
      const seen = u.lastSeenAt ? new Date(u.lastSeenAt).toISOString().slice(0, 10) : "—";
      log(`  ${String(i + 1).padStart(2)}. ${String(u.repPoints).padStart(5)} rep  #${u.id} ${u.name ?? "(no name)"}${u.isAdmin ? "  [ADMIN]" : ""}   last seen ${seen}`);
    });
  }
  mkdirSync("reports", { recursive: true });
  writeFileSync("reports/leaderboard-standings.txt", out.join("\n") + "\n", "utf8");
  log(`\nSaved to reports/leaderboard-standings.txt`);
} catch (err) {
  console.error("ERROR:", err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
