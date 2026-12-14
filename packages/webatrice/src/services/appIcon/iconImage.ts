export const SERVER_ICON_MAX_BYTES = 512 * 1024;
export const ICON_MAX_INPUT_FILE_BYTES = 5 * 1024 * 1024;
export const ICON_TARGET_DIMENSION = 256;
export const ICON_MAX_URL_LENGTH = 1024;

export type ValidateIconUrlResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'invalid' | 'too-long' };

export type PrepareIconFileResult =
  | { ok: true; dataUrl: string; pngBytes: Uint8Array }
  | { ok: false; reason: 'type' | 'size' | 'unreadable' };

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

export function validateIconUrl(raw: string): ValidateIconUrlResult {
  const trimmed = raw.trim();
  if (!trimmed || hasUnsafeUrlCharacters(trimmed)) {
    return { ok: false, reason: 'invalid' };
  }
  if (trimmed.length > ICON_MAX_URL_LENGTH) {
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
  if (normalized.length > ICON_MAX_URL_LENGTH) {
    return { ok: false, reason: 'too-long' };
  }
  return { ok: true, url: normalized };
}

export function pngBytesToDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/png;base64,${btoa(binary)}`;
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

async function normalizeBlobToPng(blob: Blob): Promise<{ dataUrl: string; pngBytes: Uint8Array } | null> {
  const decoded = await decodeImageSource(blob);
  try {
    const { width, height } = decoded;
    if (width <= 0 || height <= 0) {
      return null;
    }
    const scale = Math.min(1, ICON_TARGET_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    decoded.draw(ctx, targetW, targetH);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) {
      return null;
    }
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    if (pngBytes.length === 0 || pngBytes.length > SERVER_ICON_MAX_BYTES) {
      return null;
    }
    return { dataUrl: pngBytesToDataUrl(pngBytes), pngBytes };
  } finally {
    decoded.close?.();
  }
}

export async function prepareIconFromFile(file: File): Promise<PrepareIconFileResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, reason: 'type' };
  }
  if (file.size > ICON_MAX_INPUT_FILE_BYTES) {
    return { ok: false, reason: 'size' };
  }
  try {
    const normalized = await normalizeBlobToPng(file);
    if (!normalized) {
      return { ok: false, reason: 'size' };
    }
    return { ok: true, ...normalized };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

export function verifyImageUrlLoads(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

export async function tryFetchUrlAsPngBytes(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) {
      return null;
    }
    const normalized = await normalizeBlobToPng(blob);
    return normalized ? normalized.pngBytes : null;
  } catch {
    return null;
  }
}
