# Jimp × ThreadlyJS experiment

An opt-in Node.js ESM adapter that executes the existing Jimp image pipeline
inside a bounded ThreadlyJS worker pool. Jimp algorithms are not rewritten.
The existing synchronous Jimp API and native `@jimp/worker` remain unchanged.

This is an experimental integration in a fork, not a released Jimp package.
It deliberately uses published Jimp 2.3.0 and ThreadlyJS 0.1.0, with pinned
dependencies and an independent npm lockfile, so the benchmark does not need
a full monorepo build. The fork base is Jimp commit
`6c242d381fc45ee20e8730d0ca5b76af011240d8`.

## Run

From the repository root:

```sh
cd integrations/threadly
npm ci
npm test
npm run bench
```

Node.js 24 recommended. The benchmark writes raw per-run results to
`results.json`. Environment variables `ROUNDS`, `BATCHES` and `WORKERS`
control warm repetitions, batch sizes and ThreadlyJS pool-size sweep.
100-image batches have one repetition by design.

## Use

```js
import { readFile, writeFile } from 'node:fs/promises';
import { createThreadlyJimp } from './integrations/threadly/index.mjs';

const workers = createThreadlyJimp({ concurrency: 4, maxQueue: 16 });
try {
  const input = Uint8Array.from(await readFile('photo.jpg'));
  const output = await workers.run({
    input,
    edits: [['resize', { w: 256 }], ['blur', 3], ['greyscale']],
    output: { mime: 'image/jpeg', options: { quality: 85 } },
  }, { transfer: true, timeoutMs: 5000 });
  await writeFile('thumbnail.jpg', output);
} finally {
  await workers.close();
}
```

The input is encoded image bytes (Uint8Array or Buffer). Without `output`,
the result is raw RGBA bytes with width and height, not a Jimp class instance.
Edits are passed to Jimp's existing `apply` API. Read and encoder options
are forwarded unchanged. The adapter exposes `stats()`, `close()`,
per-task AbortSignal, deadlines, and a bounded queue. By default input is
copied. With `transfer: true`, the caller must supply an exclusively owned,
full Uint8Array; admission detaches its buffer. Node Buffer and partial views
are rejected for transfer to avoid accidentally detaching unrelated bytes.
Results are transferred back from the worker. Errors reject the task promise.

## Benchmark protocol

The same upstream 360 × 270 photo (Jimp's dice.jpg documentation fixture)
is decoded, resized to width 256, blurred, converted to greyscale, and JPEG
encoded at quality 85. Four implementations:
- direct Jimp in the main thread;
- official Jimp worker pool (native worker_threads);
- Piscina worker pool with the same Jimp pipeline;
- ThreadlyJS worker pool.

Input buffers are prepared before timing. Each worker backend receives a
transferable buffer and returns transferable encoded data. Each tested output
is SHA-256 checked against the direct Jimp output, outside the warm timing.
One cold first operation includes construction and startup. Worker pools
then receive a warm-up batch. Warm batches are timed with three repetitions
for 1 and 10 images and one for 100. ThreadlyJS concurrency is swept at
1, 2, 4 and 8 for batch 10.

The event loop heartbeat runs every 5 ms, and RSS is sampled at that cadence.
RSS is process-wide (including workers) and a sampled lower bound on the
true peak; comparisons may be affected by allocation history because the
variants share a process. Main-thread work can suppress intermediate samples.
The benchmark does not claim statistical significance or browser performance.

## Observed results

See [RESULTS.md](RESULTS.md), raw [initial run](results.json) and
[reverse-order control](results-reverse.json). To repeat the control and
regenerate the report:

```sh
ORDER=reverse BATCHES=10 WORKERS=4 ROUNDS=3 RESULTS=results-reverse.json npm run bench
node summarize.mjs
```

All completed image results were byte-identical to direct Jimp. ThreadlyJS
did not win on wall time in this environment; the eight-worker attempt
encountered a startup timeout. Do not treat this shared-VM experiment as
a definitive performance ranking.

## Follow-up optimization and profiling

See [FOLLOWUP-RESULTS.md](FOLLOWUP-RESULTS.md) for controlled alternating
measurements before/after a ThreadlyJS optimization. The source change is
provided as [a patch against ThreadlyJS](threadly-optimization.patch).
`profile.mjs` measures wall time and worker CPU/wall time separately and
rotates the order of the warmed backends. All completed JPEG results are
hash-checked. See the follow-up report for the commands and raw results.
