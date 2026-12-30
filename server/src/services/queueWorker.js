import { randomUUID } from "node:crypto";
import { decideQueue } from "../domain/queue.js";
import { runCheckThread } from "./runCheckThread.js";

function parse(value) {
  return JSON.parse(value);
}

function idOf(document) {
  return String(document._id ?? document.id);
}

function sorted(query, order) {
  return query?.sort ? query.sort(order) : query;
}

async function queryValue(query) {
  return query?.lean ? query.lean() : query;
}

function snapshotKey(mainVersion, change, ahead) {
  return JSON.stringify([
    idOf(mainVersion),
    idOf(change),
    change.revision,
    ahead.map(({ _id, revision }) => [String(_id), revision]),
  ]);
}

async function updateChange(Change, id, update) {
  return Change.findOneAndUpdate(
    { _id: id },
    { $set: update },
    { returnDocument: "after", runValidators: true },
  );
}

export class QueueWorker {
  constructor({
    Change,
    MainVersion,
    CheckJob,
    intervalMs = 1000,
    leaseMs = 30_000,
    evaluate = runCheckThread,
    onError = (error) => console.error("Queue worker failed:", error),
  }) {
    this.Change = Change;
    this.MainVersion = MainVersion;
    this.CheckJob = CheckJob;
    this.intervalMs = intervalMs;
    this.leaseMs = leaseMs;
    this.evaluate = evaluate;
    this.onError = onError;
    this.timer = null;
    this.running = false;
  }

  async currentMain() {
    return await queryValue(sorted(this.MainVersion.findOne({}), { versionNumber: -1 }));
  }

  async recoverCommittedMerges() {
    const committed = await queryValue(this.MainVersion.find({
      mergedChangeId: { $ne: null },
      mergedRevision: { $ne: null },
    }));
    for (const main of committed) {
      await this.Change.findOneAndUpdate(
        { _id: main.mergedChangeId, revision: main.mergedRevision, status: { $ne: "merged" } },
        { $set: { status: "merged", queuePosition: null, rejectionReason: null } },
        { returnDocument: "after" },
      );
    }
  }

  async queuedChanges() {
    return await queryValue(sorted(
      this.Change.find({ status: "queued" }),
      { queuePosition: 1 },
    ));
  }

  async ensureJobs(main, queue) {
    for (let index = 0; index < queue.length; index += 1) {
      const change = queue[index];
      const ahead = queue.slice(0, index);
      const key = snapshotKey(main, change, ahead);
      try {
        await this.CheckJob.findOneAndUpdate(
          { snapshotKey: key },
          {
            $setOnInsert: {
              snapshotKey: key,
              changeId: change._id,
              revision: change.revision,
              mainVersion: main._id,
              aheadIds: ahead.map(({ _id }) => _id),
              status: "pending",
              attempt: 0,
            },
          },
          { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
        );
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
    }
  }

  async claimJob(now = new Date()) {
    const token = randomUUID();
    const job = await this.CheckJob.findOneAndUpdate(
      {
        snapshotKey: { $in: this.currentSnapshotKeys },
        $or: [
          { status: "pending" },
          { status: "running", leaseExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: "running",
          leaseToken: token,
          leaseExpiresAt: new Date(now.getTime() + this.leaseMs),
        },
        $inc: { attempt: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
    return job ? { job, token } : null;
  }

  async changesForJob(job, queue) {
    const byId = new Map(queue.map((change) => [idOf(change), change]));
    const changes = [...job.aheadIds.map((id) => byId.get(String(id))), byId.get(String(job.changeId))];
    if (changes.some((change) => !change)) return null;
    return changes;
  }

  async runClaim(claim, main, queue) {
    const { job, token } = claim;
    const changes = await this.changesForJob(job, queue);
    if (!changes) {
      await this.CheckJob.findOneAndUpdate(
        { _id: job._id, status: "running", leaseToken: token },
        { $set: { status: "failed", leaseToken: null, leaseExpiresAt: null, result: null } },
        { returnDocument: "after" },
      );
      return;
    }
    const result = await this.evaluate({
      mainFiles: parse(main.files),
      changes: changes.map((change) => ({
        files: parse(change.files),
        edits: parse(change.edits),
      })),
    });
    await this.CheckJob.findOneAndUpdate(
      { _id: job._id, status: "running", leaseToken: token },
      {
        $set: {
          status: "completed",
          result: JSON.stringify(result),
          leaseExpiresAt: null,
          leaseToken: null,
        },
      },
      { returnDocument: "after" },
    );
  }

  async currentResults(main, queue) {
    const results = [];
    for (let index = 0; index < queue.length; index += 1) {
      const change = queue[index];
      const ahead = queue.slice(0, index);
      const key = snapshotKey(main, change, ahead);
      const job = await this.CheckJob.findOne({ snapshotKey: key, status: "completed" });
      if (!job?.result) continue;
      const result = parse(job.result);
      results.push({
        id: idOf(change),
        revision: change.revision,
        mainVersion: String(main.versionNumber),
        aheadIds: ahead.map(idOf),
        passed: result.passed,
        ...(result.reason ? { reason: result.reason } : {}),
        ...(result.files ? { files: result.files } : {}),
      });
    }
    return results;
  }

  async applyDecisions(main, queue, results) {
    const decisions = decideQueue({
      mainVersion: String(main.versionNumber),
      queue: queue.map((change) => ({ id: idOf(change), revision: change.revision })),
      results,
    });
    for (const decision of decisions) {
      const change = queue.find(({ _id }) => String(_id) === decision.id);
      if (!change) continue;
      if (decision.action === "eject") {
        await updateChange(this.Change, change._id, {
          status: "rejected",
          queuePosition: null,
          rejectionReason: decision.reason || "Configuration check failed",
        });
      } else if (decision.action === "merge") {
        const result = results.find(({ id }) => id === decision.id);
        if (!result?.files) break;
        const merged = await this.createNextMain(main, change, result.files);
        if (!merged) break;
        await this.recoverCommittedMerges();
        return true;
      } else if (decision.action === "wait") {
        break;
      }
    }
    return false;
  }

  async createNextMain(main, change, files) {
    const mergedChangeId = change._id;
    const mergedRevision = change.revision;
    try {
      await this.MainVersion.create({
        versionNumber: main.versionNumber + 1,
        files: JSON.stringify(files),
        mergedChangeId,
        mergedRevision,
      });
      return true;
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const existing = await this.MainVersion.findOne({ mergedChangeId, mergedRevision });
      return Boolean(existing);
    }
  }

  async runOnce() {
    if (this.running) return;
    this.running = true;
    try {
      await this.recoverCommittedMerges();
      const main = await this.currentMain();
      if (!main) return;
      const queue = await this.queuedChanges();
      if (queue.length === 0) return;
      await this.ensureJobs(main, queue);
      this.currentSnapshotKeys = queue.map((change, index) =>
        snapshotKey(main, change, queue.slice(0, index)));
      while (true) {
        const claim = await this.claimJob();
        if (!claim) break;
        await this.runClaim(claim, main, queue);
      }
      const results = await this.currentResults(main, queue);
      await this.applyDecisions(main, queue, results);
    } finally {
      this.currentSnapshotKeys = [];
      this.running = false;
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.runOnce().catch(this.onError);
    }, this.intervalMs);
    this.runOnce().catch(this.onError);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

export function createQueueWorker(options) {
  return new QueueWorker(options);
}
