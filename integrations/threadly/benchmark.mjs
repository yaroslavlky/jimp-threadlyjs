import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { availableParallelism, cpus, totalmem, platform, release } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createJimpWorker } from '@jimp/worker';
import Piscina from 'piscina';
import { createThreadlyJimp } from './index.mjs';
import { processImage } from './pipeline.mjs';
import { taskFor } from './fixture.mjs';

const width = 360, height = 270;
const fixturePath = '../../packages/docs/public/lut/dice.jpg';
const input = Uint8Array.from(await readFile(new URL(fixturePath, import.meta.url)));
const reference = await processImage(taskFor(input));
const sha = (v) => createHash('sha256').update(v).digest('hex');
const expected = sha(reference);
const rounds = Number(process.env.ROUNDS || 3);
const sizes = (process.env.BATCHES || '1,10,100').split(',').map(Number);
const workerCounts = (process.env.WORKERS || '1,2,4,8').split(',').map(Number);
const maxQueue = Math.max(...sizes, 100);
const factories = {
  main: () => ({ run: processImage, close: async () => {} }),
  jimp: (size) => {
    const p = createJimpWorker(() => new Worker(new URL('./native-worker.mjs', import.meta.url)), { concurrency: size });
    return { run: (task) => p.run(task, { transfer: true }), close: () => p.terminate() };
  },
  threadly: (size) => {
    const p = createThreadlyJimp({ concurrency: size, maxQueue });
    return { run: (task) => p.run(task, { transfer: true }), close: () => p.close() };
  },
  piscina: (size) => {
    const p = new Piscina({ filename: new URL('./piscina-worker.mjs', import.meta.url).href, minThreads: size, maxThreads: size, maxQueue, idleTimeout: 30_000 });
    return { run: (task) => p.run(task, { transferList: [task.input.buffer] }), close: () => p.destroy() };
  },
};
function verify(results) {
  for (const result of results) if (sha(result) !== expected) throw new Error('Output differs from Jimp');
}
async function measure(client, n) {
  const tasks = Array.from({ length: n }, () => taskFor(input.slice()));
  const histogram = monitorEventLoopDelay({ resolution: 5 });
  histogram.enable();
  let peakRss = process.memoryUsage.rss();
  let last = performance.now(), maxLag = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    maxLag = Math.max(maxLag, now - last - 5);
    last = now;
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
  }, 5);
  await sleep(20);
  const started = performance.now();
  const rssStart = process.memoryUsage.rss();
  let results;
  try {
    results = await Promise.all(tasks.map((task) => client.run(task)));
    const ms = performance.now() - started;
    // Allow delayed timer to fire even when main thread was blocked.
    await sleep(10);
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
    verify(results);
    return { ms, imagesPerSecond: n * 1000 / ms, maxLagMs: maxLag,
      eventLoopP99Ms: histogram.percentile(99) / 1e6,
      sampledPeakRssMiB: peakRss / 1048576, rssStartMiB: rssStart / 1048576 };
  } finally { clearInterval(timer); histogram.disable(); }
}
const manifest = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
const threadlyVersion = manifest.dependencies['@threadlyjs/core'];
const data = { environment: { node: process.version, platform: platform(), release: release(), cpu: cpus()[0].model,
  logicalAvailable: availableParallelism(), memoryGiB: totalmem()/1073741824 },
  versions: { jimp: '2.3.0', nativeWorker: '2.3.0', threadly: threadlyVersion, piscina: '5.4.0' },
  fixture: { path: fixturePath, width, height, inputBytes: input.byteLength, outputSha256: expected, edits: taskFor(input).edits },
  rounds, results: [], failures: [] };
const save = () => writeFile(new URL(process.env.RESULTS || `./results-${threadlyVersion}.json`, import.meta.url), JSON.stringify(data, null, 2) + '\n');
const variants = [['main', 1], ['jimp',4], ['piscina',4], ...workerCounts.map(size => ['threadly',size])];
if (process.env.ORDER === 'reverse') variants.reverse();
for (const [name, size] of variants) {
  const coldStart = performance.now();
  const client = factories[name](size);
  try {
    verify([await client.run(taskFor(input.slice()))]);
    data.results.push({ name, size, phase: 'cold', n: 1, ms: performance.now() - coldStart });
    verify(await Promise.all(Array.from({ length: size }, () => client.run(taskFor(input.slice())))));
    // Full workload at 4 workers (and baseline); other counts measure scalability at batch 10.
    const counts = name === 'main' || size === 4 ? sizes : [sizes.includes(10) ? 10 : sizes.at(-1)];
    for (const n of counts) {
      for (let round = 0; round < (n === 100 ? 1 : rounds); round++) {
        const measurement = await measure(client, n);
        data.results.push({ name, size, phase: 'warm', n, round, ...measurement });
      }
      console.log(name, size, n, data.results.filter(x=>x.name===name&&x.size===size&&x.phase==='warm'&&x.n===n).map(x=>x.ms.toFixed(1)).join(', '));
      await save();
    }
  } catch (error) {
    data.failures.push({ name, size, code: error.code, message: error.message });
    console.error(name, size, error);
    await save();
  } finally { await client.close(); }
}
