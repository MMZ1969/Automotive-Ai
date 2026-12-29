import express from "express";
import { banUser, blockUser, getAllUsers, getBlockedUsers, getFollowers, getFollowing, getLeaderboard, getMe, getMechanicStats, getMechanics, getSuggestions, getUserProfile, getVerificationRequests, requestVerification, savePushToken, searchUsers, updateProfile, verifyMechanic } from "../controllers/user.controller.js";
import prisma from "../lib/prisma.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/leaderboard", authMiddleware, getLeaderboard);
router.get("/me", authMiddleware, getMe);
router.put("/me", authMiddleware, updateProfile);
router.get("/search", authMiddleware, searchUsers);
router.get("/suggestions", authMiddleware, getSuggestions);
router.get("/blocked", authMiddleware, getBlockedUsers);
router.get("/mechanics", authMiddleware, getMechanics);
router.get("/admin/all", authMiddleware, getAllUsers);
router.post("/:id/ban", authMiddleware, banUser);
router.get("/:id/profile", authMiddleware, getUserProfile);
router.get("/:id/mechanic-stats", authMiddleware, getMechanicStats);
// Badge details for the tap-for-details note (1.0.34, attorney memo 12/27).
// reviewedAt comes from the newest approved entry in verificationHistory
// (kept since 12/20); null for older approvals, and the note then has no date.
router.get("/:id/badge", authMiddleware, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });
    const u = await prisma.user.findUnique({
      where: { id },
      select: { role: true, isVerified: true, isCertified: true, verificationHistory: true },
    });
    if (!u || u.role !== "MECHANIC" || !u.isVerified) return res.json({ tier: null, reviewedAt: null });
    const tier = u.isCertified ? "certified" : "verified";
    let reviewedAt = null;
    try {
      const history = JSON.parse(u.verificationHistory || "[]");
      const match = history
        .filter((h) => h && h.decision === "approved" && (tier === "verified" || h.level === "certified"))
        .pop();
      reviewedAt = match?.reviewedAt ?? null;
    } catch {}
    res.json({ tier, reviewedAt });
  } catch (err) {
    console.error("BADGE INFO ERROR:", err);
    res.status(500).json({ error: "Could not load badge details" });
  }
});
router.post("/push-token", authMiddleware, savePushToken);
router.post("/availability", authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { isAvailable: !user.isAvailable },
    });
    res.json({ isAvailable: updated.isAvailable });
  } catch (err) {
    console.error("TOGGLE AVAILABILITY ERROR:", err);
    res.status(500).json({ error: "Failed to update availability" });
  }
});
router.post("/:id/block", authMiddleware, blockUser);
router.get("/:id/followers", authMiddleware, getFollowers);
router.get("/:id/following", authMiddleware, getFollowing);
router.post("/verification-request", authMiddleware, requestVerification);
router.get("/verification-requests", authMiddleware, getVerificationRequests);
router.post("/:id/verify", authMiddleware, verifyMechanic);

export default router;