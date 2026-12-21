import { entry, pool } from '@threadlyjs/core';

const processEntry = entry(new URL('./threadly-worker.mjs', import.meta.url), 'jimp.process@1');

/** Node.js ESM adapter for Jimp. Input is encoded bytes, edits use Jimp.apply. */
export function createThreadlyJimp({ concurrency = 4, maxQueue = 64, idleMs = 30_000 } = {}) {
  const workers = pool({ size: concurrency, maxQueue, idleMs });
  return {
    async run(task, { transfer = false, signal, timeoutMs } = {}) {
      if (!(task.input instanceof Uint8Array)) throw new TypeError('input must be a Uint8Array or Buffer');
      const input = task.input;
      if (transfer && (!(input.buffer instanceof ArrayBuffer) ||
          input.byteOffset !== 0 || input.byteLength !== input.buffer.byteLength ||
          Buffer.isBuffer(input))) {
        throw new TypeError('transfer requires an exclusively owned, full Uint8Array (not Buffer)');
      }
      return workers.run(processEntry, [task], { signal, timeoutMs, transfer: transfer ? [input.buffer] : [] });
    },
    stats: () => workers.stats(),
    close: (timeoutMs) => workers.close(timeoutMs),
  };
}
