import { move } from 'piscina';
import { processImage } from './pipeline.mjs';
export default async function (task) {
  return move(await processImage(task));
}
