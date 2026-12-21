import { performance } from 'node:perf_hooks';
import { processImage } from './pipeline.mjs';

export async function profiledImage(task) {
  const started = performance.now();
  const cpu = process.threadCpuUsage();
  const bytes = await processImage(task);
  const elapsed = process.threadCpuUsage(cpu);
  return { bytes, workMs: performance.now() - started, cpuMs: (elapsed.user + elapsed.system) / 1000 };
}
