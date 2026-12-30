import { describe, expect, it } from "vitest";
import { applyChange, validate } from "./configuration.js";

describe("applyChange", () => {
  it("applies JSON Pointer edits without mutating its inputs", () => {
    const files = { "app.json": { service: { port: 3000 }, enabled: true } };
    const edits = [{ file: "app.json", path: "/service/name", value: "api" }];
    const originalFiles = structuredClone(files);
    const originalEdits = structuredClone(edits);

    const result = applyChange(files, edits);

    expect(result).toEqual({
      success: true,
      files: { "app.json": { service: { port: 3000, name: "api" }, enabled: true } },
      errors: [],
    });
    expect(files).toEqual(originalFiles);
    expect(edits).toEqual(originalEdits);
    expect(result.files["app.json"]).not.toBe(files["app.json"]);
  });

  it("detects repeated and overlapping edits and applies none", () => {
    const files = { "app.json": { service: { port: 3000 } } };
    const result = applyChange(files, [
      { file: "app.json", path: "/service", value: {} },
      { file: "app.json", path: "/service/port", value: 4000 },
    ]);

    expect(result.success).toBe(false);
    expect(result.files).toBeNull();
    expect(result.errors.map(({ code }) => code)).toContain("edit-conflict");
    expect(files["app.json"].service.port).toBe(3000);
  });

  it("allows independent edits and JSON Pointer escaping", () => {
    const result = applyChange(
      { "app.json": { "a/b": 1, other: 2 } },
      [
        { file: "app.json", path: "/a~1b", value: 3 },
        { file: "app.json", path: "/other", value: 4 },
      ],
    );

    expect(result.success).toBe(true);
    expect(result.files["app.json"]).toEqual({ "a/b": 3, other: 4 });
  });

  it("rejects malformed edits and non-JSON values without throwing", () => {
    const cycle = {};
    cycle.self = cycle;

    expect(applyChange({ "app.json": {} }, [{ file: "app.json", path: "/x", value: cycle }]))
      .toMatchObject({ success: false, files: null });
    expect(applyChange({ "app.json": {} }, [{ file: "app.json", path: "x", value: 1 }]))
      .toMatchObject({ success: false, files: null });
    expect(applyChange({ "app.json": {} }, null))
      .toMatchObject({ success: false, files: null });
  });

  it("does not permit prototype-sensitive edit paths", () => {
    const result = applyChange({ "app.json": {} }, [
      { file: "app.json", path: "/__proto__/polluted", value: true },
    ]);

    expect(result.success).toBe(false);
    expect({}.polluted).toBeUndefined();
  });
});

describe("validate", () => {
  it("reports missing file references and missing JSON Pointer targets", () => {
    const result = validate({
      "app.json": {
        service: { $ref: "missing.json" },
        other: { $ref: "common.json#/absent" },
      },
      "common.json": { present: true },
    });

    expect(result.valid).toBe(false);
    expect(result.errors.filter(({ code }) => code === "missing-reference")).toHaveLength(2);
  });

  it("resolves references to files and local JSON Pointer targets", () => {
    const result = validate({
      "app.json": {
        service: { $ref: "common.json#/database" },
        database: { $ref: "#/service" },
      },
      "common.json": { database: { url: "mongo://localhost" } },
    });

    expect(result).toEqual({ valid: true, errors: [] });
  });

  it("reports non-string references without throwing", () => {
    const result = validate({ "app.json": { service: { $ref: { path: "other.json" } } } });

    expect(result.valid).toBe(false);
    expect(result.errors.map(({ code }) => code)).toContain("invalid-reference");
  });

  it("detects duplicate ports across files and invalid port values", () => {
    const result = validate({
      "one.json": { server: { port: 8080 } },
      "two.json": { server: { port: 8080 }, worker: { port: 0 } },
    });

    expect(result.errors.map(({ code }) => code)).toEqual(["duplicate-port", "invalid-port"]);
  });

  it("accepts unique valid ports and does not mutate the configuration", () => {
    const files = {
      "one.json": { server: { port: 8080 } },
      "two.json": { server: { port: 9090 } },
    };
    const original = structuredClone(files);

    expect(validate(files)).toEqual({ valid: true, errors: [] });
    expect(files).toEqual(original);
  });

  it("returns validation errors for invalid JSON values and malformed file containers", () => {
    expect(validate({ "app.json": { value: Number.NaN } }))
      .toMatchObject({ valid: false, errors: [{ code: "invalid-input" }] });
    expect(validate(null))
      .toMatchObject({ valid: false, errors: [{ code: "invalid-input" }] });
  });
});
