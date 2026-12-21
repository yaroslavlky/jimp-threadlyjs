import { readFile, writeFile } from 'node:fs/promises';
const load = name => readFile(new URL(name, import.meta.url), 'utf8').then(JSON.parse);
const first = await load('./results.json');
const second = await load('./results-reverse.json');
const median = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const group = (d, name, size, n) => d.results.filter(r=>r.phase==='warm'&&r.name===name&&r.size===size&&r.n===n);
const stat = (r,k) => r.length ? median(r.map(x=>x[k])).toFixed(1) : 'N/A';
const captions = { main:'Direct Jimp', jimp:'Official @jimp/worker', piscina:'Piscina', threadly:'ThreadlyJS' };
const lines = ['# Benchmark results', '', '## Initial run', '',
  'Node.js '+first.environment.node+', Linux VM, '+first.environment.cpu+'; '+first.environment.logicalAvailable+' logical CPUs visible. One upstream JPEG fixture (360 × 270), resized, blurred, converted to greyscale and encoded as JPEG. No disk I/O or result hashing inside warm wall time.', '',
  '| Backend | Workers | Images | Runs | Wall time (ms) | Images/s | Max event-loop lag (ms) | Sampled peak RSS (MiB) |',
  '|---|---:|---:|---:|---:|---:|---:|---:|'];
for(const name of ['main','jimp','piscina','threadly']) {
  const size=name==='main'?1:4;
  for(const n of [1,10,100]){
    const r=group(first,name,size,n);
    lines.push('| '+[captions[name],size,n,r.length,stat(r,'ms'),stat(r,'imagesPerSecond'),stat(r,'maxLagMs'),stat(r,'sampledPeakRssMiB')].join(' | ')+' |');
  }
}
lines.push('', 'Warm cells are medians, except 100-image cells are single observations. Sampled RSS is not a true peak, and values share one process.', '',
  '## ThreadlyJS worker count: 10 images','',
  '| Workers | Wall time (ms) | Images/s |', '|---:|---:|---:|');
for(const size of [1,2,4,8]){
  const r=group(first,'threadly',size,10);
  lines.push('| '+[size,stat(r,'ms'),stat(r,'imagesPerSecond')].join(' | ')+' |');
}
lines.push('', 'Eight-worker startup/warm-up failed: `STARTUP_TIMEOUT`. There is no 8-worker throughput result.', '',
  '## Reverse order control: 10 images','',
  '| Backend | Workers | Runs | Wall time (ms) | Max event-loop lag (ms) |','|---|---:|---:|---:|---:|');
for(const name of ['threadly','piscina','jimp','main']){
  const size=name==='main'?1:4,r=group(second,name,size,10);
  lines.push('| '+[captions[name],size,r.length,stat(r,'ms'),stat(r,'maxLagMs')].join(' | ')+' |');
}
lines.push('', '## Interpretation','',
  '- Every completed workload returned byte-identical JPEG output (SHA-256: `'+first.fixture.outputSha256+'`).',
  '- ThreadlyJS avoids the continuous synchronous blockage of the main event loop, but its overall wall time was not competitive in the initial run.',
  '- Large variability and the eight-worker startup failure warrant controlled measurements on dedicated hardware. This experiment does not establish a general performance ranking.',
  '- The first timed call includes pool construction and first result; Jimp was already imported and used to compute the reference in the parent. See raw files for cold observations.',
  '- Both runs use one image, one pipeline and one VM; only three warm repeats per small batch and one large-batch repeat. RSS is sampled and affected by allocation history. No browser benchmarks.',
  '', 'Raw observations: [first run](results.json), [reverse-order control](results-reverse.json).', '');
await writeFile(new URL('./RESULTS.md', import.meta.url),lines.join('\n'));
