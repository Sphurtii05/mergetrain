import mongoose from "mongoose";
import { isJsonString } from "./jsonString.js";

const mainVersionSchema = new mongoose.Schema({
  versionNumber: { type: Number, required: true, unique: true, min: 0 },
  files: { type: String, required: true, validate: isJsonString },
}, { timestamps: true });

export default mongoose.models.MainVersion || mongoose.model("MainVersion", mainVersionSchema);
