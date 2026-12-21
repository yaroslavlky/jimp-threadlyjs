# Published ThreadlyJS 0.1.1 — Jimp benchmarks

Measured in [GitHub Actions run 50850113798](https://github.com/yaroslavlky/jimp-threadlyjs/actions/runs/50850113798) on 2026-12-21 (Linux x64, AMD EPYC 9V74 80-Core Processor, 4 logical CPUs available, Node.js v24.24.0). The run installed the exact published packages from npm: Jimp 2.3.0, official @jimp/worker 2.3.0, Piscina 5.4.0, ThreadlyJS 0.1.0 and 0.1.1. Both ThreadlyJS dependency trees were installed separately and all integration tests passed on 0.1.1. No source patches were used.

The pipeline matches the historical experiment: the same 360 × 270 dice JPEG is decoded, resized to width 256, blurred, made greyscale and encoded at JPEG quality 85. Four workers per pool except direct Jimp. Warm pools remain resident; only one backend performs timed work at a time, in rotated order. All completed outputs matched direct Jimp (SHA-256 `36a698e796289dcbe90bf3ea26624a39f53f44751ea8764469356abfe2dfc214`).

## Warm batch comparison

| Backend | 10 images, median ms (5 rounds) | 100 images, median ms (3 rounds) | Images/s (100-image batch) | Median max event-loop lag, 100 images (ms) |
| --- | ---: | ---: | ---: | ---: |
| Direct Jimp | 275.2 | 2586.7 | 38.7 | 2586.4 |
| Official @jimp/worker | 205.1 | 1362.5 | 73.4 | 4.0 |
| Piscina 5.4.0 | 183.9 | 1208.5 | 82.7 | 3.8 |
| ThreadlyJS 0.1.0 | 162.9 | 1221.1 | 81.9 | 4.5 |
| ThreadlyJS 0.1.1 | 182.4 | 1233.6 | 81.1 | 4.6 |

### ThreadlyJS before and after

| Workload | 0.1.0 median (ms) | 0.1.1 median (ms) | Change in wall time |
| --- | ---: | ---: | ---: |
| 10 images | 162.9 | 182.4 | +12.0% |
| 100 images | 1221.1 | 1233.6 | +1.0% |

The 10-image runs ranged from 116.2–257.7 ms (0.1.0) and 138.8–222.9 ms (0.1.1); the 100-image ranges were 1212.5–1362.1 and 1190.6–1413.4 ms. The candidate's median wall time did not improve relative to 0.1.0. Overlapping ranges and small sample sizes prevent attributing the differences to the release.

| Workload | 0.1.0 summed worker CPU (ms) | 0.1.1 summed worker CPU (ms) |
| --- | ---: | ---: |
| 10 images | 443.9 | 436.5 |
| 100 images | 4358.8 | 4313.0 |

The summed handler CPU measurements describe the identical image work, not total framework CPU. For 200 transferable 4 KiB RPC calls (three rounds), the medians were 7.9 ms on 0.1.0, 7.8 ms on 0.1.1 and 7.3 ms with Piscina. The codec microbenchmark in the [historical follow-up](FOLLOWUP-RESULTS.md) is a different test, not a claimed end-to-end speedup.

## Pool-size sweep: 10 images

Separate three-round runs containing just the two ThreadlyJS versions. Both versions use the default 10-second startup deadline.

| Workers | 0.1.0 median wall (ms) | 0.1.1 median wall (ms) | 0.1.0 startup + first batch (ms) | 0.1.1 startup + first batch (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 261.2 | 259.9 | 257.5 | 264.1 |
| 2 | 137.8 | 132.4 | 321.3 | 325.8 |
| 4 | 157.3 | 171.6 | 568.1 | 641.3 |
| 8 | 198.1 | 210.6 | 1271.5 | 1197.1 |

Both versions completed the eight-worker run without a startup timeout. Two workers gave the best warmed median for 0.1.1 in this sweep. Four logical CPUs were available; eight workers oversubscribe the runner. This is not a general pool-size recommendation.

## Interpretation and limitations

- Each backend produced the same JPEG bytes, and both versions passed all benchmark correctness checks.
- 0.1.1 was competitive with the official Jimp worker and Piscina here. It does not show a reliable end-to-end acceleration over 0.1.0.
- Compared with direct Jimp, the worker pools substantially reduced main event-loop stalls. Event-loop lag is measured with a 5 ms heartbeat, not UI input latency.
- Warm batches exclude input construction and hashing. Startup includes the first batch of one image per worker (one image for direct Jimp). RSS is sampled process-wide with all pools resident, not isolated per backend; raw observations retain it.
- Every scenario ran on the same hosted runner. Its four visible CPUs and transient load differ from previous nine-CPU VM runs. Do not compare absolute wall times across those machines as a version speedup.

## Reproduce

Run the [benchmark workflow](../../.github/workflows/threadly-bench.yml) with `workflow_dispatch`, or run the commands below from this integration directory:

```sh
npm ci
baseline=$(mktemp -d)
npm install --prefix "$baseline" --ignore-scripts --save-exact @threadlyjs/core@0.1.0
mkdir -p "$baseline/packages"
ln -s "$baseline/node_modules/@threadlyjs/core" "$baseline/packages/core"
export THREADLY_BASELINE_ROOT="$baseline"
BACKENDS=main,nativeJimp,piscina,baseline,published ROUNDS=5 BATCH=10 RESULTS=release-0.1.1-10.json node profile.mjs
BACKENDS=main,nativeJimp,piscina,baseline,published ROUNDS=3 BATCH=100 PROBE_ROUNDS=0 RESULTS=release-0.1.1-100.json node profile.mjs
for size in 1 2 4 8; do
  BACKENDS=baseline,published WORKERS="$size" ROUNDS=3 BATCH=10 PROBE_ROUNDS=0 RESULTS="release-0.1.1-workers-$size.json" node profile.mjs
done
```

[Raw observations for all six scenarios](release-0.1.1-results.json) · [CI artifacts and logs](https://github.com/yaroslavlky/jimp-threadlyjs/actions/runs/50850113798). Previous [0.1.0 results](RESULTS.md) and [source-optimization follow-up](FOLLOWUP-RESULTS.md) remain available.
