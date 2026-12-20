// review-verification.js — READ ONLY. Shows mechanic verification requests
// with everything needed to approve or not, and downloads each proof photo
// to reports/verification/ (gitignored) so it can be looked at on the PC or
// by Claude.
//
//   node review-verification.js           pending requests (submitted, not yet approved)
//   node review-verification.js 352       one person, approved or not
//   node review-verification.js --all     every request on file
//
// Approve afterwards with: node set-mechanic-level.js <id> verified|certified
//
// Reviewed requests are kept in verificationHistory (12/20). For anyone
// reviewed before that, or if a link is missing, the photo is looked up
// directly in Firebase Storage (verification-proofs/<userId>/) using the
// FIREBASE_* values in backend/.env.
import "dotenv/config";
import admin from "firebase-admin";
import { mkdirSync, writeFileSync } from "fs";
import prisma from "./src/lib/prisma.js";

const BUCKET = "automotive-ai-d3291.firebasestorage.app";
function bucket() {
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
      }),
      storageBucket: BUCKET,
    });
  }
  return admin.storage().bucket();
}
// Newest proof photo(s) for a user straight from Storage. Returns lines to print.
async function proofsFromStorage(userId) {
  try {
    const [files] = await bucket().getFiles({ prefix: `verification-proofs/${userId}/` });
    if (!files.length) return ["none in Firebase Storage"];
    files.sort((a, b) => String(b.metadata.timeCreated).localeCompare(String(a.metadata.timeCreated)));
    const saved = [];
    for (const [i, f] of files.slice(0, 3).entries()) {
      const ext = (f.name.split(".").pop() || "jpg").toLowerCase();
      const file = `reports/verification/user-${userId}${i ? `-${i + 1}` : ""}.${ext}`;
      await f.download({ destination: file });
      saved.push(`${file}  (uploaded ${String(f.metadata.timeCreated).slice(0, 16).replace("T", " ")} UTC)`);
    }
    return saved;
  } catch (err) {
    return [`Firebase lookup failed (${err.message}) - check FIREBASE_* in backend/.env`];
  }
}

const args = process.argv.slice(2);
const id = Number(args.find((a) => /^\d+$/.test(a))) || null;
const all = args.includes("--all");
const out = [];
const log = (s = "") => { console.log(s); out.push(s); };
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "—");
const ago = (d) => (d ? `${Math.floor((Date.now() - new Date(d).getTime()) / 86400000)}d ago` : "");

async function saveProof(userId, url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return `download failed (HTTP ${res.status})`;
    const type = res.headers.get("content-type") || "";
    const ext = type.includes("png") ? "png" : type.includes("heic") ? "heic" : type.includes("webp") ? "webp" : "jpg";
    const file = `reports/verification/user-${userId}.${ext}`;
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    return file;
  } catch (err) {
    return `download failed (${err.message})`;
  }
}

try {
  mkdirSync("reports/verification", { recursive: true });
  const where = id ? { id } : all ? { verificationRequest: { not: null } } : { verificationRequest: { not: null }, isVerified: false };
  const users = await prisma.user.findMany({
    where,
    orderBy: { id: "desc" },
    select: {
      id: true, name: true, email: true, role: true, createdAt: true, lastSeenAt: true, emailVerified: true,
      isBanned: true, isVerified: true, isCertified: true, location: true, pushToken: true, verificationRequest: true, verificationHistory: true,
      _count: { select: { posts: true, comments: true, vehicles: true } },
    },
  });
  log(`══════ VERIFICATION REQUESTS — ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC ══════`);
  log(id ? `User #${id}` : all ? "All requests on file" : "Pending (submitted, not yet approved)");
  if (!users.length) log("\n  None.");
  for (const u of users) {
    let r = {};
    let history = [];
    try { history = JSON.parse(u.verificationHistory || "[]"); } catch {}
    try { r = JSON.parse(u.verificationRequest || "null") || history[history.length - 1] || {}; } catch { r = { raw: u.verificationRequest }; }
    const reviewed = !u.verificationRequest && r.reviewedAt ? `  (reviewed ${r.reviewedAt.slice(0, 10)}: ${r.decision}${r.level ? ", " + r.level : ""})` : "";
    const status = u.isCertified ? "🏁 CERTIFIED" : u.isVerified ? "✓ VERIFIED" : "PENDING";
    log(`\n#${u.id}  ${u.name ?? "(no name)"}  <${u.email}>  [${u.role}]  ${status}${u.isBanned ? "  BANNED" : ""}`);
    log(`  joined ${day(u.createdAt)} (${ago(u.createdAt)}) · last seen ${day(u.lastSeenAt)} · email ${u.emailVerified ? "verified" : "NOT verified"} · push ${u.pushToken ? "✓" : "✗"}`);
    log(`  activity: ${u._count.posts} posts · ${u._count.comments} comments · ${u._count.vehicles} vehicles`);
    log(`  profile location: ${u.location || "(none)"}`);
    log(`  submitted: ${r.submittedAt ? r.submittedAt.replace("T", " ").slice(0, 16) + " UTC" : "— (request not on file; reviewed before 12/20)"}${reviewed}`);
    log(`  shop/business:  ${r.shopName || "—"}`);
    log(`  shop location:  ${r.shopLocation || "—"}`);
    log(`  experience:     ${r.experience || "—"}`);
    log(`  ASE/cert no.:   ${r.licenseNumber || "—"}`);
    if (r.proofPhotoUrl) log(`  proof photo:    ${await saveProof(u.id, r.proofPhotoUrl)}`);
    else for (const line of await proofsFromStorage(u.id)) log(`  proof photo:    ${line}`);
    if (r.raw) log(`  (unreadable request: ${String(r.raw).slice(0, 200)})`);
  }
  log(`\nApprove: node set-mechanic-level.js <id> verified   (or certified for a checked ASE/state license)`);
  writeFileSync("reports/verification/requests.txt", out.join("\n") + "\n", "utf8");
  log("Saved to reports/verification/requests.txt");
} catch (err) {
  console.error("ERROR:", err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
