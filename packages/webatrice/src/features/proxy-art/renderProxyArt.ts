import { PROXY_ART_HEIGHT, PROXY_ART_MAX_BYTES, PROXY_ART_WIDTH } from '@autotrice/sockatrice';
import type { Rect, Size } from '@app/utils';

import { unturnedRect, type CardCrop } from './cardCrop';

/** The best quality comes first; the others are for the rare picture that is still too heavy. */
const QUALITIES = [0.95, 0.9, 0.8, 0.65, 0.5];

function createCanvas({ width, height }: Size) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D context unavailable');
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/** Gives a canvas's memory back now, not when it is collected. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** The whole pixels of the picture that the frame touches, with one more around for smoothing. */
function visiblePart(picture: Size, frame: Rect): Rect {
  const x = Math.max(0, Math.floor(frame.x) - 1);
  const y = Math.max(0, Math.floor(frame.y) - 1);
  return {
    x,
    y,
    width: Math.min(picture.width, Math.ceil(frame.x + frame.width) + 1) - x,
    height: Math.min(picture.height, Math.ceil(frame.y + frame.height) + 1) - y,
  };
}

function drawCard(picture: ImageBitmap, crop: CardCrop): HTMLCanvasElement {
  const sideways = crop.turns % 2 === 1;
  const frame = unturnedRect(picture, crop);
  const scale = PROXY_ART_WIDTH / (sideways ? frame.height : frame.width);
  const part = visiblePart(picture, frame);

  // One large reduction skips pixels in some browsers, so halve until the last step is at most a half.
  let source: ImageBitmap | HTMLCanvasElement = picture;
  let from = part;
  for (let left = scale; left < 0.5; left *= 2) {
    const size = { width: Math.max(1, Math.round(from.width / 2)), height: Math.max(1, Math.round(from.height / 2)) };
    const half = createCanvas(size);
    half.context.drawImage(source, from.x, from.y, from.width, from.height, 0, 0, size.width, size.height);
    if (source instanceof HTMLCanvasElement) {
      release(source);
    }
    source = half.canvas;
    from = { x: 0, y: 0, ...size };
  }

  const { canvas, context } = createCanvas({ width: PROXY_ART_WIDTH, height: PROXY_ART_HEIGHT });
  context.fillStyle = '#000';
  context.fillRect(0, 0, PROXY_ART_WIDTH, PROXY_ART_HEIGHT);
  // Turn around the middle of the card.
  const cos = [1, 0, -1, 0][crop.turns % 4];
  const sin = [0, 1, 0, -1][crop.turns % 4];
  context.setTransform(cos, sin, -sin, cos, PROXY_ART_WIDTH / 2, PROXY_ART_HEIGHT / 2);
  const x = (part.x - frame.x - frame.width / 2) * scale;
  const y = (part.y - frame.y - frame.height / 2) * scale;
  // Transparent parts are white, as on the server.
  context.fillStyle = '#fff';
  context.fillRect(x, y, part.width * scale, part.height * scale);
  context.drawImage(source, from.x, from.y, from.width, from.height, x, y, part.width * scale, part.height * scale);
  if (source instanceof HTMLCanvasElement) {
    release(source);
  }
  return canvas;
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const quality of QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type === 'image/jpeg' && blob.size <= PROXY_ART_MAX_BYTES) {
      return blob;
    }
  }
  throw new Error('JPEG encoding failed');
}

/** Makes the picture to upload: the cropped part as a JPEG of exactly the card's size. Rejects when it can't. */
export async function renderProxyArt(file: Blob, crop: CardCrop): Promise<Blob> {
  // Turned by its EXIF orientation, as an <img> shows it.
  const picture = await createImageBitmap(file);
  let canvas: HTMLCanvasElement;
  try {
    canvas = drawCard(picture, crop);
  } finally {
    picture.close();
  }
  try {
    return await encode(canvas);
  } finally {
    release(canvas);
  }
}
