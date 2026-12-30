import dotenv from "dotenv";
import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import MainVersion from "./models/MainVersion.js";
import { seedMainVersion } from "./services/seedMainVersion.js";

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
dotenv.config({ path: resolve(rootDirectory, ".env") });

if (!process.env.MONGODB_URI) {
  console.error("Missing required environment variable: MONGODB_URI");
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const result = await seedMainVersion(MainVersion);
    console.log(result.created ? "Seeded initial main version" : "Main version already exists");
  } catch (error) {
    console.error("Failed to seed main version:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
