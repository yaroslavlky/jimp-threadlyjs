import { register, transferResult } from '@threadlyjs/core';
import { profiledImage } from './profile-pipeline.mjs';

register({
  probe: (bytes) => { transferResult(bytes.buffer); return bytes; },
  image: async (task) => {
    const result = await profiledImage(task);
    transferResult(result.bytes.buffer);
    return result;
  },
});
