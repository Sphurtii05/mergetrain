import express from "express";
import User from "./models/User.js";
import { errorHandler } from "./errors.js";
import { createAuthRouter } from "./routes/auth.js";

export function createApp({ models = { User }, jwtSecret = process.env.JWT_SECRET } = {}) {
  if (!jwtSecret) throw new Error("JWT_SECRET is required");
  if (!models?.User) throw new Error("User model is required");

  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/auth", createAuthRouter({ User: models.User, jwtSecret }));
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
