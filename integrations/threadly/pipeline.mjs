import { Jimp } from 'jimp';

// Same implementation for the synchronous baseline and all custom workers.
export async function processImage({ input, read, edits = [], output }) {
  const image = await Jimp.fromBuffer(input, read);
  image.apply(edits);
  if (!output) return {
    width: image.bitmap.width,
    height: image.bitmap.height,
    data: Uint8Array.from(image.bitmap.data),
  };
  return Uint8Array.from(await image.getBuffer(output.mime, output.options));
}
