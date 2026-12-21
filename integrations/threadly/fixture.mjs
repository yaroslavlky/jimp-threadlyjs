import { Jimp } from 'jimp';
export async function fixture(width = 1024, height = 768) {
  // Deterministic varied pixels and JPEG input; generation excluded from timings.
  const image = new Jimp({ width, height });
  let seed = 16411;
  for (let i = 0; i < image.bitmap.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    image.bitmap.data[i] = (seed >>> 24) ^ ((i / 4) % width);
    image.bitmap.data[i + 1] = (seed >>> 16) & 255;
    image.bitmap.data[i + 2] = (seed >>> 8) & 255;
    image.bitmap.data[i + 3] = 255;
  }
  return Uint8Array.from(await image.getBuffer('image/jpeg', { quality: 85 }));
}
export function taskFor(input) {
  return { input, edits: [['resize', { w: 256 }], ['blur', 3], ['greyscale']],
    output: { mime: 'image/jpeg', options: { quality: 85 } } };
}
