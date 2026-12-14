import { PLAYMAT_ART_MAX_BYTES, PLAYMAT_ART_MAX_HEIGHT, PLAYMAT_ART_MAX_WIDTH } from '@cockatrice/sockatrice';

export const PLAYMAT_MAX_INPUT_FILE_BYTES = 20 * 1024 * 1024;
export const PLAYMAT_MAX_URL_LENGTH = 1024;
export const PLAYMAT_UPLOAD_NAME_MAX_LENGTH = 200;

export type ValidatePlaymatUrlResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'invalid' | 'too-long' };

export type PreparePlaymatResult =
  | { ok: true; dataUrl: string; jpegBytes: Uint8Array }
  | { ok: false; reason: 'type' | 'size' | 'unreadable' | 'invalid-url' | 'fetch-failed' };

function hasUnsafeUrlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || /\s/.test(value[i])) {
      return true;
    }
    if (value[i] === '<' || value[i] === '>' || value[i] === '"' || value[i] === '\'') {
      return true;
    }
  }
  return false;
}

export function validatePlaymatUrl(raw: string): ValidatePlaymatUrlResult {
  const trimmed = raw.trim();
  if (!trimmed || hasUnsafeUrlCharacters(trimmed)) {
    return { ok: false, reason: 'invalid' };
  }
  if (trimmed.length > PLAYMAT_MAX_URL_LENGTH) {
    return { ok: false, reason: 'too-long' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) {
    return { ok: false, reason: 'invalid' };
  }
  const normalized = parsed.toString();
  if (normalized.length > PLAYMAT_MAX_URL_LENGTH) {
    return { ok: false, reason: 'too-long' };
  }
  return { ok: true, url: normalized };
}

export function suggestPlaymatName(rawName: string): string {
  const stripped = rawName
    .split(/[?#]/)[0]
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.slice(0, PLAYMAT_UPLOAD_NAME_MAX_LENGTH).trim();
}

export function jpegBytesToDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

async function decodeImageSource(blob: Blob): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  close?: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      close: () => bitmap.close(),
    };
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function encodeJpegWithFallback(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  for (const quality of [0.88, 0.78]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) {
      return null;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length > 0 && bytes.length <= PLAYMAT_ART_MAX_BYTES) {
      return bytes;
    }
  }
  return null;
}

async function normalizeBlobToJpeg(blob: Blob): Promise<{ dataUrl: string; jpegBytes: Uint8Array } | null> {
  const decoded = await decodeImageSource(blob);
  try {
    const { width, height } = decoded;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const scale = Math.min(1, PLAYMAT_ART_MAX_WIDTH / width, PLAYMAT_ART_MAX_HEIGHT / height);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, targetW, targetH);
    decoded.draw(ctx, targetW, targetH);
    const jpegBytes = await encodeJpegWithFallback(canvas);
    if (!jpegBytes) {
      return null;
    }
    return { dataUrl: jpegBytesToDataUrl(jpegBytes), jpegBytes };
  } finally {
    decoded.close?.();
  }
}

export async function preparePlaymatFromFile(file: File): Promise<PreparePlaymatResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, reason: 'type' };
  }
  if (file.size > PLAYMAT_MAX_INPUT_FILE_BYTES) {
    return { ok: false, reason: 'size' };
  }
  try {
    const normalized = await normalizeBlobToJpeg(file);
    if (!normalized) {
      return { ok: false, reason: 'size' };
    }
    return { ok: true, ...normalized };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

export async function preparePlaymatFromUrl(rawUrl: string): Promise<PreparePlaymatResult> {
  const validated = validatePlaymatUrl(rawUrl);
  if (!validated.ok) {
    return { ok: false, reason: 'invalid-url' };
  }
  let response: Response;
  try {
    response = await fetch(validated.url, { mode: 'cors' });
  } catch {
    return { ok: false, reason: 'fetch-failed' };
  }
  if (!response.ok) {
    return { ok: false, reason: 'fetch-failed' };
  }
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    return { ok: false, reason: 'fetch-failed' };
  }
  if (blob.type && !blob.type.startsWith('image/')) {
    return { ok: false, reason: 'type' };
  }
  try {
    const normalized = await normalizeBlobToJpeg(blob);
    if (!normalized) {
      return { ok: false, reason: 'size' };
    }
    return { ok: true, ...normalized };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
