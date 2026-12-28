// Terms acceptance gate (1.0.34). See src/lib/terms.js.
//
// GET  /api/terms/status  → { version, accepted, acceptedAt, title, summary, boxText, termsUrl }
// POST /api/terms/accept  { version, boxText } → { accepted: true, version, acceptedAt }
//
// The record kept per acceptance is what the attorney asked for: account,
// date and time, Terms version, and the box text the user saw. Rows have no
// relation to User, so deleting an account keeps them (Privacy Policy §6).
import express from "express";
import prisma from "../lib/prisma.js";
import { CURRENT_TERMS_VERSION, TERMS_BOX_TEXT, TERMS_SUMMARY, TERMS_TITLE, TERMS_URL } from "../lib/terms.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

async function latestAcceptance(userId) {
  return prisma.termsAcceptance.findFirst({
    where: { userId, version: CURRENT_TERMS_VERSION },
    orderBy: { acceptedAt: "desc" },
    select: { acceptedAt: true },
  });
}

router.get("/status", authMiddleware, async (req, res) => {
  try {
    const row = await latestAcceptance(req.user.id);
    res.json({
      version: CURRENT_TERMS_VERSION,
      accepted: !!row,
      acceptedAt: row?.acceptedAt ?? null,
      title: TERMS_TITLE,
      summary: TERMS_SUMMARY,
      boxText: TERMS_BOX_TEXT,
      termsUrl: TERMS_URL,
    });
  } catch (err) {
    console.error("TERMS STATUS ERROR:", err);
    res.status(500).json({ error: "Could not load terms status" });
  }
});

router.post("/accept", authMiddleware, async (req, res) => {
  const { version, boxText } = req.body || {};
  // Only the current version, with the exact box text we serve, counts. An app
  // holding a stale screen gets 409 and reloads the status.
  if (version !== CURRENT_TERMS_VERSION || boxText !== TERMS_BOX_TEXT) {
    return res.status(409).json({ error: "These Terms have changed. Please review the latest version.", version: CURRENT_TERMS_VERSION });
  }
  try {
    const existing = await latestAcceptance(req.user.id);
    if (existing) {
      return res.json({ accepted: true, version: CURRENT_TERMS_VERSION, acceptedAt: existing.acceptedAt });
    }
    const row = await prisma.termsAcceptance.create({
      data: { userId: req.user.id, version: CURRENT_TERMS_VERSION, checkboxText: TERMS_BOX_TEXT },
    });
    console.log(`TERMS ACCEPTED | user=${req.user.id} | version=${CURRENT_TERMS_VERSION}`);
    res.json({ accepted: true, version: CURRENT_TERMS_VERSION, acceptedAt: row.acceptedAt });
  } catch (err) {
    console.error("TERMS ACCEPT ERROR:", err);
    res.status(500).json({ error: "Could not save your acceptance. Please try again." });
  }
});

export default router;
