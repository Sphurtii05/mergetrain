import { Worker } from "node:worker_threads";

export function runCheckThread(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/checkWorker.js", import.meta.url), {
      workerData: data,
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code !== 0) reject(new Error(`Check worker exited with code ${code}`));
    });
  });
}
