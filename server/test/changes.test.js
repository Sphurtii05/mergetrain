import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { initialMainFiles, seedMainVersion } from "../src/services/seedMainVersion.js";

const secret = "phase-four-test-secret";
const ownerId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const otherId = "bbbbbbbbbbbbbbbbbbbbbbbb";

function sortedQuery(getValue, single = false) {
  let order;
  return {
    sort(sortOrder) {
      order = sortOrder;
      return this;
    },
    then(resolve, reject) {
      try {
        let value = getValue();
        if (Array.isArray(value) && order) {
          const [[field, direction]] = Object.entries(order);
          value = [...value].sort((left, right) =>
            ((left[field] ?? Number.MAX_SAFE_INTEGER) > (right[field] ?? Number.MAX_SAFE_INTEGER) ? 1 : -1) *
            direction);
        }
        if (single && Array.isArray(value)) value = value[0] ?? null;
        return Promise.resolve(value).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error).then(resolve, reject);
      }
    },
  };
}

function fakeModels() {
  const MainVersion = {
    records: [{
      _id: "111111111111111111111111",
      versionNumber: 1,
      files: JSON.stringify(initialMainFiles),
    }],
    findOne() {
      return sortedQuery(() => this.records, true);
    },
    async create(value) {
      const main = { _id: String(this.records.length + 1), ...value };
      this.records.push(main);
      return main;
    },
  };
  const Change = {
    records: [],
    async create(value) {
      const change = {
        _id: `${String(this.records.length + 1).padStart(24, "0")}`,
        createdAt: new Date().toISOString(),
        ...value,
      };
      this.records.push(change);
      return change;
    },
    async findById(id) {
      return this.records.find((change) => change._id === id) ?? null;
    },
    find() {
      return sortedQuery(() => this.records);
    },
    async findOneAndUpdate(filter, update) {
      const change = this.records.find((record) =>
        record._id === filter._id &&
        String(record.owner) === String(filter.owner) &&
        (!filter.revision || record.revision === filter.revision) &&
        (!filter.status || filter.status.$in.includes(record.status)));
      if (!change) return null;
      Object.assign(change, update.$set);
      return change;
    },
  };
  const QueueCounter = {
    value: 0,
    async findOneAndUpdate() {
      this.value += 1;
      return { _id: "change-queue", value: this.value };
    },
  };
  const User = {
    async findOne() {
      return null;
    },
  };
  return { User, Change, MainVersion, QueueCounter };
}

function token(subject = ownerId) {
  return jwt.sign({ role: "developer" }, secret, { subject, expiresIn: "1h" });
}

function auth(requestBuilder, subject = ownerId) {
  return requestBuilder.set("Authorization", `Bearer ${token(subject)}`);
}

const validEdit = [{ file: "orders.json", path: "/port", value: 4100 }];

describe("authenticated change API", () => {
  let models;
  let app;

  beforeEach(() => {
    models = fakeModels();
    app = createApp({ models, jwtSecret: secret });
  });

  it("requires authentication and validates change IDs and input", async () => {
    await request(app).get("/api/changes").expect(401);
    await auth(request(app).get("/api/changes/not-an-id")).expect(400, { error: "Invalid change id" });
    await auth(request(app).post("/api/changes").send({ title: " ", edits: [] }))
      .expect(400, { error: "Title must be a non-empty string of at most 200 characters" });
  });

  it("creates drafts, lists and fetches them with parsed JSON snapshots", async () => {
    const created = await auth(request(app).post("/api/changes")
      .send({ title: "Raise orders port", edits: validEdit })).expect(201);
    expect(created.body).toMatchObject({
      title: "Raise orders port",
      owner: ownerId,
      revision: 0,
      status: "draft",
      edits: validEdit,
      files: initialMainFiles,
    });
    expect((await auth(request(app).get("/api/changes")).expect(200)).body).toHaveLength(1);
    expect((await auth(request(app).get(`/api/changes/${created.body.id}`)).expect(200)).body)
      .toMatchObject({ id: created.body.id, title: "Raise orders port" });
  });

  it("only lets the owner edit drafts or rejected changes and refreshes the main snapshot", async () => {
    const created = await auth(request(app).post("/api/changes")
      .send({ title: "Original", edits: validEdit })).expect(201);
    models.MainVersion.records.push({
      _id: "222222222222222222222222",
      versionNumber: 2,
      files: JSON.stringify({ "next.json": { active: true } }),
    });
    await auth(request(app).put(`/api/changes/${created.body.id}`).send({ title: "Updated" }), otherId)
      .expect(404);
    const updated = await auth(request(app).put(`/api/changes/${created.body.id}`)
      .send({ title: "Updated" })).expect(200);
    expect(updated.body).toMatchObject({
      title: "Updated",
      revision: 1,
      files: { "next.json": { active: true } },
      edits: validEdit,
    });
    models.Change.records[0].status = "queued";
    await auth(request(app).put(`/api/changes/${created.body.id}`).send({ edits: [] }))
      .expect(409);
  });

  it("previews edits and detects a reference invalidated by an earlier change", async () => {
    const changeAEdits = [
      { file: "database.json", path: "/connection", value: { databaseUrl: "mongodb://db.example/shop" } },
      { file: "orders.json", path: "/database/$ref", value: "database.json#/connection/databaseUrl" },
    ];
    const changeBEdits = [
      { file: "database.json", path: "/reportsDatabase", value: { $ref: "database.json#/connection/dbUrl" } },
    ];
    const changeA = await auth(request(app).post("/api/changes")
      .send({ title: "Rename database setting", edits: changeAEdits })).expect(201);
    const changeB = await auth(request(app).post("/api/changes")
      .send({ title: "Add reports database", edits: changeBEdits })).expect(201);

    const previewA = await auth(request(app).post(`/api/changes/${changeA.body.id}/preview`))
      .expect(200);
    const previewB = await auth(request(app).post(`/api/changes/${changeB.body.id}/preview`))
      .expect(200);
    expect(previewA.body.valid).toBe(true);
    expect(previewB.body.valid).toBe(true);

    const previewBAfterA = await auth(request(app).post(`/api/changes/${changeB.body.id}/preview`)
      .send({ baseFiles: previewA.body.afterFiles })).expect(200);
    expect(previewBAfterA.body.valid).toBe(false);
    expect(previewBAfterA.body.errors.map((error) => error.code)).toContain("missing-reference");
  });

  it("submits concurrently with distinct queue positions and rejects repeat submission", async () => {
    const changes = await Promise.all(["First", "Second"].map((title) =>
      auth(request(app).post("/api/changes").send({ title, edits: validEdit }))));
    const responses = await Promise.all(changes.map((response) =>
      auth(request(app).post(`/api/changes/${response.body.id}/submit`))));
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(responses.map((response) => response.body.queuePosition)).toEqual([1, 2]);
    await auth(request(app).post(`/api/changes/${changes[0].body.id}/submit`))
      .expect(409, { error: "Change has already been submitted" });
  });

  it("returns current main version and files", async () => {
    await auth(request(app).get("/api/main")).expect(200, {
      versionNumber: 1,
      files: initialMainFiles,
    });
  });

  it("returns a rejected change's stored reason from list and detail", async () => {
    const created = await auth(request(app).post("/api/changes")
      .send({ title: "Broken reference", edits: validEdit })).expect(201);
    Object.assign(models.Change.records[0], {
      status: "rejected",
      queuePosition: null,
      rejectionReason: 'Reference target "database.json#/connection/dbUrl" does not exist',
    });

    const list = await auth(request(app).get("/api/changes")).expect(200);
    expect(list.body[0]).toMatchObject({
      status: "rejected",
      rejectionReason: 'Reference target "database.json#/connection/dbUrl" does not exist',
    });
    const detail = await auth(request(app).get(`/api/changes/${created.body.id}`)).expect(200);
    expect(detail.body).toMatchObject({
      status: "rejected",
      rejectionReason: 'Reference target "database.json#/connection/dbUrl" does not exist',
    });
  });
});

describe("initial main seed", () => {
  it("creates the exact example files once and leaves an existing main version unchanged", async () => {
    const MainVersion = fakeModels().MainVersion;
    MainVersion.records = [];
    const first = await seedMainVersion(MainVersion);
    const second = await seedMainVersion(MainVersion);
    expect(first.created).toBe(true);
    expect(second).toEqual({ created: false });
    expect(MainVersion.records).toHaveLength(1);
    expect(JSON.parse(MainVersion.records[0].files)).toEqual({
      "database.json": { connection: { dbUrl: "mongodb://db.example/shop" } },
      "orders.json": {
        port: 4001,
        database: { $ref: "database.json#/connection/dbUrl" },
      },
    });
  });
});
