const START_BYTES = 1024 * 1024;

const PNG = 0x89504e47;
const JPEG = 0xffd8;
const RIFF = 0x52494646;
const WEBP = 0x57454250;
const VP8 = 0x56503820;
const VP8L = 0x5650384c;
const VP8X = 0x56503858;

/** A JPEG says its size in the first "start of frame" segment, after any number of others. */
function jpegPixels(view: DataView): number | null {
  let at = 2;
  while (view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return view.getUint16(at + 5) * view.getUint16(at + 7);
    } else {
      at += 2 + view.getUint16(at + 2);
    }
  }
  return null;
}

function webpPixels(view: DataView): number | null {
  const uint24 = (at: number) => view.getUint16(at, true) + view.getUint8(at + 2) * 0x10000;
  switch (view.getUint32(12)) {
    case VP8:
      return (view.getUint16(26, true) & 0x3fff) * (view.getUint16(28, true) & 0x3fff);
    case VP8L: {
      const bits = view.getUint32(21, true);
      return ((bits & 0x3fff) + 1) * (((bits >>> 14) & 0x3fff) + 1);
    }
    case VP8X:
      return (uint24(24) + 1) * (uint24(27) + 1);
    default:
      return null;
  }
}

/** How many pixels a PNG, JPEG or WebP says it has; null when its start doesn't tell. */
export function headerPixels(start: ArrayBuffer): number | null {
  const view = new DataView(start);
  try {
    if (view.getUint32(0) === PNG) {
      return view.getUint32(16) * view.getUint32(20);
    }
    if (view.getUint16(0) === JPEG) {
      return jpegPixels(view);
    }
    return view.getUint32(0) === RIFF && view.getUint32(8) === WEBP ? webpPixels(view) : null;
  } catch {
    // The start ends before the size.
    return null;
  }
}

/** Reads the pixel count without decoding, as decoding a huge picture can take more memory than the page has. */
export async function readHeaderPixels(file: Blob): Promise<number | null> {
  return headerPixels(await file.slice(0, START_BYTES).arrayBuffer());
}
