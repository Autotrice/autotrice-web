import {
  isLandCard,
  type ManaColorCode,
} from '../SeatCard/manaIndicators';
import { castableFaceNames } from '../../context-menus/CardContextMenu/castFaces';
import type { SeatCardMeta } from './useSeatCardMetadata';

export type ManaPoolKey = ManaColorCode;

export interface ManaPool {
  W: number;
  U: number;
  B: number;
  R: number;
  G: number;
  C: number;
}

export const MANA_POOL_KEYS: readonly ManaPoolKey[] = ['W', 'U', 'B', 'R', 'G', 'C'];

export const EMPTY_MANA_POOL: ManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

export function totalMana(pool: ManaPool): number {
  return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
}

export function clonePool(pool: ManaPool): ManaPool {
  return { W: pool.W, U: pool.U, B: pool.B, R: pool.R, G: pool.G, C: pool.C };
}

export interface CastableFaceCost {
  /** Human-readable label for split / adventure / modal DFC choices. */
  label: string;
  manaCost: string;
  isLand: boolean;
}

/**
 * Resolve castable face(s) for a card moving from hand / command zone.
 * - Normal cards & transform DFCs return a single entry for the active/front face.
 * - Split / Adventure / Modal DFC cards return each distinct half/face so the player can
 *   choose which half to pay for (or play the land face for free on MDFCs).
 */
export function extractCastableCosts(cardName: string, meta: SeatCardMeta | undefined): CastableFaceCost[] {
  if (!meta) {
    return [];
  }
  const faces = meta.faces;
  if (faces && faces.length >= 2) {
    const lower = cardName.trim().toLowerCase();
    const front = faces[0];
    const back = faces[1];
    const frontLand = /\bLand\b/i.test(front.typeLine ?? '');
    const backLand = /\bLand\b/i.test(back.typeLine ?? '');
    const frontCost = (front.manaCost ?? '').trim();
    const backCost = (back.manaCost ?? '').trim();

    // Transform / meld / flip layouts only cast or play the front face; layout-less metadata keeps the heuristic.
    const frontOnly = !!meta.layout && castableFaceNames(meta).length === 0;

    // Exact match to the back face name (e.g. already flipped / named specifically), unless the layout is front-only.
    if (!frontOnly && back.name && back.name.trim().toLowerCase() === lower) {
      return [{ label: back.name, manaCost: backCost, isLand: backLand }];
    }

    // Split / Adventure / MDFC where the second face is also castable or playable as a land.
    if (!frontOnly && (backCost || backLand)) {
      return [
        { label: front.name || cardName, manaCost: frontCost, isLand: frontLand },
        { label: back.name || cardName, manaCost: backCost, isLand: backLand },
      ];
    }

    // Transform DFC (front has cost, back has none and isn't a land).
    return [{ label: front.name || cardName, manaCost: frontCost || (meta.manaCost ?? '').trim(), isLand: frontLand }];
  }

  const land = isLandCard(cardName, meta);
  const rawCost = (meta.manaCost ?? '').trim();
  if (!land && rawCost.includes('//')) {
    const halves = rawCost.split('//').map((h) => h.trim()).filter(Boolean);
    if (halves.length >= 2) {
      const nameParts = cardName.split('//').map((n) => n.trim());
      return halves.map((cost, idx) => ({
        label: nameParts[idx] || `${cardName} (${idx + 1})`,
        manaCost: cost,
        isLand: false,
      }));
    }
  }
  return [{ label: cardName, manaCost: rawCost, isLand: land }];
}
