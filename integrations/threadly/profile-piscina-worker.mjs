import { move, transferableSymbol, valueSymbol } from 'piscina';
import { profiledImage } from './profile-pipeline.mjs';

export function probe(bytes) { return move(bytes); }
export async function image(task) {
  const result = await profiledImage(task);
  return move({ [transferableSymbol]: result.bytes.buffer, [valueSymbol]: result });
}
