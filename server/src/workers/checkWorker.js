import { parentPort, workerData } from "node:worker_threads";
import { applyChange, validate } from "../domain/configuration.js";

function valueAtPath(root, path) {
  if (path === "") return root;
  if (typeof path !== "string" || !path.startsWith("/")) return undefined;
  let value = root;
  for (const rawToken of path.slice(1).split("/")) {
    const token = rawToken.replace(/~1/g, "/").replace(/~0/g, "~");
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, token)) {
      return undefined;
    }
    value = value[token];
  }
  return value;
}

function equalJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function runCheck({ mainFiles, changes }) {
  let files = mainFiles;
  for (const change of changes) {
    const edits = change.edits;
    for (const edit of edits) {
      const expected = valueAtPath(change.files[edit.file], edit.path);
      const actual = valueAtPath(files[edit.file], edit.path);
      if (!equalJson(expected, actual)) {
        return {
          passed: false,
          reason: `Stale edit in ${edit.file} at ${edit.path || "/"}: value changed since the change snapshot`,
        };
      }
    }

    const applied = applyChange(files, edits);
    if (!applied.success) {
      const reason = applied.errors.map((error) => error.message).join("; ");
      return { passed: false, reason: reason || "Could not apply change" };
    }
    files = applied.files;
    const validation = validate(files);
    if (!validation.valid) {
      return {
        passed: false,
        reason: validation.errors.map((error) => error.message).join("; ") || "Configuration is invalid",
      };
    }
  }
  return { passed: true, files };
}

try {
  parentPort.postMessage(runCheck(workerData));
} catch (error) {
  parentPort.postMessage({ passed: false, reason: error.message || "Check failed" });
}
