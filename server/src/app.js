import express from "express";
import User from "./models/User.js";
import Change from "./models/Change.js";
import MainVersion from "./models/MainVersion.js";
import QueueCounter from "./models/QueueCounter.js";
import CheckJob from "./models/CheckJob.js";
import { errorHandler } from "./errors.js";
import { createAuthRouter } from "./routes/auth.js";
import { createChangeRouter } from "./routes/changes.js";
import { createMainRouter } from "./routes/main.js";

export function createApp({
  models = { User, Change, MainVersion, QueueCounter, CheckJob },
  jwtSecret = process.env.JWT_SECRET,
} = {}) {
  if (!jwtSecret) throw new Error("JWT_SECRET is required");
  if (!models?.User) throw new Error("User model is required");

  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/auth", createAuthRouter({ User: models.User, jwtSecret }));
  app.use("/api/changes", createChangeRouter({
    Change: models.Change,
    MainVersion: models.MainVersion,
    QueueCounter: models.QueueCounter,
    jwtSecret,
  }));
  app.use("/api/main", createMainRouter({ MainVersion: models.MainVersion, jwtSecret }));
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
