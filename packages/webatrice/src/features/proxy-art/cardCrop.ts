import { PROXY_ART_HEIGHT, PROXY_ART_WIDTH } from '@autotrice/sockatrice';
import type { Rect, Size } from '@app/utils';

/**
 * Which part of a picture goes on the card, in numbers relative to the picture, so that the same crop fits every
 * picture of the same size. All functions here take the picture's size as it is seen before turning it.
 */
export interface CardCrop {
  /** Quarter turns to the right. */
  turns: number;
  /** The middle of the card on the turned picture, from 0 to 1. */
  x: number;
  y: number;
  /** 1: the picture just covers the card. Below 1 it leaves borders. */
  zoom: number;
  /** The whole picture was asked for, so borders are allowed. */
  whole: boolean;
}

export const MAX_ZOOM = 8;

/** Fills the card from the middle of the picture. */
export const FILL_CROP: CardCrop = { turns: 0, x: 0.5, y: 0.5, zoom: 1, whole: false };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const turnedSize = ({ width, height }: Size, turns: number): Size =>
  (turns % 2 === 0 ? { width, height } : { width: height, height: width });

/** The card's size in picture pixels when the picture just covers it. */
function coverSize(turned: Size): Size {
  const width = Math.min(turned.width, turned.height * (PROXY_ART_WIDTH / PROXY_ART_HEIGHT));
  return { width, height: width * (PROXY_ART_HEIGHT / PROXY_ART_WIDTH) };
}

export function minZoom(picture: Size, { turns, whole }: Pick<CardCrop, 'turns' | 'whole'>): number {
  if (!whole) {
    return 1;
  }
  const turned = turnedSize(picture, turns);
  const cover = coverSize(turned);
  return Math.min(cover.width / turned.width, cover.height / turned.height);
}

/** The card's frame on the turned picture, in picture pixels. It reaches past the picture where there are borders. */
export function cropRect(picture: Size, crop: CardCrop): Rect {
  const turned = turnedSize(picture, crop.turns);
  const cover = coverSize(turned);
  const width = cover.width / crop.zoom;
  const height = cover.height / crop.zoom;
  return { x: crop.x * turned.width - width / 2, y: crop.y * turned.height - height / 2, width, height };
}

/** The same frame on the picture as it is before turning. */
export function unturnedRect(picture: Size, crop: CardCrop): Rect {
  const { x, y, width, height } = cropRect(picture, crop);
  switch (crop.turns % 4) {
    case 1:
      return { x: y, y: picture.height - x - width, width: height, height: width };
    case 2:
      return { x: picture.width - x - width, y: picture.height - y - height, width, height };
    case 3:
      return { x: picture.width - y - height, y: x, width: height, height: width };
    default:
      return { x, y, width, height };
  }
}

/** Keeps the frame on the picture; where the picture is narrower than the frame it stays in the middle. */
function withinLimits(picture: Size, crop: CardCrop): CardCrop {
  const zoom = clamp(crop.zoom, minZoom(picture, crop), MAX_ZOOM);
  const turned = turnedSize(picture, crop.turns);
  const frame = cropRect(picture, { ...crop, zoom });
  const along = (middle: number, size: number, full: number) => (
    size >= full ? 0.5 : clamp(middle, size / 2 / full, 1 - size / 2 / full)
  );
  return { ...crop, zoom, x: along(crop.x, frame.width, turned.width), y: along(crop.y, frame.height, turned.height) };
}

/** Moves the picture under the card; `dx` and `dy` are parts of the card's width and height. */
export function moveCrop(picture: Size, crop: CardCrop, dx: number, dy: number): CardCrop {
  const turned = turnedSize(picture, crop.turns);
  const frame = cropRect(picture, crop);
  return withinLimits(picture, {
    ...crop,
    x: crop.x - (dx * frame.width) / turned.width,
    y: crop.y - (dy * frame.height) / turned.height,
  });
}

/** Zooms and keeps what is at `at` in place; `at` is a point on the card, from 0 to 1. */
export function zoomCrop(picture: Size, crop: CardCrop, zoom: number, at = { x: 0.5, y: 0.5 }): CardCrop {
  const turned = turnedSize(picture, crop.turns);
  const next = clamp(zoom, minZoom(picture, crop), MAX_ZOOM);
  const before = cropRect(picture, crop);
  const after = cropRect(picture, { ...crop, zoom: next });
  return withinLimits(picture, {
    ...crop,
    zoom: next,
    x: crop.x + ((at.x - 0.5) * (before.width - after.width)) / turned.width,
    y: crop.y + ((at.y - 0.5) * (before.height - after.height)) / turned.height,
  });
}

/** Turns the picture a quarter to the right around the middle of the card. */
export function turnCrop(picture: Size, crop: CardCrop): CardCrop {
  const turned = { ...crop, turns: (crop.turns + 1) % 4, x: 1 - crop.y, y: crop.x };
  // Zoomed all the way out stays that way, though the limit differs between upright and sideways.
  const zoom = crop.zoom <= minZoom(picture, crop) ? minZoom(picture, turned) : crop.zoom;
  return withinLimits(picture, { ...turned, zoom });
}

/** Shows all of the picture, with borders where its shape differs from the card's. */
export function wholeCrop(picture: Size, turns: number): CardCrop {
  return { turns, x: 0.5, y: 0.5, zoom: minZoom(picture, { turns, whole: true }), whole: true };
}

/** The crop has fewer pixels than the card needs. Half a pixel is rounding. */
export function looksBlurry(picture: Size, crop: CardCrop): boolean {
  return cropRect(picture, crop).width < PROXY_ART_WIDTH - 0.5;
}
