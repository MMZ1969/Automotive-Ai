import prisma from "../lib/prisma.js";
import { logPoints } from "../lib/points.js";
import { TEST_ACCOUNT_EMAILS, hideTestAccountsExceptViewer } from "../lib/testAccounts.js";
import { checkComment, isTrustedFlagger } from "../lib/commentCheck.js";
import { rejectBlockedWords } from "../lib/wordFilter.js";
import { createAndSendNotification } from "./notification.controller.js";

// Fields of another user that are safe to send to any client. Never `user: true`:
// that ships the whole row (password hash, email, resetToken, pushToken...).
const PUBLIC_USER = { select: { id: true, name: true, profilePhoto: true, role: true, repPoints: true, isVerified: true, isCertified: true } };

// GET all posts
export const getAllPosts = async (req, res) => {
  try {
    const { type, search } = req.query;
    const viewerId = req.user?.id;
    const where = {
      AND: [hideTestAccountsExceptViewer(viewerId)],
    };
    if (type && type !== "ALL") where.postType = type;
    if (search) where.content = { contains: search, mode: "insensitive" };
    const posts = await prisma.post.findMany({
      where,
      orderBy: [
        {pinned: "desc"},
       { createdAt: "desc" },
      ],
      include: {
        user: { select: { id: true, name: true, profilePhoto: true, role: true, repPoints: true, isVerified: true, isCertified: true } },
        comments: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId: viewerId },
            ],
          },
          include: { user: PUBLIC_USER, likes: true },
          orderBy: { createdAt: "asc" },
        },
        likes: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId: viewerId },
            ],
          },
        },
      },
    });
    res.json(posts);
  } catch (err) {
    console.error("GET ALL POSTS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch posts" });
  }
};

// GET a single post by ID
export const getPostById = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const viewerId = req.user?.id;
    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, profilePhoto: true, role: true, repPoints: true, isVerified: true, isCertified: true } },
        comments: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId: viewerId },
            ],
          },
          include: { user: PUBLIC_USER, likes: true },
          orderBy: { createdAt: "asc" },
        },
        likes: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId: viewerId },
            ],
          },
        },
      },
    });
    if (!post) return res.status(404).json({ error: "Post not found" });
    // Nobody is told their own comment is collapsed for others.
    for (const c of post.comments) if (c.userId === viewerId) c.lowValue = false;
    res.json(post);

    // Opening a post counts as reading its notifications (question, comment,
    // like). Before 11/23 they stayed unread until the bell was opened, so a
    // question answered straight from the feed kept counting toward the icon
    // badge, which every push sets to the unread total.
    if (viewerId) {
      prisma.notification
        .updateMany({ where: { recipientId: viewerId, postId: id, read: false }, data: { read: true } })
        .catch((err) => console.error("MARK POST NOTIFS READ ERROR:", err.message));
    }
  } catch (err) {
    console.error("GET POST ERROR:", err);
    res.status(500).json({ error: "Failed to fetch post" });
  }
};

// CREATE a post
export const createPost = async (req, res) => {
  try {
    const { content, imageUrl, imageUrls, postType, servicePrice, serviceLocation, beforeImageUrl, afterImageUrl } = req.body;
    const userId = req.user.id;
    if (!content || content.trim() === "") {
      return res.status(400).json({ error: "Post content cannot be empty" });
    }
    if (rejectBlockedWords(res, content, "post", userId)) return;
    const validTypes = ["VANITY", "QUESTION", "SERVICE", "BEFORE_AFTER"];
    const type = validTypes.includes(postType) ? postType : "VANITY";
    const post = await prisma.post.create({
      data: {
        content,
        userId,
        imageUrl: imageUrl || (imageUrls?.[0] || null),
        imageUrls: imageUrls || [],
        postType: type,
        servicePrice: servicePrice || null,
        serviceLocation: serviceLocation || null,
        beforeImageUrl: beforeImageUrl || null,
        afterImageUrl: afterImageUrl || null,
      },
    });

    const repToAward = type === "QUESTION" ? 2 : 1;
    await prisma.user.update({
      where: { id: userId },
      data: { repPoints: { increment: repToAward } },
    });
    logPoints(userId, repToAward, type === "QUESTION" ? "question" : "post", { refId: post.id });

    res.json(post);

    // After responding: tell mechanics a question landed (fire-and-forget).
    if (type === "QUESTION") notifyMechanicsOfQuestion(post, userId).catch(() => {});
  } catch (err) {
    console.error("CREATE POST ERROR:", err);
    res.status(500).json({ error: "Failed to create post" });
  }
};

// New QUESTION post → in-app notification (+ push if they have a token) to
// every mechanic, so questions get answered and mechanics have a reason to
// open the app (11/22 reports: 27 mechanic signups, 8 ever used the app).
// A mechanic gets at most one of these per QUESTION_NOTIFY_GAP_HOURS, so a
// burst of questions doesn't spam anyone. Skips the author, banned and
// unverified-email accounts. createAndSendNotification already skips
// test-account authors.
const QUESTION_NOTIFY_GAP_HOURS = 3;

async function notifyMechanicsOfQuestion(post, authorId) {
  try {
    const mechanics = await prisma.user.findMany({
      where: { role: "MECHANIC", isBanned: false, emailVerified: true, id: { not: authorId } },
      select: { id: true },
    });
    if (mechanics.length === 0) return;

    const since = new Date(Date.now() - QUESTION_NOTIFY_GAP_HOURS * 3600 * 1000);
    const recent = await prisma.notification.findMany({
      where: { type: "question", createdAt: { gte: since }, recipientId: { in: mechanics.map((m) => m.id) } },
      select: { recipientId: true },
    });
    const skip = new Set(recent.map((n) => n.recipientId));

    const firstLine = String(post.content || "").split("\n").find((l) => l.trim()) || "";
    const preview = firstLine.length > 80 ? `${firstLine.slice(0, 77)}…` : firstLine;
    const message = `❓ New question: "${preview}" Can you help?`;

    let sent = 0;
    for (const m of mechanics) {
      if (skip.has(m.id)) continue;
      await createAndSendNotification({ recipientId: m.id, actorId: authorId, type: "question", postId: post.id, message });
      sent++;
    }
    console.log(`QUESTION NOTIFY | post=${post.id} | mechanics=${mechanics.length} | sent=${sent} | throttled=${skip.size}`);
  } catch (err) {
    console.error("QUESTION NOTIFY ERROR:", err);
  }
}

// UPDATE a post
export const updatePost = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { content } = req.body;

    const existing = await prisma.post.findUnique({ where: { id }, select: { userId: true } });
    if (!existing) return res.status(404).json({ error: "Post not found" });
    if (existing.userId !== req.user.id) {
      return res.status(403).json({ error: "Not authorized to edit this post" });
    }
    if (rejectBlockedWords(res, content, "post edit", req.user.id)) return;

    const post = await prisma.post.update({ where: { id }, data: { content } });
    res.json(post);
  } catch (err) {
    console.error("UPDATE POST ERROR:", err);
    res.status(500).json({ error: "Failed to update post" });
  }
};

// DELETE a post
export const deletePost = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user.id;

    const existing = await prisma.post.findUnique({ where: { id }, select: { userId: true } });
    if (!existing) return res.status(404).json({ error: "Post not found" });

    // Owner or admin only — this endpoint previously had no ownership check,
    // so any logged-in user could delete any post by id.
    if (existing.userId !== userId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true } });
      if (!user?.isAdmin) {
        return res.status(403).json({ error: "Not authorized to delete this post" });
      }
    }

    // Likes on this post's comments (commentId set, postId null) must go too,
    // or the comment delete below trips a foreign-key error.
    await prisma.like.deleteMany({ where: { OR: [{ postId: id }, { comment: { postId: id } }] } });
    await prisma.comment.deleteMany({ where: { postId: id } });
    await prisma.report.deleteMany({ where: { postId: id } });
    await prisma.post.delete({ where: { id } });

    res.json({ message: "Post deleted" });
  } catch (err) {
    console.error("DELETE POST ERROR:", err);
    res.status(500).json({ error: "Failed to delete post" });
  }
};

// TOGGLE LIKE
export const toggleLike = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const userId = req.user.id;

    const existing = await prisma.like.findUnique({
      where: { postId_userId: { postId, userId } },
    });

    const post = await prisma.post.findUnique({ where: { id: postId } });

    if (existing) {
      await prisma.like.delete({
        where: { postId_userId: { postId, userId } },
      });
      if (post && post.userId !== userId) {
        await prisma.user.update({
          where: { id: post.userId },
          data: { repPoints: { decrement: 2 } },
        });
        logPoints(post.userId, -2, "post_like", { actorId: userId, refId: postId });
      }
      return res.json({ liked: false });
    } else {
      await prisma.like.create({ data: { postId, userId } });

      if (post && post.userId !== userId) {
        await prisma.user.update({
          where: { id: post.userId },
          data: { repPoints: { increment: 2 } },
        });
        logPoints(post.userId, 2, "post_like", { actorId: userId, refId: postId });
      }

      res.json({ liked: true });

      if (post && post.userId !== userId) {
        (async () => {
          try {
            const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
            await createAndSendNotification({
              recipientId: post.userId,
              actorId: userId,
              type: "like",
              postId,
              message: `${actor?.name || "Someone"} gave your post the checkered flag 🏁`,
            });
          } catch (notifyErr) {
            console.error("LIKE NOTIFICATION ERROR:", notifyErr);
          }
        })();
      }
      return;
    }
  } catch (err) {
    console.error("TOGGLE LIKE ERROR:", err);
    res.status(500).json({ error: "Failed to toggle like" });
  }
};

// ADD COMMENT
export const addComment = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const userId = req.user.id;
    const { content } = req.body;

    if (!content || content.trim() === "") {
      return res.status(400).json({ error: "Comment content cannot be empty" });
    }
    if (rejectBlockedWords(res, content, "comment", userId)) return;

    const comment = await prisma.comment.create({
      data: { content, userId, postId },
      include: { user: PUBLIC_USER },
    });

    res.json(comment);
    checkComment(comment.id); // after responding; never throws

    const post = await prisma.post.findUnique({ where: { id: postId } });
    if (post && post.userId !== userId) {
      (async () => {
        try {
          await prisma.user.update({
            where: { id: post.userId },
            data: { repPoints: { increment: 1 } },
          });
          logPoints(post.userId, 1, "comment_received", { actorId: userId, refId: comment.id });

          const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
          await createAndSendNotification({
            recipientId: post.userId,
            actorId: userId,
            type: "comment",
            postId,
            message: `${actor?.name || "Someone"} commented on your post 💬`,
          });
        } catch (notifyErr) {
          console.error("COMMENT NOTIFICATION ERROR:", notifyErr);
        }
      })();
    }
  } catch (err) {
    console.error("ADD COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to add comment" });
  }
};

// ADD REPLY (a comment with a parentId)
export const addReply = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const parentId = Number(req.params.commentId);
    const userId = req.user.id;
    const { content } = req.body;

    if (!content || content.trim() === "") {
      return res.status(400).json({ error: "Reply cannot be empty" });
    }
    if (rejectBlockedWords(res, content, "reply", userId)) return;

    const reply = await prisma.comment.create({
      data: { content, userId, postId, parentId },
      include: { user: PUBLIC_USER },
    });

    res.json(reply);
    checkComment(reply.id); // after responding; never throws

    (async () => {
      try {
        const parentComment = await prisma.comment.findUnique({
          where: { id: parentId },
          select: { userId: true },
        });

        if (parentComment && parentComment.userId !== userId) {
          const actor = await prisma.user.findUnique({
            where: { id: userId },
            select: { name: true },
          });
          await createAndSendNotification({
            recipientId: parentComment.userId,
            actorId: userId,
            type: "comment",
            postId,
            message: `${actor?.name || "Someone"} replied to your comment 💬`,
          });
        }
      } catch (notifyErr) {
        console.error("REPLY NOTIFICATION ERROR:", notifyErr);
      }
    })();
  } catch (err) {
    console.error("ADD REPLY ERROR:", err);
    res.status(500).json({ error: "Failed to add reply" });
  }
};

// Comment likes started earning rep on this date (deploy of 2026-12-07).
const COMMENT_LIKE_REP_SINCE = new Date("2026-12-08T00:00:00Z");

// TOGGLE LIKE ON A COMMENT
export const toggleCommentLike = async (req, res) => {
  try {
    const commentId = Number(req.params.commentId);
    const userId = req.user.id;

    const existing = await prisma.like.findUnique({
      where: { commentId_userId: { commentId, userId } },
    });

    const comment = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    if (existing) {
      await prisma.like.delete({
        where: { commentId_userId: { commentId, userId } },
      });
      // Only take back rep that was actually given: likes from before
      // COMMENT_LIKE_REP_SINCE never awarded any.
      if (comment.userId !== userId && existing.createdAt >= COMMENT_LIKE_REP_SINCE) {
        await prisma.user.update({
          where: { id: comment.userId },
          data: { repPoints: { decrement: 2 } },
        });
        logPoints(comment.userId, -2, "comment_like", { actorId: userId, refId: commentId });
      }
      return res.json({ liked: false });
    } else {
      await prisma.like.create({ data: { commentId, userId } });

      // A 🏁 on someone's comment/answer earns them +2, same as a post like.
      if (comment.userId !== userId) {
        await prisma.user.update({
          where: { id: comment.userId },
          data: { repPoints: { increment: 2 } },
        });
        logPoints(comment.userId, 2, "comment_like", { actorId: userId, refId: commentId });
      }

      res.json({ liked: true });

      // A 🏁 from the person who asked, or a reviewed mechanic, brings a
      // collapsed comment back for good.
      if (comment.lowValue && comment.userId !== userId) {
        (async () => {
          try {
            const [flagger, post] = await Promise.all([
              prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, isVerified: true } }),
              prisma.post.findUnique({ where: { id: comment.postId }, select: { userId: true } }),
            ]);
            if (isTrustedFlagger(flagger, post?.userId)) {
              await prisma.comment.updateMany({ where: { id: commentId }, data: { lowValue: false } });
            }
          } catch (err) {
            console.error("COMMENT UNHIDE ERROR:", err);
          }
        })();
      }

      if (comment.userId !== userId) {
        (async () => {
          try {
            const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
            await createAndSendNotification({
              recipientId: comment.userId,
              actorId: userId,
              type: "comment_like",
              postId: comment.postId,
              message: `${actor?.name || "Someone"} gave your comment the checkered flag 🏁`,
            });
          } catch (notifyErr) {
            console.error("COMMENT LIKE NOTIFICATION ERROR:", notifyErr);
          }
        })();
      }
      return;
    }
  } catch (err) {
    console.error("TOGGLE COMMENT LIKE ERROR:", err);
    res.status(500).json({ error: "Failed to toggle comment like" });
  }
};

// DELETE a comment or reply
// EDIT own comment or reply (1.0.33). Author only (admins can delete, not
// rewrite someone's words). Same content rule as adding one; sets editedAt.
const COMMENT_MAX_LENGTH = 5000;
export const updateComment = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const commentId = Number(req.params.commentId);
    const content = typeof req.body?.content === "string" ? req.body.content : "";

    if (!content.trim()) {
      return res.status(400).json({ error: "Comment content cannot be empty" });
    }
    if (content.length > COMMENT_MAX_LENGTH) {
      return res.status(400).json({ error: `Comments can be up to ${COMMENT_MAX_LENGTH} characters.` });
    }

    const existing = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { userId: true, postId: true, content: true },
    });
    if (!existing || existing.postId !== postId) return res.status(404).json({ error: "Comment not found" });
    if (existing.userId !== req.user.id) {
      return res.status(403).json({ error: "You can only edit your own comments" });
    }
    if (existing.content === content) {
      return res.json({ id: commentId, content, unchanged: true });
    }
    if (rejectBlockedWords(res, content, "comment edit", req.user.id)) return;

    const updated = await prisma.comment.update({
      where: { id: commentId },
      data: { content, editedAt: new Date() },
      select: { id: true, content: true, editedAt: true },
    });
    res.json(updated);
    checkComment(commentId); // the new wording gets a new rating
  } catch (err) {
    console.error("UPDATE COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to update comment" });
  }
};

export const deleteComment = async (req, res) => {
  try {
    const commentId = Number(req.params.commentId);
    const userId = req.user.id;

    const comment = await prisma.comment.findUnique({ where: { id: commentId } });
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    if (comment.userId !== userId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true } });
      if (!user?.isAdmin) {
        return res.status(403).json({ error: "Not authorized to delete this comment" });
      }
    }

    const replies = await prisma.comment.findMany({ where: { parentId: commentId }, select: { id: true } });
    const replyIds = replies.map((r) => r.id);

    await prisma.like.deleteMany({ where: { commentId: { in: [commentId, ...replyIds] } } });
    if (replyIds.length > 0) {
      await prisma.comment.deleteMany({ where: { id: { in: replyIds } } });
    }
    await prisma.comment.delete({ where: { id: commentId } });

    res.json({ message: "Comment deleted" });
  } catch (err) {
    console.error("DELETE COMMENT ERROR:", err);
    res.status(500).json({ error: "Failed to delete comment" });
  }
};

// GET FOLLOWING POSTS
export const getFollowingPosts = async (req, res) => {
  try {
    const userId = req.user.id;
    const { type } = req.query;
    const following = await prisma.follow.findMany({
      where: { followerId: userId },
      select: { followingId: true },
    });
    const followingIds = following.map((f) => f.followingId);
    const where = {
      userId: { in: followingIds },
      ...(type && type !== "ALL" ? { postType: type } : {}),
    };
    const posts = await prisma.post.findMany({
      where,
      orderBy: [
        { pinned: "desc" },
        { createdAt: "desc" },
      ],
      include: {
        user: { select: { id: true, name: true, profilePhoto: true, role: true, repPoints: true, isVerified: true, isCertified: true } },
        comments: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId },
            ],
          },
          include: { user: PUBLIC_USER, likes: true },
          orderBy: { createdAt: "asc" },
        },
        likes: {
          where: {
            OR: [
              { user: { email: { notIn: TEST_ACCOUNT_EMAILS } } },
              { userId },
            ],
          },
        },
      },
    });
    res.json(posts);
  } catch (err) {
    console.error("GET FOLLOWING POSTS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch following posts" });
  }
};

// REPORT POST
export const reportPost = async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const reporterId = req.user.id;
    const { reason } = req.body;

    if (!reason || reason.trim() === "") {
      return res.status(400).json({ error: "Reason is required" });
    }

    const existing = await prisma.report.findFirst({
      where: { reporterId, postId },
    });

    if (existing) {
      return res.status(400).json({ error: "You already reported this post" });
    }

    await prisma.report.create({
      data: { reporterId, postId, reason },
    });

    try {
      const post = await prisma.post.findUnique({ where: { id: postId }, select: { content: true } });
      const admins = await prisma.user.findMany({
        where: { isAdmin: true },
        select: { id: true },
      });
      await Promise.all(admins.map(admin =>
        createAndSendNotification({
          recipientId: admin.id,
          actorId: reporterId,
          type: "post_reported",
          postId,
          message: `🚨 Post reported — Reason: ${reason}${post?.content ? ` | "${post.content.slice(0, 60)}${post.content.length > 60 ? "..." : ""}"` : ""}`,
        })
      ));
    } catch (notifyErr) {
      console.error("REPORT POST NOTIFY ADMIN ERROR:", notifyErr);
    }

    res.json({ success: true, message: "Post reported successfully" });
  } catch (err) {
    console.error("REPORT POST ERROR:", err);
    res.status(500).json({ error: "Failed to report post" });
  }
};

// REPORT JOB
export const reportJob = async (req, res) => {
  try {
    const jobId = Number(req.params.id);
    const reporterId = req.user.id;
    const { reason } = req.body;

    if (!reason || reason.trim() === "") {
      return res.status(400).json({ error: "Reason is required" });
    }

    const job = await prisma.job.findUnique({ where: { id: jobId } });
    if (!job) return res.status(404).json({ error: "Job not found" });

    const existing = await prisma.report.findFirst({
      where: { reporterId, jobId },
    });
    if (existing) {
      return res.status(400).json({ error: "You already reported this job" });
    }

    await prisma.report.create({
      data: { reporterId, jobId, reason },
    });

    const admins = await prisma.user.findMany({
      where: { isAdmin: true },
      select: { id: true },
    });
    await Promise.all(admins.map(admin =>
      createAndSendNotification({
        recipientId: admin.id,
        actorId: reporterId,
        type: "job_reported",
        jobId,
        message: `🚨 Job reported: "${job.title}" — Reason: ${reason}`,
      })
    ));

    res.json({ success: true, message: "Job reported successfully" });
  } catch (err) {
    console.error("REPORT JOB ERROR:", err);
    res.status(500).json({ error: "Failed to report job" });
  }
};

// SEARCH POSTS
export const searchPosts = async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) {
      return res.json([]);
    }
    const posts = await prisma.post.findMany({
      where: {
        content: {
          contains: q,
          mode: "insensitive",
        },
        AND: [hideTestAccountsExceptViewer(req.user?.id)],
      },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, profilePhoto: true, role: true, repPoints: true, isVerified: true, isCertified: true } },
        likes: true,
        comments: true,
      },
    });
    res.json(posts);
  } catch (err) {
    console.error("SEARCH POSTS ERROR:", err);
    res.status(500).json({ error: "Failed to search posts" });
  }
};

// GET SIMILAR POSTS
export const getSimilarPosts = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) return res.status(404).json({ error: "Post not found" });

    const similar = await prisma.post.findMany({
      where: {
        postType: post.postType,
        id: { not: id },
        AND: [hideTestAccountsExceptViewer(req.user?.id)],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        user: { select: { id: true, name: true, profilePhoto: true, role: true } },
        likes: true,
        comments: true,
      },
    });

    res.json(similar);
  } catch (err) {
    console.error("GET SIMILAR POSTS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch similar posts" });
  }
};

// PIN / UNPIN a post (admin only)
export const togglePinPost = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const userId = req.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isAdmin: true },
    });

    if (!user?.isAdmin) {
      return res.status(403).json({ error: "Not authorized" });
    }

    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) return res.status(404).json({ error: "Post not found" });

    const updated = await prisma.post.update({
      where: { id },
      data: { pinned: !post.pinned },
    });

    res.json({ pinned: updated.pinned });
  } catch (err) {
    console.error("TOGGLE PIN ERROR:", err);
    res.status(500).json({ error: "Failed to toggle pin" });
  }
};