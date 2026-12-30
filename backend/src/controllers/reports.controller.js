// src/controllers/reports.controller.js
// Filing reports on comments and messages, and admin-only moderation of all
// user reports (posts, jobs, comments, messages). Filing a post or job report
// lives in posts.controller.js.
import prisma from "../lib/prisma.js";
import { setUserBanned } from "../lib/banList.js";
import { createAndSendNotification } from "./notification.controller.js";

const ACTIONS = [
  "DISMISS",            // report is unfounded; nothing happens to the content
  "REMOVE_CONTENT",     // delete the reported post, comment (with its replies) or message
  "REMOVE_AND_BAN_OWNER", // same, and ban its author
  "BAN_OWNER",          // ban the author, leave content
  "BAN_REPORTER",       // report looks abusive/bot-made: dismiss it and ban the reporter
];

class ModerationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function requireAdmin(req, res) {
  const admin = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { isAdmin: true },
  });
  if (!admin?.isAdmin) {
    res.status(403).json({ error: "Admin access required" });
    return false;
  }
  return true;
}

// Ban (never toggle) a user inside a transaction. Admins and the acting admin
// are protected so a bad click can't lock everyone out.
async function banInTx(tx, userId, adminId) {
  if (!userId) throw new ModerationError(400, "No user to ban for this report");
  if (userId === adminId) throw new ModerationError(400, "You can't ban yourself");
  const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true, isAdmin: true } });
  if (!target) throw new ModerationError(404, "User not found");
  if (target.isAdmin) throw new ModerationError(400, "Can't ban an admin account");
  await setUserBanned(tx, target, true, "Banned from a report");
}

// ── Filing ───────────────────────────────────────────────────────────────────

const REASON_MAX = 200;

function cleanReason(reason) {
  return typeof reason === "string" ? reason.trim().slice(0, REASON_MAX) : "";
}

// Type is "post_reported" for every report so app versions before 1.0.36 also
// open the Reports tab when an admin taps it.
async function notifyAdmins({ reporterId, postId, message }) {
  try {
    const admins = await prisma.user.findMany({ where: { isAdmin: true }, select: { id: true } });
    await Promise.all(admins.map((admin) =>
      createAndSendNotification({ recipientId: admin.id, actorId: reporterId, type: "post_reported", postId, message })
    ));
  } catch (err) {
    console.error("REPORT NOTIFY ADMIN ERROR:", err);
  }
}

// POST /api/posts/:id/comments/:commentId/report   body: { reason }
export async function reportComment(req, res) {
  try {
    const postId = Number(req.params.id);
    const commentId = Number(req.params.commentId);
    const reporterId = req.user.id;
    const reason = cleanReason(req.body?.reason);
    if (!reason) return res.status(400).json({ error: "Reason is required" });
    if (!Number.isInteger(commentId)) return res.status(400).json({ error: "Bad comment id" });

    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { id: true, postId: true, userId: true, content: true },
    });
    if (!comment || comment.postId !== postId) return res.status(404).json({ error: "Comment not found" });
    if (comment.userId === reporterId) return res.status(400).json({ error: "You can't report your own comment" });

    const existing = await prisma.report.findFirst({ where: { reporterId, commentId }, select: { id: true } });
    if (existing) return res.status(400).json({ error: "You've already reported this comment." });

    await prisma.report.create({
      data: { reporterId, commentId, reason, targetOwnerId: comment.userId, targetSnapshot: comment.content },
    });

    res.json({ success: true });

    const text = comment.content.length > 60 ? `${comment.content.slice(0, 60)}...` : comment.content;
    notifyAdmins({ reporterId, postId, message: `🚨 Comment reported — Reason: ${reason} | "${text}"` });
  } catch (err) {
    console.error("REPORT COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to report comment" });
  }
}

// POST /api/messages/:messageId/report   body: { reason }
// Only the person who received the message can report it. Admins then see that
// one message, not the rest of the conversation.
export async function reportMessage(req, res) {
  try {
    const messageId = Number(req.params.messageId);
    const reporterId = req.user.id;
    const reason = cleanReason(req.body?.reason);
    if (!reason) return res.status(400).json({ error: "Reason is required" });
    if (!Number.isInteger(messageId)) return res.status(400).json({ error: "Bad message id" });

    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, senderId: true, receiverId: true, content: true, mediaUrl: true, mediaType: true },
    });
    // Same answer for "doesn't exist" and "not yours", so ids can't be probed.
    if (!message || message.receiverId !== reporterId) return res.status(404).json({ error: "Message not found" });

    const existing = await prisma.report.findFirst({ where: { reporterId, messageId }, select: { id: true } });
    if (existing) return res.status(400).json({ error: "You've already reported this message." });

    // Keep the media link too: either person can delete the conversation.
    const snapshot = [message.content, message.mediaUrl ? `[${message.mediaType || "media"}] ${message.mediaUrl}` : ""]
      .filter(Boolean).join("\n");
    await prisma.report.create({
      data: { reporterId, messageId, reason, targetOwnerId: message.senderId, targetSnapshot: snapshot },
    });

    res.json({ success: true });

    notifyAdmins({ reporterId, message: `🚨 Private message reported — Reason: ${reason}` });
  } catch (err) {
    console.error("REPORT MESSAGE ERROR:", err);
    res.status(500).json({ error: "Failed to report message" });
  }
}

// ── Moderation ───────────────────────────────────────────────────────────────

const OWNER_FIELDS = { id: true, name: true, email: true, isBanned: true, isAdmin: true };

// Comment and message reports hold plain ids, so look the content up here.
// Adds comment/message (null once deleted) and owner (found by targetOwnerId,
// so the author can still be banned after the content is gone).
async function attachTargets(reports) {
  const pick = (key) => [...new Set(reports.map((r) => r[key]).filter(Boolean))];
  const commentIds = pick("commentId");
  const messageIds = pick("messageId");
  if (!commentIds.length && !messageIds.length) return reports;

  const ownerIds = [...new Set(reports.filter((r) => r.commentId || r.messageId).map((r) => r.targetOwnerId).filter(Boolean))];
  const [comments, messages, owners] = await Promise.all([
    prisma.comment.findMany({ where: { id: { in: commentIds } }, select: { id: true, postId: true, parentId: true, content: true, createdAt: true } }),
    prisma.message.findMany({ where: { id: { in: messageIds } }, select: { id: true, content: true, mediaUrl: true, mediaType: true, createdAt: true } }),
    prisma.user.findMany({ where: { id: { in: ownerIds } }, select: OWNER_FIELDS }),
  ]);
  const byId = (rows) => new Map(rows.map((x) => [x.id, x]));
  const c = byId(comments), m = byId(messages), o = byId(owners);
  return reports.map((r) =>
    r.commentId || r.messageId
      ? { ...r, comment: c.get(r.commentId) ?? null, message: m.get(r.messageId) ?? null, owner: o.get(r.targetOwnerId) ?? null }
      : r
  );
}

// A comment and every reply under it, at any depth.
async function commentTreeIds(tx, rootId) {
  const all = [rootId];
  let frontier = [rootId];
  while (frontier.length) {
    const rows = await tx.comment.findMany({ where: { parentId: { in: frontier } }, select: { id: true } });
    frontier = rows.map((r) => r.id).filter((id) => !all.includes(id));
    all.push(...frontier);
  }
  return all;
}

// GET /api/admin/reports?status=open|resolved   (default open)
export async function listReports(req, res) {
  try {
    if (!(await requireAdmin(req, res))) return;

    const resolved = req.query.status === "resolved";
    const reports = await prisma.report.findMany({
      where: { status: resolved ? { not: "OPEN" } : "OPEN" },
      orderBy: resolved ? { resolvedAt: "desc" } : { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        createdAt: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        targetOwnerId: true,
        targetSnapshot: true,
        commentId: true,
        messageId: true,
        reporter: {
          select: {
            id: true, name: true, email: true, emailVerified: true, isBanned: true, createdAt: true,
            _count: { select: { reports: true } },
          },
        },
        post: {
          select: {
            id: true, content: true, imageUrl: true, createdAt: true,
            user: { select: { id: true, name: true, email: true, isBanned: true, isAdmin: true } },
          },
        },
        job: {
          select: {
            id: true, title: true, description: true, status: true,
            poster: { select: { id: true, name: true, email: true, isBanned: true, isAdmin: true } },
          },
        },
      },
    });

    res.json(await attachTargets(reports));
  } catch (err) {
    console.error("LIST REPORTS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch reports" });
  }
}

// GET /api/admin/reports/open-count
export async function getOpenReportCount(req, res) {
  try {
    if (!(await requireAdmin(req, res))) return;
    const count = await prisma.report.count({ where: { status: "OPEN" } });
    res.json({ count });
  } catch (err) {
    console.error("OPEN REPORT COUNT ERROR:", err);
    res.status(500).json({ error: "Failed to count reports" });
  }
}

// POST /api/admin/reports/:id/resolve   body: { action }
export async function resolveReport(req, res) {
  try {
    if (!(await requireAdmin(req, res))) return;

    const adminId = req.user.id;
    const reportId = Number(req.params.id);
    const { action } = req.body;

    if (!ACTIONS.includes(action)) {
      return res.status(400).json({ error: "Invalid action" });
    }

    const report = await prisma.report.findUnique({
      where: { id: reportId },
      include: {
        post: { select: { id: true, content: true, userId: true } },
        job: { select: { id: true, userId: true } },
      },
    });
    if (!report) return res.status(404).json({ error: "Report not found" });
    if (report.status !== "OPEN") {
      return res.status(400).json({ error: "This report has already been handled" });
    }

    const ownerId = report.post?.userId ?? report.job?.userId ?? report.targetOwnerId ?? null;
    const removesContent = action === "REMOVE_CONTENT" || action === "REMOVE_AND_BAN_OWNER";

    const isComment = !!report.commentId;
    const isMessage = !!report.messageId;

    if (removesContent && !report.post && !isComment && !isMessage) {
      return res.status(400).json({
        error: "Removing jobs isn't supported here — dismiss the report or ban the poster instead.",
      });
    }

    const now = new Date();
    const closeFields = (resolution, status = "RESOLVED") => ({
      status,
      resolution,
      resolvedAt: now,
      resolvedById: adminId,
    });

    await prisma.$transaction(async (tx) => {
      if (removesContent && (isComment || isMessage)) {
        const { commentId, messageId } = report;
        const found = isComment
          ? await tx.comment.findUnique({ where: { id: commentId }, select: { id: true } })
          : await tx.message.findUnique({ where: { id: messageId }, select: { id: true } });
        if (!found) throw new ModerationError(400, "This was already deleted. Dismiss the report or ban the author.");

        const withBan = action === "REMOVE_AND_BAN_OWNER";
        if (withBan) await banInTx(tx, ownerId, adminId);

        if (isComment) {
          const ids = await commentTreeIds(tx, commentId);
          await tx.like.deleteMany({ where: { commentId: { in: ids } } });
          await tx.comment.deleteMany({ where: { id: { in: ids } } });
        } else {
          await tx.message.delete({ where: { id: messageId } });
        }
        const resolution = `${isComment ? "COMMENT" : "MESSAGE"}_REMOVED${withBan ? "_OWNER_BANNED" : ""}`;
        await tx.report.updateMany({
          where: { status: "OPEN", ...(isComment ? { commentId } : { messageId }) },
          data: closeFields(resolution),
        });
        return;
      }

      if (removesContent) {
        const postId = report.post.id;
        const resolution = action === "REMOVE_AND_BAN_OWNER" ? "POST_REMOVED_OWNER_BANNED" : "POST_REMOVED";
        const keep = { targetOwnerId: ownerId, targetSnapshot: report.post.content, postId: null };

        if (action === "REMOVE_AND_BAN_OWNER") await banInTx(tx, ownerId, adminId);

        // The Report -> Post foreign key means every report on this post has to
        // let go of it before the post can be deleted. Open ones get closed with
        // this resolution; already-closed ones keep their earlier outcome but
        // retain the post text so the history still makes sense.
        await tx.report.updateMany({ where: { postId, status: "OPEN" }, data: { ...closeFields(resolution), ...keep } });
        await tx.report.updateMany({ where: { postId }, data: keep });

        await tx.like.deleteMany({ where: { OR: [{ postId }, { comment: { postId } }] } });
        await tx.comment.deleteMany({ where: { postId } });
        await tx.post.delete({ where: { id: postId } });
        return;
      }

      if (action === "BAN_OWNER") {
        await banInTx(tx, ownerId, adminId);
        await tx.report.update({ where: { id: reportId }, data: closeFields("OWNER_BANNED") });
        return;
      }

      if (action === "BAN_REPORTER") {
        await banInTx(tx, report.reporterId, adminId);
        await tx.report.update({ where: { id: reportId }, data: closeFields("REPORTER_BANNED", "DISMISSED") });
        return;
      }

      // DISMISS
      await tx.report.update({ where: { id: reportId }, data: closeFields("DISMISSED", "DISMISSED") });
    });

    res.json({ success: true });
  } catch (err) {
    if (err instanceof ModerationError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("RESOLVE REPORT ERROR:", err);
    res.status(500).json({ error: "Failed to resolve report" });
  }
}
