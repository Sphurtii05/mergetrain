import { describe, expect, it } from "vitest";
import { decideQueue } from "./queue.js";

const change = (id, revision = 1) => ({ id, revision });
const result = (id, aheadIds, passed, extra = {}) => ({
  id,
  revision: 1,
  mainVersion: "main-1",
  aheadIds,
  passed,
  ...extra,
});

describe("decideQueue", () => {
  it("returns no decisions for an empty queue", () => {
    expect(decideQueue({ mainVersion: "main-1", queue: [], results: [] })).toEqual([]);
  });

  it("merges consecutive current passing results in queue order", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b"), change("c")],
      results: [result("a", [], true), result("b", ["a"], true), result("c", ["a", "b"], true)],
    })).toEqual([
      { id: "a", action: "merge" },
      { id: "b", action: "merge" },
      { id: "c", action: "merge" },
    ]);
  });

  it("uses a current result even when a stale result arrives after it", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a")],
      results: [
        result("a", [], true),
        { ...result("a", [], false), revision: 0 },
      ],
    })).toEqual([{ id: "a", action: "merge" }]);
  });

  it("ejects a failing first change and retests every change behind it", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b")],
      results: [result("a", [], false, { reason: "invalid config" }), result("b", ["a"], true)],
    })).toEqual([
      { id: "a", action: "eject", reason: "invalid config" },
      { id: "b", action: "retest" },
    ]);
  });

  it("merges preceding passes, ejects a middle failure, and retests changes behind it", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b"), change("c")],
      results: [result("a", [], true), result("b", ["a"], false), result("c", ["a", "b"], true)],
    })).toEqual([
      { id: "a", action: "merge" },
      { id: "b", action: "eject" },
      { id: "c", action: "retest" },
    ]);
  });

  it("waits at the first missing result even when a later result arrived first", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b")],
      results: [result("b", ["a"], false)],
    })).toEqual([
      { id: "a", action: "wait" },
      { id: "b", action: "wait" },
    ]);
  });

  it("ignores results with stale revisions or main versions", () => {
    const staleRevision = { ...result("a", [], true), revision: 0 };
    const staleMainVersion = { ...result("b", ["a"], true), mainVersion: "main-old" };
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b")],
      results: [staleRevision, staleMainVersion],
    })).toEqual([
      { id: "a", action: "wait" },
      { id: "b", action: "wait" },
    ]);
  });

  it("ignores results whose aheadIds do not match the current queue prefix", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b"), change("c")],
      results: [result("a", [], false), result("b", ["old-a"], true), result("c", ["a", "b"], true)],
    })).toEqual([
      { id: "a", action: "eject" },
      { id: "b", action: "retest" },
      { id: "c", action: "retest" },
    ]);
  });

  it("ignores results tested with an ejected change in aheadIds", () => {
    const decisions = decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b"), change("c")],
      results: [result("a", [], false), result("b", ["a"], true), result("c", ["a", "b"], true)],
    });

    expect(decisions).toEqual([
      { id: "a", action: "eject" },
      { id: "b", action: "retest" },
      { id: "c", action: "retest" },
    ]);
  });

  it("ejects a failing change only after every change ahead has passed", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("a"), change("b")],
      results: [result("a", [], false), result("b", ["a"], false)],
    })).toEqual([
      { id: "a", action: "eject" },
      { id: "b", action: "retest" },
    ]);
  });

  it("waits when a result includes a change that has left the queue", () => {
    expect(decideQueue({
      mainVersion: "main-1",
      queue: [change("b")],
      results: [result("b", ["a"], true)],
    })).toEqual([{ id: "b", action: "wait" }]);
  });

  it("does not mutate the queue or results", () => {
    const queue = [change("a"), change("b")];
    const results = [result("a", [], true), result("b", ["a"], true)];
    const originalQueue = structuredClone(queue);
    const originalResults = structuredClone(results);

    decideQueue({ mainVersion: "main-1", queue, results });

    expect(queue).toEqual(originalQueue);
    expect(results).toEqual(originalResults);
  });

  it.each([
    [null, "decideQueue expects"],
    [{ mainVersion: "", queue: [], results: [] }, "mainVersion"],
    [{ mainVersion: "main-1", queue: {}, results: [] }, "queue"],
    [{ mainVersion: "main-1", queue: [], results: {} }, "results"],
    [{ mainVersion: "main-1", queue: [change("a"), change("a")], results: [] }, "duplicate id"],
    [{ mainVersion: "main-1", queue: [], results: [{ id: "a" }] }, "results[0]"],
  ])("throws a clear error for invalid input %j", (input, message) => {
    expect(() => decideQueue(input)).toThrow(message);
  });
});
