# Follow-up: why ThreadlyJS appeared slower

## Changes under test

Both ThreadlyJS checkouts started from `a6e61dd610a8856948fcda50b4deb2b05343d95f`
(version 0.1.0). Both were bundled with the same esbuild settings. The candidate
reduces allocations and duplicate validation in the ordinary-value codec:
lazy shared-handle caches, fewer key/descriptor inspections, direct decoding of
copied results, and reuse of the decoded input list. The wire protocol,
transfer ownership, shared handles, cancellation and queue semantics are not
changed.

The candidate also adds `pool({ startupTimeoutMs: 60_000 })` as an opt-in
startup handshake budget. The library default is still 10 seconds. This is a
robustness adjustment, not a startup speed optimization.

## Jimp workload, warmed, 10 photos

Same 360 × 270 upstream dice JPEG, resize to width 256, blur, greyscale, JPEG
quality 85. Five rounds in rotated order on a Linux VM, Node 24.24.0, AMD EPYC
9V74, nine logical CPUs visible. Four workers per pool. Only one backend runs
timed work at a time; the other pools remain resident.

| Backend | Median wall (ms) | Median max event-loop lag (ms) | Median summed worker CPU (ms) |
| --- | ---: | ---: | ---: |
| Main thread | 4123.5 | 4123.1 | N/A |
| Official Jimp worker | 3561.1 | 424.4 | N/A |
| Piscina | 4651.8 | 225.0 | 13204.8 |
| ThreadlyJS before | 3254.7 | 183.1 | 8010.7 |
| ThreadlyJS after | 3321.2 | 165.3 | 7181.3 |

The candidate was 2.0% slower in median wall time, within substantial
run-to-run variation; it was faster in three of five paired rounds. The
original ranking from the initial sequential benchmark was not reproduced.
Summed CPU and worker wall times describe the Jimp handler, not the
scheduler: the actual image work varies widely between runs. This is evidence
against attributing all prior wall-time differences to ThreadlyJS overhead.
The original main-thread profiling fields overlap async calls and are not
interpretable as summed worker CPU; they are omitted above. RSS in the
profile measures the whole process with all resident pools, not an isolated
backend's memory footprint.

## Batch of 100 photos

One observation per backend, same workload and four workers.

| Backend | Wall (ms) | Summed handler CPU (ms) | Max event-loop lag (ms) |
| --- | ---: | ---: | ---: |
| ThreadlyJS before | 11894.0 | 36708.7 | 262.9 |
| ThreadlyJS after | 16596.5 | 50208.5 | 444.5 |

The candidate did **not** improve end-to-end batch time. The 39.5% increase
in wall time coincided with a 36.8% increase in CPU time inside Jimp's
identical handler. One noisy observation does not establish a regression
caused by the codec. Dedicated hardware and more paired rounds are needed.

## Isolating overhead

| Test | Before (median ms) | After (median ms) | Difference |
| --- | ---: | ---: | ---: |
| 50,000 codec cycles, current-thread CPU (8 rounds) | 1008.9 | 709.1 | −29.7% |
| 200 × 4 KiB transferable RPC round-trips (3 rounds) | 1455.6 | 307.1 | −78.9% |

The codec test excludes startup, structured cloning, RPC and image work,
and uses alternating order. The RPC test includes scheduler and worker
overhead and was highly variable (candidate 252.5–953.2 ms, baseline
1256.4–2270.3 ms). Treat those results as local evidence, not a general
speedup guarantee. The codec change is intentionally conservative rather
than disabling ownership/handle validation.

## Eight workers

With the candidate's optional 60-second handshake budget, one run succeeded;
the first eight images including pool startup took 21649.6 ms. The warmed
10-image batch took 1454.4 ms with 76.7 ms maximum event-loop lag. No
startup failure was observed in that run. It is not evidence that startup
itself is faster, nor a controlled before/after scaling comparison.
The original 8-worker run with default timeout failed with STARTUP_TIMEOUT.

All completed outputs matched direct Jimp:
`36a698e796289dcbe90bf3ea26624a39f53f44751ea8764469356abfe2dfc214`.

## Reproduction

Prepare two ThreadlyJS checkouts at the base commit above. Apply
`threadly-optimization.patch` to the candidate (not the baseline), and build
both with matching tools. The measured builds used esbuild with
`--bundle --platform=node --format=esm --packages=external --target=node24`,
with workspace package resolution; the normal project build can also be used
for a fresh comparison.

From this integration directory:

```sh
npm ci
export THREADLY_BASELINE_ROOT=/absolute/path/to/threadly-baseline
export THREADLY_CANDIDATE_ROOT=/absolute/path/to/threadly-candidate
BACKENDS=main,nativeJimp,piscina,baseline,candidate ROUNDS=5 BATCH=10 node profile.mjs
BACKENDS=baseline,candidate ROUNDS=1 BATCH=100 PROBE_ROUNDS=0 RESULTS=profile-100-results.json node profile.mjs
BACKENDS=candidate WORKERS=8 ROUNDS=1 BATCH=10 PROBE_ROUNDS=0 RESULTS=profile-8-results.json node profile.mjs
```

The candidate patch also includes the codec microbenchmark. Run
`node benchmarks/codec/compare.mjs /path/to/baseline codec-results.json`
from the candidate checkout.

Raw data: [five rounds](profile-results.json), [100 images](profile-100-results.json),
[eight workers](profile-8-results.json), [codec cycles](profile-codec-results.json).
No browser measurements or new release are claimed.

## Validation

The final candidate passed all 71 tests in the eight core and scheduler
test files, including real-worker transfer and shared-handle aliasing,
cancellation, bounded queues, startup deadlines, recovery and stress.
A source TypeScript check passed with `skipLibCheck` after the isolated
toolchain's Node declaration files conflicted with TypeScript's DOM types.
The complete monorepo installation/build and browser matrix were not run;
the four required packages were built with esbuild and the targeted
Vitest suite was run against those builds. Initial test runs hit
startup-sensitive polling expectations on this VM, so test polling windows
were aligned with the actual worker handshake budget and the complete
targeted suite passed on the final run.
