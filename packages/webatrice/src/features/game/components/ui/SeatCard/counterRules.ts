import { applyPTDelta } from '../../context-menus/CardContextMenu/cardAttributeEdits';
import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { withBasicLandType } from './basicLandTypes';
import { LORE_COUNTER_ID } from './sagaRules';
import { clientRuleFor } from './clientCardRules';

/** Card counter slot B (id 1) stores +1/+1 counters (also reflected in card P/T). */
export const PLUS_ONE_COUNTER_ID = 1;
/** Card counter slot C (id 2) stores Charge counters (e.g. Power Conduit). */
export const CHARGE_COUNTER_ID = 2;

const CANONICAL_COUNTER_LABELS: Readonly<Record<number, string>> = {
  100: '+1/+1',
  101: '-1/-1',
  102: 'Loyalty',
  103: 'Lore',
  104: 'Defense',
  105: 'Charge',
  106: 'Shield',
  107: 'Stun',
  108: 'Oil',
  109: 'Time',
  110: 'Finality',
};

export interface CardCounterEntry {
  id: number;
  value: number;
  counterType?: string;
}

export type CounterAbilityId = 'scholar_search';

export interface CounterAbilityDescriptor {
  id: CounterAbilityId;
  requiresUntapped?: boolean;
}

export type CounterSpellKind = 'ripples_of_potential';

const BATTLEFIELD_ABILITIES: Readonly<Record<string, readonly CounterAbilityDescriptor[]>> = {
  'scholar of new horizons': [{ id: 'scholar_search', requiresUntapped: true }],
};

export function counterAbilitiesForCard(cardName: string): readonly CounterAbilityDescriptor[] {
  const table = BATTLEFIELD_ABILITIES[cardName.toLowerCase()] ?? [];
  return table.filter((d) => clientRuleFor(cardName, d.id, d));
}

export function counterSpellKindForCard(cardName: string): CounterSpellKind | null {
  const kind = cardName.toLowerCase() === 'ripples of potential' ? 'ripples_of_potential' : null;
  return clientRuleFor(cardName, 'ripples_of_potential', kind) ?? null;
}

export function activeCountersOf(card: Pick<BattlefieldCardViewModel, 'counters'>): CardCounterEntry[] {
  return (card.counters ?? []).filter((c) => c.value > 0);
}

export function hasAnyCounter(card: Pick<BattlefieldCardViewModel, 'counters'>): boolean {
  return activeCountersOf(card).length > 0;
}

function formatNamedCounterType(counterType: string): string {
  const trimmed = counterType.trim();
  if (!trimmed) {
    return '';
  }
  if (/^[+-]/.test(trimmed)) {
    return trimmed;
  }
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

export function counterSlotShortName(counterId: number, counterType?: string): string {
  const named = counterType ? formatNamedCounterType(counterType) : '';
  if (named) {
    return named;
  }
  const canonical = CANONICAL_COUNTER_LABELS[counterId];
  if (canonical) {
    return canonical;
  }
  switch (counterId) {
    case LORE_COUNTER_ID:
      return 'Lore';
    case PLUS_ONE_COUNTER_ID:
      return '+1/+1';
    case CHARGE_COUNTER_ID:
      return 'Charge';
    default:
      return `#${counterId + 1}`;
  }
}

export function formatCardCounters(card: Pick<BattlefieldCardViewModel, 'counters'>): string {
  return activeCountersOf(card)
    .map((c) => `${counterSlotShortName(c.id, c.counterType)} ×${c.value}`)
    .join(', ');
}

function isFaceUpLand(
  card: { name: string; faceDown?: boolean },
  meta: SeatCardMeta | undefined,
): boolean {
  if (card.faceDown) {
    return false;
  }
  const tl = activeTypeLine(card.name, meta);
  return tl ? /\bLand\b/i.test(tl) : false;
}

/**
 * True when any single opponent controls strictly more lands than you.
 */
export function opponentControlsMoreLands(
  ownCards: readonly Pick<BattlefieldCardViewModel, 'name' | 'faceDown'>[],
  opponentCards: readonly { name: string; ownerPlayerId?: number; faceDown?: boolean }[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): boolean {
  let ownLands = 0;
  for (const c of ownCards) {
    if (isFaceUpLand(c, cardMetaByName.get(c.name))) {
      ownLands += 1;
    }
  }
  const byOpponent = new Map<number, number>();
  for (const c of opponentCards) {
    if (!isFaceUpLand(c, cardMetaByName.get(c.name))) {
      continue;
    }
    const owner = c.ownerPlayerId ?? -1;
    const count = (byOpponent.get(owner) ?? 0) + 1;
    if (count > ownLands) {
      return true;
    }
    byOpponent.set(owner, count);
  }
  return false;
}

function activeTypeLine(cardName: string, meta: SeatCardMeta | undefined): string {
  let typeLine = meta?.typeLine;
  if (meta?.faces && meta.faces.length > 0) {
    const lower = cardName.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched?.typeLine) {
      typeLine = matched.typeLine;
    }
  }
  return withBasicLandType(cardName, typeLine);
}

export function isCounterCreature(
  card: { name: string; pt?: string; faceDown?: boolean },
  meta: SeatCardMeta | undefined,
): boolean {
  if (card.faceDown) {
    return !!card.pt;
  }
  const tl = activeTypeLine(card.name, meta);
  return tl ? /\bCreature\b/i.test(tl) : !!card.pt;
}

export function computeCardPTAfterDelta(
  card: Pick<BattlefieldCardViewModel, 'name' | 'pt' | 'faceDown'>,
  meta: SeatCardMeta | undefined,
  deltaP: number,
  deltaT: number,
): string {
  const base = card.pt || (!card.faceDown ? meta?.pt : '') || '0/0';
  return applyPTDelta(base, deltaP, deltaT);
}

/**
 * Compute all counter + P/T updates for proliferating a chosen set of battlefield cards.
 */
export function computeProliferateUpdates(
  cards: readonly BattlefieldCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): {
  counterEntries: { cardId: number; counterId: number; value: number }[];
  ptEntries: { cardId: number; pt: string }[];
  affectedCardIds: string[];
} {
  const counterEntries: { cardId: number; counterId: number; value: number }[] = [];
  const ptEntries: { cardId: number; pt: string }[] = [];
  const affectedCardIds: string[] = [];

  for (const card of cards) {
    const active = activeCountersOf(card);
    const numericId = Number(card.id);
    if (active.length === 0 || !Number.isFinite(numericId)) {
      continue;
    }
    affectedCardIds.push(card.id);
    let hasPlusOne = false;
    for (const c of active) {
      counterEntries.push({ cardId: numericId, counterId: c.id, value: c.value + 1 });
      if (c.id === PLUS_ONE_COUNTER_ID) {
        hasPlusOne = true;
      }
    }
    if (hasPlusOne) {
      const meta = cardMetaByName.get(card.name);
      if (isCounterCreature(card, meta)) {
        ptEntries.push({
          cardId: numericId,
          pt: computeCardPTAfterDelta(card, meta, 1, 1),
        });
      }
    }
  }

  return { counterEntries, ptEntries, affectedCardIds };
}

export function appendCounterAnnotation(existing: string | undefined, note: string): string {
  const trimmed = (existing ?? '').trim();
  if (!trimmed) {
    return note;
  }
  if (trimmed.toLowerCase().includes(note.toLowerCase())) {
    return trimmed;
  }
  return `${trimmed}; ${note}`;
}
