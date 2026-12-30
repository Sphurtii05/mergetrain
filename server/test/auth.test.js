import express from "express";
import request from "supertest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { requireAuth, requireRole } from "../src/middleware/auth.js";
import { errorHandler } from "../src/errors.js";

const secret = "test-jwt-secret";

function fakeUsers() {
  const records = [];
  return {
    records,
    async findOne({ email }) {
      return records.find((user) => user.email === email) ?? null;
    },
    async create(user) {
      if (records.some((record) => record.email === user.email)) {
        const error = new Error("duplicate key");
        error.code = 11000;
        throw error;
      }
      const created = { ...user, _id: String(records.length + 1) };
      records.push(created);
      return created;
    },
  };
}

describe("auth API", () => {
  let User;
  let app;

  beforeEach(() => {
    User = fakeUsers();
    app = createApp({ models: { User }, jwtSecret: secret });
  });

  it("registers developers and never returns a password hash", async () => {
    const response = await request(app)
      .post("/api/auth/register")
      .send({ email: "Dev@Example.com", password: "eight-characters", role: "admin" })
      .expect(201);

    expect(response.body.user).toEqual({ id: "1", email: "dev@example.com", role: "developer" });
    expect(response.body).not.toHaveProperty("passwordHash");
    expect(User.records[0].passwordHash).not.toBe("eight-characters");
    expect(jwt.verify(response.body.token, secret)).toMatchObject({ sub: "1", role: "developer" });
    expect(jwt.verify(response.body.token, secret).exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("returns 409 for duplicate normalized email", async () => {
    await request(app).post("/api/auth/register")
      .send({ email: "dev@example.com", password: "eight-characters" }).expect(201);
    await request(app).post("/api/auth/register")
      .send({ email: "DEV@example.com", password: "eight-characters" })
      .expect(409, { error: "Email is already registered" });
  });

  it("enforces passwords of 8 to 72 UTF-8 bytes", async () => {
    await request(app).post("/api/auth/register")
      .send({ email: "a@example.com", password: "short" })
      .expect(400, { error: "Password must be 8 to 72 bytes" });
    await request(app).post("/api/auth/register")
      .send({ email: "a@example.com", password: "é".repeat(37) })
      .expect(400, { error: "Password must be 8 to 72 bytes" });
  });

  it("uses the same login error for an unknown email and a wrong password", async () => {
    User.records.push({
      _id: "existing",
      email: "person@example.com",
      role: "developer",
      passwordHash: await bcrypt.hash("valid-password", 4),
    });

    const unknownEmail = await request(app).post("/api/auth/login")
      .send({ email: "missing@example.com", password: "valid-password" }).expect(401);
    const wrongPassword = await request(app).post("/api/auth/login")
      .send({ email: "person@example.com", password: "wrong-password" }).expect(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(unknownEmail.body).toEqual({ error: "Invalid email or password" });
  });

  it("logs in with a token and safe user data", async () => {
    User.records.push({
      _id: "existing",
      email: "person@example.com",
      role: "admin",
      passwordHash: await bcrypt.hash("valid-password", 4),
    });
    const response = await request(app).post("/api/auth/login")
      .send({ email: "PERSON@example.com", password: "valid-password" })
      .expect(200);
    expect(response.body.user).toEqual({ id: "existing", email: "person@example.com", role: "admin" });
    expect(response.body.user).not.toHaveProperty("passwordHash");
  });

  it("returns safe errors for malformed JSON and unknown routes", async () => {
    await request(app).post("/api/auth/login").set("Content-Type", "application/json")
      .send("{").expect(400);
    await request(app).get("/missing").expect(404, { error: "Not found" });
  });
});

describe("authentication middleware", () => {
  function protectedApp(role) {
    const app = express();
    app.get("/protected", requireAuth(secret), requireRole(role), (_req, res) => res.sendStatus(204));
    app.use(errorHandler);
    return app;
  }

  it("rejects absent and invalid tokens", async () => {
    const app = protectedApp("developer");
    await request(app).get("/protected").expect(401);
    await request(app).get("/protected").set("Authorization", "Bearer invalid").expect(401);
  });

  it("enforces roles after verifying a token", async () => {
    const token = jwt.sign({ role: "developer" }, secret, { subject: "u1", expiresIn: "1h" });
    await request(protectedApp("admin")).get("/protected")
      .set("Authorization", `Bearer ${token}`).expect(403);
    await request(protectedApp("developer")).get("/protected")
      .set("Authorization", `Bearer ${token}`).expect(204);
  });
});
