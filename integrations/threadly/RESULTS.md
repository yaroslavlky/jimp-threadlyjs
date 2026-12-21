# Benchmark results (historical ThreadlyJS 0.1.0)

For the current published version see [0.1.1 results](RELEASE-0.1.1-RESULTS.md). These original measurements are retained unchanged.

## Initial run

Node.js v24.24.0, Linux VM, AMD EPYC 9V74 80-Core Processor; 9 logical CPUs visible. One upstream JPEG fixture (360 × 270), resized, blurred, converted to greyscale and encoded as JPEG. No disk I/O or result hashing inside warm wall time.

| Backend | Workers | Images | Runs | Wall time (ms) | Images/s | Max event-loop lag (ms) | Sampled peak RSS (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Direct Jimp | 1 | 1 | 3 | 102.1 | 9.8 | 101.4 | 113.1 |
| Direct Jimp | 1 | 10 | 3 | 785.6 | 12.7 | 785.1 | 141.5 |
| Direct Jimp | 1 | 100 | 1 | 7188.7 | 13.9 | 7187.8 | 222.1 |
| Official @jimp/worker | 4 | 1 | 3 | 100.6 | 9.9 | 1.8 | 479.0 |
| Official @jimp/worker | 4 | 10 | 3 | 801.6 | 12.5 | 22.6 | 554.7 |
| Official @jimp/worker | 4 | 100 | 1 | 4760.3 | 21.0 | 244.0 | 603.4 |
| Piscina | 4 | 1 | 3 | 119.6 | 8.4 | 6.8 | 471.3 |
| Piscina | 4 | 10 | 3 | 1643.4 | 6.1 | 91.9 | 498.9 |
| Piscina | 4 | 100 | 1 | 15062.1 | 6.6 | 232.8 | 581.6 |
| ThreadlyJS | 4 | 1 | 3 | 439.8 | 2.3 | 20.4 | 455.8 |
| ThreadlyJS | 4 | 10 | 3 | 2720.5 | 3.7 | 180.5 | 510.7 |
| ThreadlyJS | 4 | 100 | 1 | 18164.6 | 5.5 | 461.3 | 583.3 |

Warm cells are medians, except 100-image cells are single observations. Sampled RSS is not a true peak, and values share one process.

## ThreadlyJS worker count: 10 images

| Workers | Wall time (ms) | Images/s |
|---:|---:|---:|
| 1 | 2676.2 | 3.7 |
| 2 | 3147.2 | 3.2 |
| 4 | 2720.5 | 3.7 |
| 8 | N/A | N/A |

Eight-worker startup/warm-up failed: `STARTUP_TIMEOUT`. There is no 8-worker throughput result.

## Reverse order control: 10 images

| Backend | Workers | Runs | Wall time (ms) | Max event-loop lag (ms) |
|---|---:|---:|---:|---:|
| ThreadlyJS | 4 | 3 | 3722.0 | 130.5 |
| Piscina | 4 | 3 | 1395.0 | 145.8 |
| Official @jimp/worker | 4 | 3 | 2593.5 | 179.1 |
| Direct Jimp | 1 | 3 | 1600.8 | 1598.4 |

## Interpretation

- Every completed workload returned byte-identical JPEG output (SHA-256: `36a698e796289dcbe90bf3ea26624a39f53f44751ea8764469356abfe2dfc214`).
- ThreadlyJS avoids the continuous synchronous blockage of the main event loop, but its overall wall time was not competitive in the initial run.
- Large variability and the eight-worker startup failure warrant controlled measurements on dedicated hardware. This experiment does not establish a general performance ranking.
- The first timed call includes pool construction and first result; Jimp was already imported and used to compute the reference in the parent. See raw files for cold observations.
- Both runs use one image, one pipeline and one VM; only three warm repeats per small batch and one large-batch repeat. RSS is sampled and affected by allocation history. No browser benchmarks.

Raw observations: [first run](results.json), [reverse-order control](results-reverse.json).
