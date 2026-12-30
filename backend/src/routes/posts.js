// src/routes/posts.js
import express from "express";
import * as postsController from "../controllers/posts.controller.js";
import { reportPost } from "../controllers/posts.controller.js";
import { reportComment } from "../controllers/reports.controller.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", authMiddleware, postsController.getAllPosts);
router.get("/following", authMiddleware, postsController.getFollowingPosts);
router.get("/search", authMiddleware, postsController.searchPosts);
router.post("/", authMiddleware, postsController.createPost);
router.get("/:id", authMiddleware, postsController.getPostById);
router.get("/:id/similar", authMiddleware, postsController.getSimilarPosts);
router.put("/:id", authMiddleware, postsController.updatePost);
router.delete("/:id", authMiddleware, postsController.deletePost);
router.post("/:id/like", authMiddleware, postsController.toggleLike);
router.post("/:id/comments", authMiddleware, postsController.addComment);
router.post("/:id/comments/:commentId/reply", authMiddleware, postsController.addReply);
router.post("/:id/comments/:commentId/like", authMiddleware, postsController.toggleCommentLike);
router.put("/:id/comments/:commentId", authMiddleware, postsController.updateComment);
router.delete("/:id/comments/:commentId", authMiddleware, postsController.deleteComment);
router.post("/:id/report", authMiddleware, reportPost);
router.post("/:id/comments/:commentId/report", authMiddleware, reportComment);
router.post("/:id/pin", authMiddleware, postsController.togglePinPost);

export default router;