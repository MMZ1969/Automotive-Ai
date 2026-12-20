import express from "express";
import prisma from "../lib/prisma.js";
import { logPoints } from "../lib/points.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { hideTestAccountsExceptViewer } from "../lib/testAccounts.js";

const router = express.Router();

// GET all upcoming car shows
router.get("/", authMiddleware, async (req, res) => {
  try {
    const shows = await prisma.carShow.findMany({
      where: {
        date: { gte: new Date() },
        AND: [hideTestAccountsExceptViewer(req.user?.id)],
      },
      orderBy: { date: "asc" },
      include: {
        user: {
          select: { id: true, name: true, profilePhoto: true, role: true, isVerified: true, isCertified: true },
        },
        attendees: {
  where: hideTestAccountsExceptViewer(req.user?.id),
  select: {
    userId: true,
    user: {
      select: { id: true, name: true, profilePhoto: true, role: true },
    },
  },
},
      },
    });
    res.json(shows);
  } catch (err) {
    console.error("GET CAR SHOWS ERROR:", err);
    res.status(500).json({ error: "Failed to fetch car shows" });
  }
});

// GET single car show
router.get("/:id", authMiddleware, async (req, res) => {
  try {
    const show = await prisma.carShow.findUnique({
      where: { id: parseInt(req.params.id) },
      include: {
        user: {
          select: { id: true, name: true, profilePhoto: true, role: true, isVerified: true, isCertified: true },
        },
        attendees: {
  select: {
    userId: true,
    user: {
      select: { id: true, name: true, profilePhoto: true, role: true },
    },
  },
},
      },
    });
    if (!show) return res.status(404).json({ error: "Car show not found" });
    res.json(show);
  } catch (err) {
    console.error("GET CAR SHOW ERROR:", err);
    res.status(500).json({ error: "Failed to fetch car show" });
  }
});

// POST create a car show
router.post("/", authMiddleware, async (req, res) => {
  try {
    const { name, description, location, date, imageUrl } = req.body;
    if (!name || !location || !date) {
      return res.status(400).json({ error: "Name, location, and date are required" });
    }
    const show = await prisma.carShow.create({
      data: {
        userId: req.user.id,
        name,
        description,
        location,
        date: new Date(date),
        imageUrl,
      },
      include: {
        user: {
          select: { id: true, name: true, profilePhoto: true, role: true, isVerified: true, isCertified: true },
        },
        attendees: {
  select: {
    userId: true,
    user: {
      select: { id: true, name: true, profilePhoto: true, role: true },
    },
  },
},
      },
    });

    // Also create a real Post so this shows up in the main Feed —
    // reuses the existing CAR_SHOW postType already handled by the Feed UI.
    try {
      const showDate = new Date(date);
      const formattedDate = showDate.toLocaleDateString("en-US", {
        month: "long", day: "numeric", year: "numeric",
      });
      const postContent = `🎪 ${name}\n📍 ${location}\n📅 ${formattedDate}${description ? `\n\n${description}` : ""}`;

      await prisma.post.create({
        data: {
          userId: req.user.id,
          content: postContent,
          imageUrl: imageUrl || null,
          postType: "CAR_SHOW",
        },
      });
    } catch (postErr) {
      // Never let a Feed-post failure block the actual car show creation
      console.error("CAR SHOW -> FEED POST ERROR:", postErr);
    }

    // Award +10 rep for posting a car show
    await prisma.user.update({
      where: { id: req.user.id },
      data: { repPoints: { increment: 10 } },
    });
    logPoints(req.user.id, 10, "car_show", { refId: show.id });

    res.status(201).json(show);
  } catch (err) {
    console.error("CREATE CAR SHOW ERROR:", err);
    res.status(500).json({ error: "Failed to create car show" });
  }
});

// PUT update a car show (owner only)
router.put("/:id", authMiddleware, async (req, res) => {
  try {
    const carShowId = parseInt(req.params.id);
    const { name, description, location, date, imageUrl } = req.body;

    const existing = await prisma.carShow.findUnique({ where: { id: carShowId } });
    if (!existing) return res.status(404).json({ error: "Car show not found" });
    if (existing.userId !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: "Not authorized" });
    }

    if (!name || !location || !date) {
      return res.status(400).json({ error: "Name, location, and date are required" });
    }

    const updated = await prisma.carShow.update({
      where: { id: carShowId },
      data: {
        name,
        description,
        location,
        date: new Date(date),
        imageUrl: imageUrl !== undefined ? imageUrl : existing.imageUrl,
      },
      include: {
        user: {
          select: { id: true, name: true, profilePhoto: true, role: true, isVerified: true, isCertified: true },
        },
        attendees: {
  select: {
    userId: true,
    user: {
      select: { id: true, name: true, profilePhoto: true, role: true },
    },
  },
},
      },
    });

    res.json(updated);
  } catch (err) {
    console.error("UPDATE CAR SHOW ERROR:", err);
    res.status(500).json({ error: "Failed to update car show" });
  }
});

// POST toggle attendance (I'm Going / Not Going)
router.post("/:id/attend", authMiddleware, async (req, res) => {
  try {
    const carShowId = parseInt(req.params.id);
    const userId = req.user.id;

    const existing = await prisma.carShowAttendee.findUnique({
      where: { carShowId_userId: { carShowId, userId } },
    });

    if (existing) {
      await prisma.carShowAttendee.delete({
        where: { carShowId_userId: { carShowId, userId } },
      });
      return res.json({ attending: false });
    } else {
      await prisma.carShowAttendee.create({
        data: { carShowId, userId },
      });

      // Notify the show organizer
      try {
        const show = await prisma.carShow.findUnique({
          where: { id: carShowId },
          select: { userId: true, name: true },
        });
        const attendee = await prisma.user.findUnique({
          where: { id: userId },
          select: { name: true },
        });
        if (show && show.userId !== userId) {
          const { createAndSendNotification } = await import("../controllers/notification.controller.js");
          await createAndSendNotification({
            recipientId: show.userId,
            actorId: userId,
            type: "car_show",
            message: `🚗 ${attendee?.name || "Someone"} is going to your car show: "${show.name}"!`,
          });
        }
      } catch (notifErr) {
        console.error("CAR SHOW NOTIFY ERROR:", notifErr);
      }

      return res.json({ attending: true });
    }
  } catch (err) {
    console.error("ATTEND CAR SHOW ERROR:", err);
    res.status(500).json({ error: "Failed to update attendance" });
  }
});

// DELETE car show (owner only)
router.delete("/:id", authMiddleware, async (req, res) => {
  try {
    const show = await prisma.carShow.findUnique({
      where: { id: parseInt(req.params.id) },
    });
    if (!show) return res.status(404).json({ error: "Car show not found" });
    if (show.userId !== req.user.id && !req.user.isAdmin) {
      return res.status(403).json({ error: "Not authorized" });
    }
    await prisma.carShowAttendee.deleteMany({ where: { carShowId: show.id } });
    await prisma.carShow.delete({ where: { id: show.id } });
    res.json({ success: true });
  } catch (err) {
    console.error("DELETE CAR SHOW ERROR:", err);
    res.status(500).json({ error: "Failed to delete car show" });
  }
});

export default router;