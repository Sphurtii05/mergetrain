import mongoose from "mongoose";
import { isJsonString } from "./jsonString.js";

const changeSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  revision: { type: Number, required: true, min: 0 },
  status: {
    type: String,
    enum: ["draft", "queued", "checking", "merged", "rejected"],
    default: "draft",
    required: true,
  },
  rejectionReason: { type: String, default: null },
  queuePosition: { type: Number, min: 0, default: null },
  edits: { type: String, required: true, validate: isJsonString },
  files: { type: String, required: true, validate: isJsonString },
}, { timestamps: true });

changeSchema.index(
  { queuePosition: 1 },
  { unique: true, partialFilterExpression: { queuePosition: { $type: "number" } } },
);

export default mongoose.models.Change || mongoose.model("Change", changeSchema);
