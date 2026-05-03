const request = require("supertest");
const mongoose = require("mongoose");
require("dotenv").config();

const app = require("../server");

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI);
});

afterAll(async () => {
  // Clean up test users
  await mongoose.connection.collection("users").deleteMany({ email: /test@notifx/ });
  await mongoose.connection.close();
});

describe("Auth — Register", () => {
  it("should register a new user successfully", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "test@notifx.com",
      password: "password123",
    });
    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
  });

  it("should reject duplicate email", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "test@notifx.com",
      password: "password123",
    });
    expect(res.statusCode).toBe(409);
    expect(res.body.success).toBe(false);
  });

  it("should reject invalid email", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "notanemail",
      password: "password123",
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("should reject short password", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "test2@notifx.com",
      password: "123",
    });
    expect(res.statusCode).toBe(400);
    expect(res.body.success).toBe(false);
  });
});

describe("Auth — Login", () => {
  it("should login successfully", async () => {
    const res = await request(app).post("/api/auth/login").send({
      email: "test@notifx.com",
      password: "password123",
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeDefined();
  });

  it("should reject wrong password", async () => {
    const res = await request(app).post("/api/auth/login").send({
      email: "test@notifx.com",
      password: "wrongpassword",
    });
    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it("should reject non-existent email", async () => {
    const res = await request(app).post("/api/auth/login").send({
      email: "nobody@notifx.com",
      password: "password123",
    });
    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
  });
});