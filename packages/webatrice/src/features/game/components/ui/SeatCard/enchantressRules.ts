import type { BattlefieldCardViewModel, PlayerCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import type { WubrgColor } from './manaIndicators';
import {
  isEnchantmentCard,
  isLandCard,
  isSagaTypeLine,
  manaValueOf,
} from './sagaEffects';
import { loreCounterValue } from './sagaRules';
import { clientRuleFor } from './clientCardRules';

export type EnchantressAbilityId =
  | 'tom_bombadil_cascade'
  | 'smothering_tithe_treasure'
  | 'eivor_combat_damage'
  | 'terra_trance'
  | 'utopia_sprawl_setup';

export const WUBRG_COLOR_NAME: Readonly<Record<WubrgColor, string>> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
};

export type ReanimationSpellKind = 'replenish' | 'resurgent_belief' | 'dance_of_the_manse';

export interface EnchantressAbilityDescriptor {
  id: EnchantressAbilityId;
  requiresUntapped?: boolean;
}

const BATTLEFIELD_PAYOFF_ABILITIES: Readonly<Record<string, readonly EnchantressAbilityDescriptor[]>> = {
  'tom bombadil': [{ id: 'tom_bombadil_cascade' }],
  'smothering tithe': [{ id: 'smothering_tithe_treasure' }],
  'eivor, wolf-kissed': [{ id: 'eivor_combat_damage' }],
  'terra, magical adept': [{ id: 'terra_trance', requiresUntapped: true }],
  'utopia sprawl': [{ id: 'utopia_sprawl_setup' }],
};

export function enchantressAbilitiesForCard(cardName: string): readonly EnchantressAbilityDescriptor[] {
  const table = BATTLEFIELD_PAYOFF_ABILITIES[cardName.toLowerCase()] ?? [];
  return table.filter((d) => clientRuleFor(cardName, d.id, d));
}

export function reanimationSpellKindForCard(cardName: string): ReanimationSpellKind | null {
  const lower = cardName.toLowerCase();
  let kind: ReanimationSpellKind | null = null;
  if (lower === 'replenish') {
    kind = 'replenish';
  } else if (lower === 'resurgent belief') {
    kind = 'resurgent_belief';
  } else if (lower === 'dance of the manse') {
    kind = 'dance_of_the_manse';
  }
  return clientRuleFor(cardName, kind ?? 'reanimation_spell', kind) ?? null;
}

export function isAuraCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  if (!meta) {
    return false;
  }
  const tl = meta.faces?.find((f) => f.name.toLowerCase() === cardName.toLowerCase())?.typeLine ?? meta.typeLine;
  return /\bAura\b/i.test(tl);
}

export function isArtifactCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  if (!meta) {
    return false;
  }
  const tl = meta.faces?.find((f) => f.name.toLowerCase() === cardName.toLowerCase())?.typeLine ?? meta.typeLine;
  return /\bArtifact\b/i.test(tl);
}

/**
 * Total lore counters across all face-up Sagas you control (Tom Bombadil gains
 * hexproof and indestructible at 4 or more).
 */
export function totalSagaLoreCounters(
  ownBattlefield: readonly BattlefieldCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): number {
  let total = 0;
  for (const c of ownBattlefield) {
    if (
      !c.faceDown
      && (isSagaTypeLine(c.name, cardMetaByName.get(c.name)) || /\bSaga\b/i.test(c.annotation ?? ''))
    ) {
      total += loreCounterValue(c);
    }
  }
  return total;
}

export function isTomBombadilProtected(
  ownBattlefield: readonly BattlefieldCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): boolean {
  return totalSagaLoreCounters(ownBattlefield, cardMetaByName) >= 4;
}

/**
 * Find the first Saga card from the top (index 0) of a dumped library for Tom Bombadil's cascade.
 */
export function findFirstLibrarySaga(
  revealedLibraryCards: readonly PlayerCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): { index: number; card: PlayerCardViewModel } | null {
  for (let i = 0; i < revealedLibraryCards.length; i++) {
    const c = revealedLibraryCards[i];
    if (isSagaTypeLine(c.name, cardMetaByName.get(c.name))) {
      return { index: i, card: c };
    }
  }
  return null;
}

/**
 * Cards in your graveyard eligible for Replenish / Resurgent Belief (all enchantments).
 */
export function eligibleReplenishCards(
  graveyardCards: readonly PlayerCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): PlayerCardViewModel[] {
  return graveyardCards.filter((c) => isEnchantmentCard(c.name, cardMetaByName.get(c.name)));
}

/**
 * Cards in your graveyard eligible for Dance of the Manse (artifacts and non-Aura enchantments with MV <= X).
 */
export function eligibleDanceOfTheManseCards(
  graveyardCards: readonly PlayerCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
  x: number,
): PlayerCardViewModel[] {
  return graveyardCards.filter((c) => {
    const meta = cardMetaByName.get(c.name);
    const validType = isArtifactCard(c.name, meta)
      || (isEnchantmentCard(c.name, meta) && !isAuraCard(c.name, meta));
    if (!validType) {
      return false;
    }
    return manaValueOf(meta) <= x;
  });
}

/**
 * Partition newly milled cards for Eivor, Wolf-Kissed into Sagas and Lands.
 */
export function partitionEivorMilledCards(
  graveyardCards: readonly PlayerCardViewModel[],
  excludeIds: ReadonlySet<string>,
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): { sagas: PlayerCardViewModel[]; lands: PlayerCardViewModel[] } {
  const fresh = graveyardCards.filter((c) => !excludeIds.has(c.id));
  return {
    sagas: fresh.filter((c) => isSagaTypeLine(c.name, cardMetaByName.get(c.name))),
    lands: fresh.filter((c) => isLandCard(c.name, cardMetaByName.get(c.name))),
  };
}

/**
 * Face-up Forests you control eligible to be enchanted by Utopia Sprawl
 * (includes Forest duals/shocks/triomes, plus all lands when Yavimaya or
 * Dryad of the Ilysian Grove / Prismatic Omen is on board).
 */
export function eligibleForestTargets(
  ownBattlefield: readonly BattlefieldCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): BattlefieldCardViewModel[] {
  const allLandsAreForests = ownBattlefield.some((c) => {
    if (c.faceDown) {
      return false;
    }
    const lower = c.name.toLowerCase();
    return (
      lower === 'yavimaya, cradle of growth'
      || lower === 'dryad of the ilysian grove'
      || lower === 'prismatic omen'
    );
  });

  return ownBattlefield.filter((c) => {
    if (c.faceDown) {
      return false;
    }
    const meta = cardMetaByName.get(c.name);
    if (allLandsAreForests && isLandCard(c.name, meta)) {
      return true;
    }
    const tl = meta?.faces?.find((f) => f.name.toLowerCase() === c.name.toLowerCase())?.typeLine ?? meta?.typeLine ?? '';
    return /\bForest\b/i.test(tl) || c.name.toLowerCase() === 'forest';
  });
}

export const ESPER_TERRA_TRANSFORM = {
  name: 'Esper Terra',
  pt: '6/6',
  color: 'm',
  annotation: 'Legendary Enchantment Creature — Saga Wizard. Flying.',
} as const;
