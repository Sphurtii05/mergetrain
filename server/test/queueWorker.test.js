import { describe, expect, it } from "vitest";
import { QueueWorker } from "../src/services/queueWorker.js";
import { initialMainFiles } from "../src/services/seedMainVersion.js";
import { runCheckThread } from "../src/services/runCheckThread.js";

const mainId = "111111111111111111111111";
const aId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const bId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const initialFiles = JSON.stringify(initialMainFiles);

function query(value, single = false) {
  let sortOrder = null;
  return {
    sort(order) {
      sortOrder = order;
      return this;
    },
    lean() {
      return this;
    },
    then(resolve, reject) {
      try {
        let output = typeof value === "function" ? value() : value;
        if (Array.isArray(output) && sortOrder) {
          const [[field, direction]] = Object.entries(sortOrder);
          output = [...output].sort((a, b) => ((a[field] ?? Infinity) - (b[field] ?? Infinity)) * direction);
        }
        if (single && Array.isArray(output)) output = output[0] ?? null;
        return Promise.resolve(output).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error).then(resolve, reject);
      }
    },
  };
}

function matches(document, filter) {
  if (!filter) return true;
  for (const [key, condition] of Object.entries(filter)) {
    if (key === "$or") {
      if (!condition.some((part) => matches(document, part))) return false;
      continue;
    }
    const value = document[key];
    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      if ("$in" in condition && !condition.$in.includes(value)) return false;
      if ("$lte" in condition && !(value && new Date(value) <= condition.$lte)) return false;
      if ("$ne" in condition && (value === condition.$ne || (condition.$ne === null && value == null))) return false;
      if ("$in" in condition || "$lte" in condition || "$ne" in condition) continue;
    }
    if (Array.isArray(condition) && key === "snapshotKey") {
      if (!condition.includes(value)) return false;
      continue;
    }
    if (String(value) !== String(condition)) return false;
  }
  return true;
}

function fakeModels() {
  const MainVersion = {
    records: [{ _id: mainId, versionNumber: 1, files: initialFiles }],
    findOne(filter) {
      return query(() => this.records.filter((record) => matches(record, filter)), true);
    },
    find(filter) {
      return query(() => this.records.filter((record) => matches(record, filter)));
    },
    async create(value) {
      if (this.records.some(({ versionNumber }) => versionNumber === value.versionNumber)) {
        const error = new Error("duplicate version");
        error.code = 11000;
        throw error;
      }
      const record = { _id: `${this.records.length + 1}`.padStart(24, "0"), ...value };
      this.records.push(record);
      return record;
    },
  };

  const Change = {
    records: [],
    find(filter) {
      return query(() => this.records.filter((record) => matches(record, filter)));
    },
    async findOneAndUpdate(filter, update) {
      const record = this.records.find((candidate) => matches(candidate, filter));
      if (!record) return null;
      Object.assign(record, update.$set);
      return record;
    },
  };

  const CheckJob = {
    records: [],
    async findOneAndUpdate(filter, update, options = {}) {
      if (options.upsert) {
        let record = this.records.find((candidate) => matches(candidate, filter));
        if (!record) {
          record = {
            _id: `${this.records.length + 1}`.padStart(24, "0"),
            ...update.$setOnInsert,
            createdAt: new Date(),
          };
          this.records.push(record);
        }
        return record;
      }
      const record = this.records.find((candidate) => matches(candidate, filter));
      if (!record) return null;
      Object.assign(record, update.$set);
      if (update.$inc) {
        for (const [key, amount] of Object.entries(update.$inc)) {
          record[key] = (record[key] ?? 0) + amount;
        }
      }
      return record;
    },
    async findOne(filter) {
      return this.records.find((record) => matches(record, filter)) ?? null;
    },
  };

  return { MainVersion, Change, CheckJob };
}

function change(_id, queuePosition, edits, revision = 1) {
  return {
    _id,
    title: _id,
    owner: "cccccccccccccccccccccccc",
    revision,
    status: "queued",
    queuePosition,
    files: initialFiles,
    edits: JSON.stringify(edits),
  };
}

function changesForSequentialReferenceCase(models) {
  models.Change.records.push(
    change(aId, 1, [
      { file: "database.json", path: "/connection", value: { databaseUrl: "mongodb://db.example/shop" } },
      { file: "orders.json", path: "/database/$ref", value: "database.json#/connection/databaseUrl" },
    ]),
    change(bId, 2, [
      { file: "database.json", path: "/reportsDatabase", value: { $ref: "database.json#/connection/dbUrl" } },
    ]),
  );
}

function createWorker(models, overrides = {}) {
  return new QueueWorker({
    ...models,
    evaluate: runCheckThread,
    onError: (error) => {
      throw error;
    },
    ...overrides,
  });
}

describe("queue worker", () => {
  it("merges A, then rejects B when A removed dbUrl", async () => {
    const models = fakeModels();
    changesForSequentialReferenceCase(models);
    const worker = createWorker(models);

    await worker.runOnce();
    expect(models.MainVersion.records).toHaveLength(2);
    expect(models.Change.records.map(({ status }) => status)).toEqual(["merged", "queued"]);

    await worker.runOnce();
    expect(models.Change.records.map(({ status, queuePosition }) => [status, queuePosition]))
      .toEqual([["merged", null], ["rejected", null]]);
    expect(models.Change.records[1].rejectionReason).toMatch(/dbUrl|reference/i);
  });

  it("does not let duplicate workers claim or merge the same check twice", async () => {
    const models = fakeModels();
    models.Change.records.push(change(aId, 1, [
      { file: "orders.json", path: "/port", value: 4002 },
    ]));
    let activeEvaluations = 0;
    let peakEvaluations = 0;
    const evaluate = async (data) => {
      activeEvaluations += 1;
      peakEvaluations = Math.max(peakEvaluations, activeEvaluations);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeEvaluations -= 1;
      return runCheckThread(data);
    };
    const workerOne = createWorker(models, { evaluate });
    const workerTwo = createWorker(models, { evaluate });

    await Promise.all([workerOne.runOnce(), workerTwo.runOnce()]);
    expect(peakEvaluations).toBe(1);
    expect(models.MainVersion.records).toHaveLength(2);
    expect(models.Change.records[0].status).toBe("merged");
  });

  it("reclaims a job after its lease expires", async () => {
    const models = fakeModels();
    models.Change.records.push(change(aId, 1, [
      { file: "orders.json", path: "/port", value: 4002 },
    ]));
    const worker = createWorker(models);
    const main = models.MainVersion.records[0];
    const target = models.Change.records[0];
    const key = JSON.stringify([main._id, target._id, target.revision, []]);
    models.CheckJob.records.push({
      _id: "999999999999999999999999",
      snapshotKey: key,
      changeId: aId,
      revision: 1,
      mainVersion: main._id,
      aheadIds: [],
      status: "running",
      leaseExpiresAt: new Date(Date.now() - 1000),
      leaseToken: "old-worker",
      attempt: 1,
    });
    worker.currentSnapshotKeys = [key];

    const reclaimed = await worker.claimJob();
    expect(reclaimed.job._id).toBe("999999999999999999999999");
    expect(reclaimed.job.leaseToken).not.toBe("old-worker");
    expect(reclaimed.job.attempt).toBe(2);
  });

  it("does not use a result from a stale revision", async () => {
    const models = fakeModels();
    const queued = change(aId, 1, [{ file: "orders.json", path: "/port", value: 4002 }], 2);
    models.Change.records.push(queued);
    models.CheckJob.records.push({
      _id: "999999999999999999999999",
      snapshotKey: JSON.stringify([mainId, aId, 1, []]),
      changeId: aId,
      revision: 1,
      mainVersion: mainId,
      aheadIds: [],
      status: "completed",
      result: JSON.stringify({ passed: true, files: initialMainFiles }),
    });
    const worker = createWorker(models);
    const results = await worker.currentResults(models.MainVersion.records[0], [queued]);
    expect(results).toEqual([]);
  });
});
