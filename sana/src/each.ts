/** Shares work between cores. */

import os from "node:os";
import { Worker } from "node:worker_threads";

const CORES = os.availableParallelism();

export interface Work {
	module: string;
	name: string;
	data: unknown;
	/** next is the number of the first job that no thread has taken. */
	next: Int32Array;
	n: number;
}

/** Job is what a module exports to be done in parts: it takes data, and gives what does part i. */
export type Job<D, T> = (data: D) => (i: number) => T | Promise<T>;

/**
 * each does the parts 0 to n-1 of a job on every core and gives the results in
 * order. The job is named by its module and what that calls it, as another
 * thread has to find it. Buffers in the data are shared and the rest is copied.
 */
export async function each<D, T>(module: string, job: Job<D, T>, data: D, n: number): Promise<T[]> {
	const next = new Int32Array(new SharedArrayBuffer(4));
	const out: T[] = [];
	const run = () =>
		new Promise<void>((done, fail) => {
			const work: Work = { module, name: job.name, data, next, n };
			const thread = new Worker(new URL("thread.ts", import.meta.url), { workerData: work, resourceLimits: { maxOldGenerationSizeMb: 8192 } });
			thread.on("message", ([i, result]) => (out[i] = result));
			thread.on("error", fail);
			thread.on("exit", (code) => (code ? fail(new Error(`${job.name}: a thread ended with ${code}`)) : done()));
		});
	await Promise.all(Array.from({ length: Math.min(CORES, n) }, run));
	return out;
}

/** PARTS is into how many a long list is split: many more than cores, as some take longer. */
const PARTS = 16 * CORES;

/** Span is where a part of a list starts and ends. */
export type Span = [number, number];

export function spans(n: number): Span[] {
	const size = Math.max(1, Math.ceil(n / PARTS));
	return Array.from({ length: Math.ceil(n / size) }, (_, i) => [i * size, Math.min(n, (i + 1) * size)]);
}
