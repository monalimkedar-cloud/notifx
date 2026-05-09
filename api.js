require("dotenv").config();
const express = require("express");
const router = express.Router();
const rateLimit = require("express-rate-limit");
const { body, param, validationResult } = require("express-validator");
const { Notification, User } = require("./db");
const { sendNotification } = require("./notificationService");
const { verifyToken } = require("./middleware/auth");
const { GoogleGenerativeAI } = require("@google/generative-ai");

router.use(verifyToken);

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const validate = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ success: false, message: errors.array()[0].msg });
    return false;
  }
  return true;
};

const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user.id,
  message: { success: false, message: "Too many notifications sent. Try again in a minute." },
  standardHeaders: true,
  legacyHeaders: false,
});

// GET — fetch notifications with pagination + optional type filter
router.get("/", async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;
    const filter = { userId: req.user.id };
    if (req.query.type && ["message","alert","system","promotion"].includes(req.query.type)) {
      filter.type = req.query.type;
    }
    const [notifications, total] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Notification.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: notifications,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: page * limit < total },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET — unread count
router.get("/unread/count", async (req, res) => {
  try {
    const count = await Notification.countDocuments({ userId: req.user.id, isRead: false });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// GET — AI summary of unread notifications
router.get("/ai/summary", async (req, res) => {
  try {
    const notifications = await Notification.find({
      userId: req.user.id,
      isRead: false,
    }).sort({ createdAt: -1 }).limit(50);

    if (notifications.length === 0) {
      return res.json({ success: true, summary: "You have no unread notifications! You are all caught up. 🎉" });
    }

    const notifText = notifications.map((n, i) =>
      `${i + 1}. [${n.type.toUpperCase()}] ${n.title}: ${n.message}`
    ).join("\n");

    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const prompt = `You are a helpful assistant. Summarize these ${notifications.length} unread notifications in 2-3 short sentences. Be concise and friendly. Focus on what's most important.\n\nNotifications:\n${notifText}`;
    const result = await model.generateContent(prompt);
    const summary = result.response.text();

    res.json({ success: true, summary, count: notifications.length });
  } catch (error) {
    res.status(500).json({ success: false, message: "AI summary failed: " + error.message });
  }
});

// GET — find user by email
router.get("/user/find", async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) return res.status(400).json({ success: false, message: "Email is required." });
    const user = await User.findOne({ email: email.toLowerCase() }).select("_id email");
    if (!user) return res.status(404).json({ success: false, message: "No user found with that email." });
    res.json({ success: true, user: { id: user._id, email: user.email } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// PATCH — mark single as read
router.patch("/:id/read",
  [param("id").isMongoId().withMessage("Invalid notification ID.")],
  async (req, res) => {
    try {
      if (!validate(req, res)) return;
      const notification = await Notification.findOneAndUpdate(
        { _id: req.params.id, userId: req.user.id },
        { isRead: true },
        { new: true }
      );
      if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
      res.json({ success: true, data: notification });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// PATCH — mark all as read
router.patch("/read/all", async (req, res) => {
  try {
    const filter = { userId: req.user.id, isRead: false };
    if (req.query.type && ["message","alert","system","promotion"].includes(req.query.type)) {
      filter.type = req.query.type;
    }
    await Notification.updateMany(filter, { isRead: true });
    res.json({ success: true, message: "All notifications marked as read." });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// DELETE — delete single
router.delete("/:id",
  [param("id").isMongoId().withMessage("Invalid notification ID.")],
  async (req, res) => {
    try {
      if (!validate(req, res)) return;
      const notification = await Notification.findOneAndDelete({
        _id: req.params.id,
        userId: req.user.id,
      });
      if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
      res.json({ success: true, message: "Notification deleted." });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// DELETE — clear all
router.delete("/", async (req, res) => {
  try {
    const filter = { userId: req.user.id };
    if (req.query.type && ["message","alert","system","promotion"].includes(req.query.type)) {
      filter.type = req.query.type;
    }
    const result = await Notification.deleteMany(filter);
    res.json({ success: true, message: `${result.deletedCount} notification(s) deleted.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST — send notification (by userId or email)
router.post("/send", sendLimiter,
  [
    body("title").notEmpty().withMessage("Title is required.").trim(),
    body("message").notEmpty().withMessage("Message is required.").trim(),
    body("type").optional().isIn(["message","alert","system","promotion"]).withMessage("Invalid notification type."),
  ],
  async (req, res) => {
    try {
      if (!validate(req, res)) return;
      let { userId, email, title, message, type } = req.body;

      if (!userId && email) {
        const user = await User.findOne({ email: email.toLowerCase() });
        if (!user) return res.status(404).json({ success: false, message: "No user found with that email." });
        userId = user._id.toString();
      }

      if (!userId) return res.status(400).json({ success: false, message: "Either userId or email is required." });

      const notification = await sendNotification(userId, title, message, type);
      res.json({ success: true, data: notification });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

module.exports = router;