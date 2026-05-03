require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const morgan = require("morgan");
const logger = require("./logger");
const { connectDB } = require("./db");
const { setIO, registerUser, removeUser } = require("./socketManager");
const { verifySocketToken } = require("./middleware/auth");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// HTTP request logging via Morgan
app.use(morgan("dev", {
  stream: { write: (message) => logger.info(message.trim()) }
}));

// ── Public routes ─────────────────────────────────────────────────────────────
const authRoutes = require("./auth");
app.use("/api/auth", authRoutes);

// ── Protected routes ──────────────────────────────────────────────────────────
const notificationRoutes = require("./api");
app.use("/api/notifications", notificationRoutes);

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  logger.error(`${err.message} — ${req.method} ${req.originalUrl}`);
  res.status(500).json({ success: false, message: "Internal server error." });
});

connectDB();
setIO(io);

// ── Socket.IO ─────────────────────────────────────────────────────────────────
io.use(verifySocketToken);

io.on("connection", (socket) => {
  const userId = socket.user.id;
  registerUser(userId, socket.id);
  logger.info(`User connected: ${socket.user.email} (socket: ${socket.id})`);

  const { deliverQueuedNotifications } = require("./notificationService");
  deliverQueuedNotifications(userId);

  socket.on("disconnect", () => {
    removeUser(userId);
    logger.info(`User disconnected: ${socket.user.email}`);
  });
});

const PORT = process.env.PORT || 3000;

if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => logger.info(`Server running on port ${PORT}`));
}

module.exports = app;