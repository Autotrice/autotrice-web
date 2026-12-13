import { PROXY_ART_HEIGHT, PROXY_ART_MAX_BYTES, PROXY_ART_WIDTH } from '@cockatrice/sockatrice';

/** Why a picked file can't be sent; the server checks the same things again. */
export type LocalRefusal = 'type' | 'size' | 'dimensions' | 'unreadable';

export const ACCEPTED_TYPES = ['image/png', 'image/jpeg'] as const;

export interface PickedFileFacts {
  type: string;
  bytes: number;
  /** Null when the browser couldn't decode it. */
  width: number | null;
  height: number | null;
}

export function localRefusal(facts: PickedFileFacts): LocalRefusal | null {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(facts.type)) {
    return 'type';
  }
  if (facts.bytes > PROXY_ART_MAX_BYTES) {
    return 'size';
  }
  if (facts.width === null || facts.height === null) {
    return 'unreadable';
  }
  if (facts.width !== PROXY_ART_WIDTH || facts.height !== PROXY_ART_HEIGHT) {
    return 'dimensions';
  }
  return null;
}

/** Reads a picked file's type, size and pixel size without sending anything. */
export async function readFileFacts(file: File): Promise<PickedFileFacts> {
  const facts: PickedFileFacts = { type: file.type, bytes: file.size, width: null, height: null };
  try {
    const bitmap = await createImageBitmap(file);
    facts.width = bitmap.width;
    facts.height = bitmap.height;
    bitmap.close();
  } catch {
    // Not decodable here: reported as unreadable.
  }
  return facts;
}

/** A card name from a file name, as a starting suggestion: "sol-ring_proxy.png" becomes "sol ring proxy". */
export function suggestCardName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}
