import { AppError } from "../errors.js";

export class MainService {
  constructor({ MainVersion }) {
    this.MainVersion = MainVersion;
  }

  async getCurrent() {
    const query = this.MainVersion.findOne({});
    const current = await (query?.sort ? query.sort({ versionNumber: -1 }) : query);
    if (!current) throw new AppError(404, "Main version not found");
    let files;
    try {
      files = JSON.parse(current.files);
    } catch {
      throw new Error("Stored main files are not valid JSON");
    }
    return { versionNumber: current.versionNumber, files };
  }
}
