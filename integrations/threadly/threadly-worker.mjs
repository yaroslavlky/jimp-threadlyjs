import { register, transferResult } from '@threadlyjs/core';
import { processImage } from './pipeline.mjs';

register({
  'jimp.process@1': async (task) => {
    const result = await processImage(task);
    transferResult((result instanceof Uint8Array ? result : result.data).buffer);
    return result;
  },
});
