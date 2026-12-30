import mongoose from "mongoose";
import { isJsonString } from "./jsonString.js";

const changeSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  revision: { type: Number, required: true, min: 0 },
  status: {
    type: String,
    enum: ["draft", "queued", "checking", "merged", "rejected"],
    default: "draft",
    required: true,
  },
  queuePosition: { type: Number, min: 0, default: null },
  edits: { type: String, required: true, validate: isJsonString },
  files: { type: String, required: true, validate: isJsonString },
}, { timestamps: true });

export default mongoose.models.Change || mongoose.model("Change", changeSchema);
