function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertInput(input) {
  if (!isRecord(input)) {
    throw new TypeError("decideQueue expects an object with mainVersion, queue, and results");
  }
  const { mainVersion, queue, results } = input;
  if ((typeof mainVersion !== "string" && typeof mainVersion !== "number") || mainVersion === "") {
    throw new TypeError("mainVersion must be a non-empty string or a number");
  }
  if (!Array.isArray(queue)) {
    throw new TypeError("queue must be an array");
  }
  if (!Array.isArray(results)) {
    throw new TypeError("results must be an array");
  }

  const ids = new Set();
  for (const [index, change] of queue.entries()) {
    if (!isRecord(change) || typeof change.id !== "string" || change.id.length === 0 ||
        !Number.isInteger(change.revision) || change.revision < 0) {
      throw new TypeError(`queue[${index}] must have a non-empty string id and non-negative integer revision`);
    }
    if (ids.has(change.id)) {
      throw new TypeError(`queue contains duplicate id "${change.id}"`);
    }
    ids.add(change.id);
  }

  for (const [index, result] of results.entries()) {
    if (!isRecord(result) || typeof result.id !== "string" || result.id.length === 0 ||
        !Number.isInteger(result.revision) || result.revision < 0 ||
        (typeof result.mainVersion !== "string" && typeof result.mainVersion !== "number") ||
        result.mainVersion === "" || !Array.isArray(result.aheadIds) ||
        result.aheadIds.some((id) => typeof id !== "string" || id.length === 0) ||
        typeof result.passed !== "boolean" ||
        (result.reason !== undefined && typeof result.reason !== "string")) {
      throw new TypeError(`results[${index}] has an invalid shape`);
    }
  }
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function decision(id, action, reason) {
  return reason === undefined ? { id, action } : { id, action, reason };
}

export function decideQueue(input) {
  assertInput(input);

  const { mainVersion, queue, results } = input;
  const latestResultById = new Map();
  for (const result of results) {
    latestResultById.set(result.id, result);
  }

  const decisions = [];
  const mergedIds = [];

  for (let index = 0; index < queue.length; index += 1) {
    const change = queue[index];
    const result = latestResultById.get(change.id);
    const expectedAheadIds = queue.slice(0, index).map(({ id }) => id);
    const isCurrent = result !== undefined &&
      result.revision === change.revision &&
      result.mainVersion === mainVersion &&
      sameIds(result.aheadIds, expectedAheadIds);

    if (!isCurrent) {
      decisions.push(decision(change.id, "wait"));
      for (const behind of queue.slice(index + 1)) {
        decisions.push(decision(behind.id, "wait"));
      }
      return decisions;
    }

    if (result.passed) {
      decisions.push(decision(change.id, "merge"));
      mergedIds.push(change.id);
      continue;
    }

    if (sameIds(expectedAheadIds, mergedIds)) {
      decisions.push(decision(change.id, "eject", result.reason));
      for (const behind of queue.slice(index + 1)) {
        decisions.push(decision(behind.id, "retest"));
      }
      return decisions;
    }

    decisions.push(decision(change.id, "wait"));
    for (const behind of queue.slice(index + 1)) {
      decisions.push(decision(behind.id, "wait"));
    }
    return decisions;
  }

  return decisions;
}
