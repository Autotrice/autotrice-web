import type { PreviewAnchor } from '../CardPreviewContext';

export interface Viewport {
  width: number;
  height: number;
}

export interface PreviewChrome {
  x: number;
  y: number;
  textWidth: number;
}

export interface FloatingPreviewLayout {
  left: number;
  top: number;
  imageWidth: number;
  imageHeight: number;
  textWidth: number;
}

export const CARD_ASPECT = 7 / 5;
export const VIEWPORT_MARGIN = 8;
export const ANCHOR_GAP = 16;
export const MIN_IMAGE_WIDTH = 220;
export const MAX_IMAGE_HEIGHT = 680;
export const IMAGE_HEIGHT_SHARE = 0.62;
export const IMAGE_WIDTH_SHARE = 0.34;
export const MIN_SHRINK_WITH_TEXT = 0.8;
/** Gap kept between a floating card pop-out and fixed chrome at the bottom of the viewport. */
export const BOTTOM_OVERLAY_GAP_PX = 8;
/**
 * Space the touch selection bar reserves at the bottom: its bottom inset (8px), height (48px: 34px buttons plus
 * 12px padding and 2px border) and the gap above it. Used before the bar has been measured.
 */
export const SELECTION_BAR_CLEARANCE_PX = 64;

export function preferredImageWidth(viewport: Viewport): number {
  const byHeight = Math.min(viewport.height * IMAGE_HEIGHT_SHARE, MAX_IMAGE_HEIGHT) / CARD_ASPECT;
  return Math.round(Math.max(MIN_IMAGE_WIDTH, Math.min(byHeight, viewport.width * IMAGE_WIDTH_SHARE)));
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function fitInto(room: number, preferred: number, chrome: PreviewChrome): { imageWidth: number; textWidth: number } | null {
  const text = chrome.textWidth;
  if (preferred + chrome.x + text <= room) {
    return { imageWidth: preferred, textWidth: text };
  }
  const shrunk = Math.floor(room - chrome.x - text);
  if (text > 0 && shrunk >= Math.max(MIN_IMAGE_WIDTH, preferred * MIN_SHRINK_WITH_TEXT)) {
    return { imageWidth: shrunk, textWidth: text };
  }
  const alone = Math.floor(Math.min(preferred, room - chrome.x));
  return alone >= MIN_IMAGE_WIDTH ? { imageWidth: alone, textWidth: 0 } : null;
}

export function floatingPreviewLayout(
  anchor: PreviewAnchor | null,
  viewport: Viewport,
  chrome: PreviewChrome,
  bottomInset = 0,
): FloatingPreviewLayout {
  // Lay the pop-out out inside the part of the viewport above fixed bottom chrome (the touch selection bar).
  const inset = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : 0;
  const safe: Viewport = inset > 0
    ? { width: viewport.width, height: Math.max(0, viewport.height - inset) }
    : viewport;
  const maxByHeight = Math.floor((safe.height - 2 * VIEWPORT_MARGIN - chrome.y) / CARD_ASPECT);
  const preferred = Math.max(0, Math.min(preferredImageWidth(safe), maxByHeight));
  const finish = (left: number, centerY: number, imageWidth: number, textWidth: number): FloatingPreviewLayout => {
    const imageHeight = Math.round(imageWidth * CARD_ASPECT);
    const height = imageHeight + chrome.y;
    return {
      left: Math.round(left),
      top: Math.round(clamp(centerY - height / 2, VIEWPORT_MARGIN, safe.height - VIEWPORT_MARGIN - height)),
      imageWidth,
      imageHeight,
      textWidth,
    };
  };

  if (anchor) {
    const centerY = (anchor.top + anchor.bottom) / 2;
    const roomRight = safe.width - VIEWPORT_MARGIN - anchor.right - ANCHOR_GAP;
    const roomLeft = anchor.left - ANCHOR_GAP - VIEWPORT_MARGIN;
    const sides = roomRight >= roomLeft ? (['right', 'left'] as const) : (['left', 'right'] as const);
    const fits = sides.map((side) => ({ side, fit: fitInto(side === 'right' ? roomRight : roomLeft, preferred, chrome) }));
    const full = fits.find(({ fit }) => fit && fit.imageWidth === preferred && fit.textWidth === chrome.textWidth);
    const chosen = full ?? fits.find(({ fit }) => fit != null);
    if (chosen?.fit) {
      const { imageWidth, textWidth } = chosen.fit;
      const width = imageWidth + chrome.x + textWidth;
      const left = chosen.side === 'right' ? anchor.right + ANCHOR_GAP : anchor.left - ANCHOR_GAP - width;
      return finish(left, centerY, imageWidth, textWidth);
    }
  }

  const fit = fitInto(safe.width - 2 * VIEWPORT_MARGIN, preferred, chrome)
    ?? { imageWidth: Math.max(0, Math.floor(safe.width - 2 * VIEWPORT_MARGIN - chrome.x)), textWidth: 0 };
  const width = fit.imageWidth + chrome.x + fit.textWidth;
  return finish((safe.width - width) / 2, safe.height / 2, fit.imageWidth, fit.textWidth);
}
