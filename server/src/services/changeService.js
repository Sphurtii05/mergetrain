import mongoose from "mongoose";
import { applyChange, validate } from "../domain/configuration.js";
import { AppError } from "../errors.js";

const editableStatuses = ["draft", "rejected"];

function parseJson(value, field) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Stored ${field} is not valid JSON`);
  }
}

function validateTitle(title) {
  if (typeof title !== "string" || title.trim().length === 0 || title.trim().length > 200) {
    throw new AppError(400, "Title must be a non-empty string of at most 200 characters");
  }
  return title.trim();
}

function validateEdits(edits) {
  if (!Array.isArray(edits) || edits.some((edit) =>
    edit === null ||
    typeof edit !== "object" ||
    Array.isArray(edit) ||
    typeof edit.file !== "string" ||
    edit.file.length === 0 ||
    typeof edit.path !== "string" ||
    !Object.hasOwn(edit, "value")
  )) {
    throw new AppError(400, "Edits must be an array of { file, path, value } objects");
  }
  try {
    return JSON.stringify(edits);
  } catch {
    throw new AppError(400, "Edits must contain JSON values");
  }
}

function validateFiles(files) {
  if (files === null || typeof files !== "object" || Array.isArray(files)) {
    throw new AppError(400, "Files must be an object mapping file names to JSON values");
  }
  try {
    return JSON.stringify(files);
  } catch {
    throw new AppError(400, "Files must contain JSON values");
  }
}

function validId(id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(400, "Invalid change id");
}

function idOf(change) {
  return String(change._id ?? change.id);
}

function presentChange(change) {
  return {
    id: idOf(change),
    title: change.title,
    owner: String(change.owner?._id ?? change.owner),
    revision: change.revision,
    status: change.status,
    queuePosition: change.queuePosition ?? null,
    rejectionReason: change.rejectionReason ?? null,
    edits: parseJson(change.edits, "edits"),
    files: parseJson(change.files, "files"),
    createdAt: change.createdAt,
    updatedAt: change.updatedAt,
  };
}

function sorted(query, order) {
  return query?.sort ? query.sort(order) : query;
}

export class ChangeService {
  constructor({ Change, MainVersion, QueueCounter }) {
    this.Change = Change;
    this.MainVersion = MainVersion;
    this.QueueCounter = QueueCounter;
  }

  async currentMain() {
    const main = await sorted(this.MainVersion.findOne({}), { versionNumber: -1 });
    if (!main) throw new AppError(404, "Main version not found");
    return main;
  }

  async getById(id) {
    validId(id);
    const change = await this.Change.findById(id);
    if (!change) throw new AppError(404, "Change not found");
    return change;
  }

  async create(owner, input) {
    const title = validateTitle(input?.title);
    const edits = validateEdits(input?.edits);
    const main = await this.currentMain();
    const change = await this.Change.create({
      title,
      owner,
      revision: 0,
      status: "draft",
      queuePosition: null,
      edits,
      files: validateFiles(parseJson(main.files, "main files")),
    });
    return presentChange(change);
  }

  async update(owner, id, input) {
    validId(id);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new AppError(400, "Request body must be an object");
    }
    const keys = Object.keys(input);
    if (keys.length === 0 || keys.some((key) => !["title", "edits"].includes(key))) {
      throw new AppError(400, "Provide title and/or edits only");
    }
    const change = await this.getById(id);
    if (String(change.owner?._id ?? change.owner) !== String(owner)) {
      throw new AppError(404, "Change not found");
    }
    if (!editableStatuses.includes(change.status)) {
      throw new AppError(409, "Only draft or rejected changes can be edited");
    }
    const main = await this.currentMain();
    const update = {
      title: Object.hasOwn(input, "title") ? validateTitle(input.title) : change.title,
      edits: Object.hasOwn(input, "edits") ? validateEdits(input.edits) : change.edits,
      files: validateFiles(parseJson(main.files, "main files")),
      revision: change.revision + 1,
    };
    const updated = await this.Change.findOneAndUpdate(
      { _id: id, owner, revision: change.revision, status: { $in: editableStatuses } },
      { $set: update },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) throw new AppError(409, "Change changed while it was being edited");
    return presentChange(updated);
  }

  async preview(id, baseFiles) {
    const change = await this.getById(id);
    const beforeFiles = baseFiles === undefined
      ? parseJson(change.files, "change files")
      : JSON.parse(validateFiles(baseFiles));
    const edits = parseJson(change.edits, "edits");
    const result = applyChange(beforeFiles, edits);
    const validation = result.success ? validate(result.files) : { valid: false, errors: [] };
    return {
      beforeFiles,
      afterFiles: result.success ? result.files : null,
      valid: result.success && validation.valid,
      errors: [...result.errors, ...validation.errors],
    };
  }

  async submit(owner, id) {
    validId(id);
    const change = await this.getById(id);
    if (String(change.owner?._id ?? change.owner) !== String(owner)) {
      throw new AppError(404, "Change not found");
    }
    if (!editableStatuses.includes(change.status)) {
      throw new AppError(409, "Change has already been submitted");
    }

    const counter = await this.QueueCounter.findOneAndUpdate(
      { _id: "change-queue" },
      { $inc: { value: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    const updated = await this.Change.findOneAndUpdate(
      { _id: id, owner, status: { $in: editableStatuses } },
      { $set: { status: "queued", queuePosition: counter.value } },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) throw new AppError(409, "Change has already been submitted");
    return presentChange(updated);
  }

  async list() {
    const changes = await sorted(
      this.Change.find({}),
      { queuePosition: 1, createdAt: 1 },
    );
    return changes.map(presentChange);
  }

  async get(id) {
    return presentChange(await this.getById(id));
  }
}
