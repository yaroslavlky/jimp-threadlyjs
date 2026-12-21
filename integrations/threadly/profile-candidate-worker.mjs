import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { profiledImage } from './profile-pipeline.mjs';

const { register, transferResult } = await import(pathToFileURL(resolve(process.env.THREADLY_CANDIDATE_ROOT, 'packages/core/dist/index.mjs')));
register({
  probe: (bytes) => { transferResult(bytes.buffer); return bytes; },
  image: async (task) => {
    const result = await profiledImage(task);
    transferResult(result.bytes.buffer);
    return result;
  },
});
