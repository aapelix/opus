/** A thread that each starts. It takes parts of a job until none are left. */

import { parentPort, workerData } from "node:worker_threads";
import type { Work } from "./each.ts";

const { module, name, data, next, n }: Work = workerData;
const part = (await import(module))[name](data);
for (let i; (i = Atomics.add(next, 0, 1)) < n; ) parentPort!.postMessage([i, await part(i)]);
