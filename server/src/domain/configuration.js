const MAX_DEPTH = 100;
const PORT_MIN = 1;
const PORT_MAX = 65535;

function issue(code, message, file = null, path = "") {
  return { code, message, file, path };
}

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function cloneJson(value, path = "", active = new WeakSet(), depth = 0) {
  if (depth > MAX_DEPTH) {
    throw new TypeError(`Value exceeds maximum nesting depth at ${path || "/"}`);
  }

  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value;
  }

  if (typeof value !== "object" || active.has(value)) {
    throw new TypeError(`Value is not valid JSON at ${path || "/"}`);
  }

  active.add(value);
  try {
    if (Array.isArray(value)) {
      const keys = Reflect.ownKeys(value);
      if (
        keys.some((key) => typeof key === "symbol") ||
        keys.some((key) => key !== "length" && !/^(0|[1-9]\d*)$/.test(key)) ||
        keys.length !== value.length + 1
      ) {
        throw new TypeError(`Array contains non-JSON properties at ${path || "/"}`);
      }

      const result = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
          throw new TypeError(`Array contains a missing or invalid item at ${path}/${index}`);
        }
        result.push(cloneJson(descriptor.value, `${path}/${index}`, active, depth + 1));
      }
      return result;
    }

    if (!isRecord(value)) {
      throw new TypeError(`Value is not a plain JSON object at ${path || "/"}`);
    }

    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key === "symbol")) {
      throw new TypeError(`Object contains non-JSON properties at ${path || "/"}`);
    }

    const result = {};
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        throw new TypeError(`Object contains an invalid property at ${path}/${key}`);
      }
      Object.defineProperty(result, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: cloneJson(descriptor.value, `${path}/${key}`, active, depth + 1),
      });
    }
    return result;
  } finally {
    active.delete(value);
  }
}

function cloneFiles(files) {
  if (!isRecord(files)) {
    throw new TypeError("files must be an object mapping file names to JSON values");
  }
  return cloneJson(files);
}

function decodePointer(path) {
  if (path === "") return [];
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new TypeError("Edit path must be an empty string or a JSON Pointer");
  }

  return path.slice(1).split("/").map((part) => {
    if (/~(?![01])/.test(part)) {
      throw new TypeError("Edit path contains an invalid JSON Pointer escape");
    }
    const token = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (token === "__proto__" || token === "prototype" || token === "constructor") {
      throw new TypeError("Edit path contains a prohibited property");
    }
    return token;
  });
}

function pointersOverlap(left, right) {
  const shorter = left.length <= right.length ? left : right;
  const longer = shorter === left ? right : left;
  return shorter.every((token, index) => token === longer[index]);
}

function setAtPath(root, tokens, value) {
  if (tokens.length === 0) return value;

  let parent = root;
  for (const token of tokens.slice(0, -1)) {
    if (Array.isArray(parent)) {
      if (!/^(0|[1-9]\d*)$/.test(token) || Number(token) >= parent.length) {
        throw new TypeError(`Edit path does not exist at /${token}`);
      }
      parent = parent[Number(token)];
    } else if (isRecord(parent) && Object.hasOwn(parent, token)) {
      parent = parent[token];
    } else {
      throw new TypeError(`Edit path does not exist at /${token}`);
    }
  }

  const key = tokens[tokens.length - 1];
  if (Array.isArray(parent)) {
    if (key === "-") {
      parent.push(value);
      return root;
    }
    if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > parent.length) {
      throw new TypeError(`Array edit index is invalid: ${key}`);
    }
    if (Number(key) === parent.length) {
      parent.push(value);
    } else {
      parent[Number(key)] = value;
    }
    return root;
  }

  if (!isRecord(parent)) {
    throw new TypeError("Edit path parent must be an object or array");
  }
  Object.defineProperty(parent, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
  return root;
}

function validatePointerTarget(root, tokens) {
  let current = root;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!/^(0|[1-9]\d*)$/.test(token) || Number(token) >= current.length) {
        return false;
      }
      current = current[Number(token)];
    } else if (isRecord(current) && Object.hasOwn(current, token)) {
      current = current[token];
    } else {
      return false;
    }
  }
  return true;
}

function collectIssues(files) {
  const errors = [];
  const ports = new Map();

  function visit(value, file, path, depth) {
    if (depth > MAX_DEPTH) {
      errors.push(issue("invalid-json", "Value exceeds maximum nesting depth", file, path));
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, file, `${path}/${index}`, depth + 1));
      return;
    }
    if (!isRecord(value)) return;

    if (Object.hasOwn(value, "$ref")) {
      const reference = value.$ref;
      if (typeof reference !== "string" || reference.length === 0) {
        errors.push(issue("invalid-reference", "$ref must be a non-empty string", file, `${path}/$ref`));
      } else {
        const hashIndex = reference.indexOf("#");
        const targetFile = hashIndex === -1 ? reference : reference.slice(0, hashIndex) || file;
        const fragment = hashIndex === -1 ? "" : reference.slice(hashIndex + 1);
        const target = files[targetFile];
        let pointer;
        try {
          pointer = fragment === "" ? [] : decodePointer(fragment.startsWith("/") ? fragment : `/${fragment}`);
        } catch {
          pointer = null;
        }
        if (
          !Object.hasOwn(files, targetFile) ||
          pointer === null ||
          !validatePointerTarget(target, pointer)
        ) {
          errors.push(issue("missing-reference", `Reference target "${reference}" does not exist`, file, `${path}/$ref`));
        }
      }
    }

    if (Object.hasOwn(value, "port")) {
      const port = value.port;
      if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX) {
        errors.push(issue("invalid-port", "Port must be an integer from 1 to 65535", file, `${path}/port`));
      } else if (ports.has(port)) {
        errors.push(issue(
          "duplicate-port",
          `Port ${port} is also used at ${ports.get(port).file}${ports.get(port).path}`,
          file,
          `${path}/port`,
        ));
      } else {
        ports.set(port, { file, path: `${path}/port` });
      }
    }

    for (const key of Object.keys(value)) {
      visit(value[key], file, `${path}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, depth + 1);
    }
  }

  for (const [file, value] of Object.entries(files)) {
    visit(value, file, "", 0);
  }

  return errors;
}

export function applyChange(files, edits) {
  let nextFiles;
  try {
    nextFiles = cloneFiles(files);
    if (!Array.isArray(edits)) {
      throw new TypeError("edits must be an array");
    }
    edits = cloneJson(edits);
  } catch (error) {
    return {
      success: false,
      files: null,
      errors: [issue("invalid-input", error.message)],
    };
  }

  const parsedEdits = [];
  const errors = [];
  for (const [index, edit] of edits.entries()) {
    if (!isRecord(edit) || typeof edit.file !== "string" || !Object.hasOwn(nextFiles, edit.file) || !Object.hasOwn(edit, "value")) {
      errors.push(issue("invalid-edit", "Edit must include an existing file and a JSON value", null, `/${index}`));
      continue;
    }
    try {
      parsedEdits.push({
        file: edit.file,
        tokens: decodePointer(edit.path),
        value: cloneJson(edit.value),
        index,
      });
    } catch (error) {
      errors.push(issue("invalid-edit", error.message, edit.file, `/${index}`));
    }
  }

  for (let left = 0; left < parsedEdits.length; left += 1) {
    for (let right = left + 1; right < parsedEdits.length; right += 1) {
      const first = parsedEdits[left];
      const second = parsedEdits[right];
      if (first.file === second.file && pointersOverlap(first.tokens, second.tokens)) {
        errors.push(issue(
          "edit-conflict",
          `Edits ${first.index} and ${second.index} target overlapping paths`,
          first.file,
          `/${first.index}`,
        ));
      }
    }
  }

  if (errors.length > 0) return { success: false, files: null, errors };

  try {
    for (const edit of parsedEdits) {
      nextFiles[edit.file] = setAtPath(nextFiles[edit.file], edit.tokens, edit.value);
    }
  } catch (error) {
    return {
      success: false,
      files: null,
      errors: [issue("invalid-edit", error.message)],
    };
  }

  return { success: true, files: nextFiles, errors: [] };
}

export function validate(files) {
  try {
    const safeFiles = cloneFiles(files);
    const errors = [];
    for (const file of Object.keys(safeFiles)) {
      if (file.length === 0) {
        errors.push(issue("invalid-file", "File names must not be empty", file));
      }
    }
    errors.push(...collectIssues(safeFiles));
    return { valid: errors.length === 0, errors };
  } catch (error) {
    return {
      valid: false,
      errors: [issue("invalid-input", error.message)],
    };
  }
}
