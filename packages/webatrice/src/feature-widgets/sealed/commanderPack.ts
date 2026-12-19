import {
  PackBuilder, boosterKindFor, type OpenedCard, type Rng, type SealedCard, type SetPool, type Weights, weightedRarity,
} from './collation';

/** The kinds of cards a Commander pack slot draws. */
export type CommanderPackSlotRole = 'common' | 'uncommon' | 'rareMythic' | 'legend' | 'foil' | 'basic';

export interface CommanderPackSlot {
  role: CommanderPackSlotRole;
  count: number;
}

/** What a 20-card Commander booster for one set holds, before any card is drawn. */
export interface CommanderPackRecipe {
  setCode: string;
  size: 20;
  slots: readonly CommanderPackSlot[];
}

export interface CommanderPackContext {
  setCode: string;
  pool: SetPool;
  rng: Rng;
  /** Release date when known, so the rare slot's mythic rate follows the booster era. */
  releasedAt?: string;
}

const FOIL: Weights = { common: 0.6, uncommon: 0.3, rare: 0.085, mythic: 0.015 };

/** Legendary creatures in the pool: the legend slot guarantees every player can find a commander. */
function legendaryCreatures(pool: SetPool): SealedCard[] {
  return [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic].filter(
    (card) => /\bLegendary\b/.test(card.typeLine ?? '') && /\bCreature\b/.test(card.typeLine ?? ''),
  );
}

/**
 * The recipe a 20-card Commander booster fills. Used by the 3-pack Commander Draft and 6-pack
 * Commander Sealed rule sets; 100-card community sealed and the Commander Box League open regular
 * packs instead. A pool with no legendary creature drops the legend slot for an extra uncommon.
 */
export function commanderPackRecipe({ setCode, pool }: Omit<CommanderPackContext, 'rng'>): CommanderPackRecipe {
  const slots: CommanderPackSlot[] = [
    { role: 'common', count: 13 },
    { role: 'uncommon', count: 3 },
    { role: 'rareMythic', count: 1 },
    legendaryCreatures(pool).length > 0 ? { role: 'legend', count: 1 } : { role: 'uncommon', count: 1 },
    { role: 'foil', count: 1 },
    { role: 'basic', count: 1 },
  ];
  return { setCode, size: 20, slots };
}

/**
 * A modified 20-card Commander booster for the 3-pack Commander Draft and 6-pack Commander Sealed
 * rule sets. Other limited formats open regular packs: use openPack(pool, kind, rng) for 100-card
 * community sealed and the box league's box contents. Deterministic for a given rng stream.
 */
export function openCommanderPack({ setCode, pool, rng, releasedAt }: CommanderPackContext): OpenedCard[] {
  const recipe = commanderPackRecipe({ setCode, pool, ...(releasedAt ? { releasedAt } : {}) });
  const pack = new PackBuilder(pool, rng);
  for (const slot of recipe.slots) {
    switch (slot.role) {
      case 'common':
        for (let i = 0; i < slot.count; i++) {
          pack.add('common');
        }
        break;
      case 'uncommon':
        for (let i = 0; i < slot.count; i++) {
          pack.add('uncommon');
        }
        break;
      case 'rareMythic':
        pack.addRareSlot(boosterKindFor(releasedAt));
        break;
      case 'legend':
        pack.addCard(legendaryCreatures(pool));
        break;
      case 'foil':
        for (let i = 0; i < slot.count; i++) {
          pack.add(weightedRarity(rng, FOIL), true);
        }
        break;
      case 'basic':
        pack.addBasic();
        break;
    }
  }
  return pack.cards;
}
