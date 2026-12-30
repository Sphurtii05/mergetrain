import mongoose from "mongoose";
import { isJsonString } from "./jsonString.js";

const checkJobSchema = new mongoose.Schema({
  snapshotKey: { type: String, required: true, unique: true },
  changeId: { type: mongoose.Schema.Types.ObjectId, ref: "Change", required: true, index: true },
  revision: { type: Number, required: true, min: 0 },
  mainVersion: { type: mongoose.Schema.Types.ObjectId, ref: "MainVersion", required: true },
  aheadIds: { type: [mongoose.Schema.Types.ObjectId], ref: "Change", default: [] },
  status: { type: String, enum: ["pending", "running", "completed", "failed"], default: "pending", required: true },
  result: { type: String, validate: { validator: (value) => value == null || isJsonString(value), message: "result must be a JSON string" } },
  leaseExpiresAt: { type: Date, default: null },
  leaseToken: { type: String, default: null },
  attempt: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

export default mongoose.models.CheckJob || mongoose.model("CheckJob", checkJobSchema);
