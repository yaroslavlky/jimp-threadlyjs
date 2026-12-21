import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createThreadlyJimp } from './index.mjs';
import { fixture, taskFor } from './fixture.mjs';
import { processImage } from './pipeline.mjs';

const input = await fixture(160, 120);
const task = taskFor(input);
test('byte-identical JPEG and preserved input, batch order', async () => {
  const p = createThreadlyJimp({ concurrency: 2 });
  try {
    const expected = await processImage(task);
    const results = await Promise.all([p.run(task), p.run(task)]);
    for (const result of results) assert.deepEqual(result, expected);
    assert.ok(input.byteLength > 0);
  } finally { await p.close(); }
});
test('transfer input and raw pixel output', async () => {
  const p = createThreadlyJimp();
  try {
    const owned = input.slice();
    const actual = await p.run({ input: owned }, { transfer: true });
    assert.equal(owned.byteLength, 0);
    assert.deepEqual(actual, await processImage({ input }));
    await assert.rejects(p.run({ input: Buffer.from(input) }, { transfer: true }), /exclusive/);
  } finally { await p.close(); }
});
test('pre-aborted job, invalid image, recovery and closed pool', async () => {
  const p = createThreadlyJimp({ concurrency: 1 });
  try {
    await assert.rejects(p.run(task, { signal: AbortSignal.abort() }), { name: 'AbortError' });
    await assert.rejects(p.run({ input: Uint8Array.of(1,2,3) }));
    assert.deepEqual(await p.run(task), await processImage(task));
  } finally { await p.close(); }
  await assert.rejects(p.run(task), { code: 'POOL_CLOSED' });
});
test('bounded queue rejects excess work', async () => {
  const p = createThreadlyJimp({ concurrency: 1, maxQueue: 0 });
  try {
    const first = p.run(task);
    await assert.rejects(p.run(task), { code: 'QUEUE_FULL' });
    await first;
  } finally { await p.close(); }
});
test('deadline rejects and pool stays usable', async () => {
  const p = createThreadlyJimp({ concurrency: 1 });
  try {
    await assert.rejects(p.run(task, { timeoutMs: 1 }), { name: 'TimeoutError' });
    assert.deepEqual(await p.run(task), await processImage(task));
  } finally { await p.close(); }
});
