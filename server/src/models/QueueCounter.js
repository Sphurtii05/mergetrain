import mongoose from "mongoose";

const queueCounterSchema = new mongoose.Schema({
  _id: { type: String, default: "change-queue" },
  value: { type: Number, default: 0, min: 0 },
});

export default mongoose.models.QueueCounter ||
  mongoose.model("QueueCounter", queueCounterSchema, "queuecounters");
