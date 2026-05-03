const request = require("supertest");
const mongoose = require("mongoose");
require("dotenv").config();

const app = require("../server");

let token = "";
let userId = "";
let notificationId = "";

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI);

  // Register and login a test user
  const res = await request(app).post("/api/auth/register").send({
    email: "apitest@notifx.com",
    password: "password123",
  });

  token  = res.body.token;
  userId = res.body.user?.id;
});

afterAll(async () => {
  // Clean up
  await mongoose.connection.collection("users").deleteMany({ email: /apitest@notifx/ });
  await mongoose.connection.collection("notifications").deleteMany({ userId });
  await mongoose.connection.close();
});

describe("Notifications — Send", () => {
  it("should send a notification successfully", async () => {
    const res = await request(app)
      .post("/api/notifications/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ userId, title: "Test", message: "Hello!", type: "system" });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    notificationId = res.body.data._id;
  });

  it("should reject missing title", async () => {
    const res = await request(app)
      .post("/api/notifications/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ userId, message: "Hello!" });

    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("should reject invalid type", async () => {
    const res = await request(app)
      .post("/api/notifications/send")
      .set("Authorization", `Bearer ${token}`)
      .send({ userId, title: "Test", message: "Hello!", type: "invalid" });

    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("should reject unauthenticated request", async () => {
    const res = await request(app)
      .post("/api/notifications/send")
      .send({ userId, title: "Test", message: "Hello!" });

    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
  });
});

describe("Notifications — Fetch", () => {
  it("should fetch notifications successfully", async () => {
    const res = await request(app)
      .get("/api/notifications")
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.pagination).toBeDefined();
  });

  it("should filter by type", async () => {
    const res = await request(app)
      .get("/api/notifications?type=system")
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.every(n => n.type === "system")).toBe(true);
  });
});

describe("Notifications — Mark Read & Delete", () => {
  it("should mark notification as read", async () => {
    const res = await request(app)
      .patch(`/api/notifications/${notificationId}/read`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.isRead).toBe(true);
  });

  it("should delete a notification", async () => {
    const res = await request(app)
      .delete(`/api/notifications/${notificationId}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it("should reject invalid mongo id", async () => {
    const res = await request(app)
      .delete("/api/notifications/invalidid")
      .set("Authorization", `Bearer ${token}`);

    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
