import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { availableParallelism, cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as published from '@threadlyjs/core';
import { createJimpWorker } from '@jimp/worker';
import Piscina from 'piscina';
import { taskFor } from './fixture.mjs';
import { processImage } from './pipeline.mjs';

const baselineRoot = process.env.THREADLY_BASELINE_ROOT;
const baseline = baselineRoot ? await import(pathToFileURL(resolve(baselineRoot,'packages/core/dist/index.mjs'))) : null;
const candidateRoot = process.env.THREADLY_CANDIDATE_ROOT;
const candidate = candidateRoot ? await import(pathToFileURL(resolve(candidateRoot,'packages/core/dist/index.mjs'))) : null;
const size = Number(process.env.WORKERS || 4);
const n = Number(process.env.BATCH || 10);
const rounds = Number(process.env.ROUNDS || 5);
const fixturePath = '../../packages/docs/public/lut/dice.jpg';
const bytes = Uint8Array.from(await readFile(new URL(fixturePath,import.meta.url)));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const reference = sha(await processImage(taskFor(bytes)));
const makeThreadly = (lib, source, options = {}) => {
  const pool = lib.pool({ size, maxQueue: Math.max(n, 1000), idleMs: 120000, ...options });
  const image = lib.entry(source, 'image'), probe = lib.entry(source, 'probe');
  return {
    run: task => pool.run(image,[task],{ transfer:[task.input.buffer] }),
    probe: data => pool.run(probe,[data],{ transfer:[data.buffer] }),
    close: () => pool.close(),
  };
};
const factories = {
  main: () => ({ run: async task => ({ bytes: await processImage(task) }), close: async () => {} }),
  nativeJimp: () => {
    const pool = createJimpWorker(() => new Worker(new URL('./native-worker.mjs',import.meta.url)),{concurrency:size});
    return { run: async task => ({bytes:await pool.run(task,{transfer:true})}), close:()=>pool.terminate() };
  },
  piscina: () => {
    const pool = new Piscina({ filename:new URL('./profile-piscina-worker.mjs',import.meta.url).href,minThreads:size,maxThreads:size,maxQueue:Math.max(n,1000),idleTimeout:120000 });
    return { run:task=>pool.run(task,{name:'image',transferList:[task.input.buffer]}), probe:data=>pool.run(data,{name:'probe',transferList:[data.buffer]}), close:()=>pool.destroy() };
  },
  published: () => makeThreadly(published,new URL('./profile-threadly-worker.mjs',import.meta.url)),
};
if (baseline) {
  factories.baseline = () => makeThreadly(baseline,new URL('./profile-baseline-worker.mjs',import.meta.url));
}
if (candidate) {
  factories.candidate = () => makeThreadly(candidate,new URL('./profile-candidate-worker.mjs',import.meta.url),{startupTimeoutMs:60000});
}
const results = { environment:{node:process.version,cpu:cpus()[0].model,logicalAvailable:availableParallelism()},n,size,rounds,reference,inputBytes:bytes.byteLength,observations:[],startup:[],probe:[],failures:[] };
const out = new URL(process.env.RESULTS || './profile-results.json',import.meta.url);
const save = () => writeFile(out,JSON.stringify(results,null,2)+'\n');
const pools = new Map();
const verify = data => { if (data.some(result=>sha(result.bytes)!==reference)) throw Error('Output hash differs'); };
async function images(pool,count) {
  const tasks = Array.from({length:count},()=>taskFor(bytes.slice()));
  let last=performance.now(),lag=0,peakRss=process.memoryUsage.rss();
  const timer=setInterval(()=>{const now=performance.now();lag=Math.max(lag,now-last-5);last=now;peakRss=Math.max(peakRss,process.memoryUsage.rss());},5);
  await sleep(15);
  const start=performance.now();
  try {
    const data=await Promise.all(tasks.map(task=>pool.run(task)));
    const ms=performance.now()-start;
    await sleep(10);
    verify(data);
    return {ms,lagMs:lag,peakRssMiB:peakRss/1048576,workerWallMs:data[0].workMs===undefined?null:data.reduce((a,x)=>a+x.workMs,0),workerCpuMs:data[0].cpuMs===undefined?null:data.reduce((a,x)=>a+x.cpuMs,0)};
  } finally {clearInterval(timer);}
}
try {
  const selected=(process.env.BACKENDS||Object.keys(factories).join(',')).split(',');
  for (const name of selected) {
    const start=performance.now();
    const pool=factories[name]();
    try {
      verify(await Promise.all(Array.from({length:name==='main'?1:size},()=>pool.run(taskFor(bytes.slice())))));
      results.startup.push({name,ms:performance.now()-start});
      pools.set(name,pool);
      // One further warm batch outside measurement.
      await images(pool,Math.min(n,Math.max(size,4)));
    } catch (error) {
      results.failures.push({name,phase:'startup',code:error.code,message:error.message});
      await pool.close();
      pools.delete(name);
    }
    await save();
  }
  const names=[...pools.keys()];
  for (let round=0;round<rounds;round++) {
    // Rotate, then reverse groups of rounds. At most one backend performs timed work.
    const rotated=names.map((_,i)=>names[(i+round)%names.length]);
    if (Math.floor(round/names.length)%2) rotated.reverse();
    for (const name of rotated) {
      const pool=pools.get(name);
      const measured=await images(pool,n);
      results.observations.push({name,round,...measured});
      console.log(name,round,measured.ms.toFixed(1),measured.workerCpuMs?.toFixed(1));
      await save();
    }
  }
  // Cheap transferred round-trip: expose framework overhead without JPEG.
  for(let round=0;round<Number(process.env.PROBE_ROUNDS ?? 3);round++){
    for(const name of (round===1?[...names].reverse():names)){
      const pool=pools.get(name);
      if(!pool.probe)continue;
      const count=200;
      const tasks=Array.from({length:count},()=>new Uint8Array(4096));
      const started=performance.now();
      const outputs=await Promise.all(tasks.map(task=>pool.probe(task)));
      const ms=performance.now()-started;
      if(outputs.some(x=>x.byteLength!==4096)) throw Error('Probe output mismatch');
      results.probe.push({name,round,count,ms});
      console.log('probe',name,round,ms.toFixed(1));
      await save();
    }
  }
} finally { await Promise.all([...pools.values()].map(pool=>pool.close())); }
