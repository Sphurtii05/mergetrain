import dotenv from "dotenv";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createApp } from "./app.js";

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
dotenv.config({ path: resolve(rootDirectory, ".env") });

const missing = ["MONGODB_URI", "JWT_SECRET"].filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`Missing required environment variables: ${missing.join(", ")}`);
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const app = createApp({ jwtSecret: process.env.JWT_SECRET });
    const port = Number(process.env.PORT ?? 3000);
    app.listen(port, () => console.log(`MergeTrain server listening on port ${port}`));
  } catch (error) {
    console.error("Failed to start MergeTrain server:", error.message);
    process.exitCode = 1;
  }
}
