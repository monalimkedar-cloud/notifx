require("dotenv").config();
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET;

const verifyToken = (req, res, next) => {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer "))
    return res.status(401).json({ success: false, message: "Authentication required." });

  const token = header.split(" ")[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = { id: decoded.id, email: decoded.email };
    next();
  } catch (err) {
    const message =
      err.name === "TokenExpiredError"
        ? "Session expired. Please log in again."
        : "Invalid token. Please log in again.";
    return res.status(401).json({ success: false, message });
  }
};

const verifySocketToken = (socket, next) => {
  const token = socket.handshake.query.token;

  if (!token)
    return next(new Error("Authentication required."));

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.user = { id: decoded.id, email: decoded.email };
    next();
  } catch {
    next(new Error("Invalid or expired token."));
  }
};

module.exports = { verifyToken, verifySocketToken };