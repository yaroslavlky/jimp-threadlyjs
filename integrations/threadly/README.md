# Jimp × ThreadlyJS experiment

An opt-in Node.js ESM adapter that executes the existing Jimp image pipeline
inside a bounded ThreadlyJS worker pool. Jimp algorithms are not rewritten.
The existing synchronous Jimp API and native `@jimp/worker` remain unchanged.

This is an experimental integration in a fork, not a released Jimp package.
It deliberately uses published Jimp 2.3.0 and ThreadlyJS 0.1.1, with pinned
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
`results-0.1.1.json`. Environment variables `ROUNDS`, `BATCHES` and `WORKERS`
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

## Latest measured release: 0.1.1

See [the published-release benchmark report](RELEASE-0.1.1-RESULTS.md) and
[raw results](release-0.1.1-results.json). The comparison runs both published
versions on the same runner, using the same Jimp pipeline. It passed all
integration tests and every output matched direct Jimp.

| Backend | 10 images (ms) | 100 images (ms) |
| --- | ---: | ---: |
| Direct Jimp | 275.2 | 2586.7 |
| Official @jimp/worker | 205.1 | 1362.5 |
| Piscina 5.4.0 | 183.9 | 1208.5 |
| ThreadlyJS 0.1.0 | 162.9 | 1221.1 |
| ThreadlyJS 0.1.1 | 182.4 | 1233.6 |

Five and three measured rounds respectively, four workers per pool. Both
ThreadlyJS releases completed the eight-worker sweep. Results are specific
to the four-CPU hosted runner and do not establish a general speed ranking.

The [historical 0.1.0 results](RESULTS.md) and their raw observations are
preserved separately.

## Follow-up optimization and profiling

See [FOLLOWUP-RESULTS.md](FOLLOWUP-RESULTS.md) for controlled alternating
measurements before/after a ThreadlyJS optimization. The source change is
provided as [a patch against ThreadlyJS](threadly-optimization.patch).
`profile.mjs` measures wall time and worker CPU/wall time separately and
rotates the order of the warmed backends. All completed JPEG results are
hash-checked. See the follow-up report for the commands and raw results.
