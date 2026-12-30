import mongoose from "mongoose";
import { isJsonString } from "./jsonString.js";

const mainVersionSchema = new mongoose.Schema({
  versionNumber: { type: Number, required: true, unique: true, min: 0 },
  files: { type: String, required: true, validate: isJsonString },
  mergedChangeId: { type: mongoose.Schema.Types.ObjectId, ref: "Change", default: null },
  mergedRevision: { type: Number, default: null },
}, { timestamps: true });

export default mongoose.models.MainVersion || mongoose.model("MainVersion", mainVersionSchema);
