import {
  PackBuilder, boosterKindFor, type OpenedCard, type Rng, type SealedCard, type SetPool, type Weights, weightedRarity,
} from './collation';

/** The kinds of cards a Commander pack slot draws. */
export type CommanderPackSlotRole =
  | 'common'
  | 'uncommon'
  | 'rareMythic'
  | 'legend'
  | 'background'
  /** A plain creature for sets with no legendary creature: the format lets it be the commander. */
  | 'commanderCreature'
  | 'foil'
  | 'basic';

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

/** A legend pool this big supports two legend slots in a pack. */
const LEGENDS_FOR_TWO_SLOTS = 10;

/** Legendary creatures in the pool: the legend slot guarantees every player can find a commander. */
function legendaryCreatures(pool: SetPool): SealedCard[] {
  return [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic].filter(
    (card) => /\bLegendary\b/.test(card.typeLine ?? '') && /\bCreature\b/.test(card.typeLine ?? ''),
  );
}

/** Backgrounds pair with the commanders that choose one, as in Baldur's Gate packs. */
function backgroundCards(pool: SetPool): SealedCard[] {
  return [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic].filter(
    (card) => /\bBackground\b/.test(card.typeLine ?? ''),
  );
}

/** Every creature in the pool. */
function creatures(pool: SetPool): SealedCard[] {
  return [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic].filter(
    (card) => /\bCreature\b/.test(card.typeLine ?? ''),
  );
}

/**
 * The creature a set without legendary creatures offers as commander: a rare or mythic creature when
 * it has one, else any creature.
 */
function commanderCandidates(pool: SetPool): SealedCard[] {
  const all = creatures(pool);
  const best = all.filter((card) => card.rarity === 'rare' || card.rarity === 'mythic');
  return best.length > 0 ? best : all;
}

/**
 * The recipe a 20-card Commander booster fills. Used by the 3-pack Commander Draft and 6-pack
 * Commander Sealed rule sets; 100-card community sealed and the Commander Box League open regular
 * packs instead.
 *
 * Seeding: a set with Backgrounds gets one legend and one Background (a common pays for the pair);
 * otherwise a set with a big legend pool gets two legends, a smaller one gets one, and a pool with
 * no legendary creature gets an extra uncommon. Always 20 cards.
 */
export function commanderPackRecipe({ setCode, pool }: Omit<CommanderPackContext, 'rng'>): CommanderPackRecipe {
  const legends = legendaryCreatures(pool).length;
  const common: CommanderPackSlot = { role: 'common', count: 13 };
  const slots: CommanderPackSlot[] = [common, { role: 'uncommon', count: 3 }, { role: 'rareMythic', count: 1 }];
  if (legends > 0 && backgroundCards(pool).length > 0) {
    common.count -= 1;
    slots.push({ role: 'legend', count: 1 }, { role: 'background', count: 1 });
  } else if (legends >= LEGENDS_FOR_TWO_SLOTS) {
    common.count -= 1;
    slots.push({ role: 'legend', count: 2 });
  } else if (legends > 0) {
    slots.push({ role: 'legend', count: 1 });
  } else if (creatures(pool).length > 0) {
    // No legendary creature in the set: the format lets a plain creature be the commander.
    slots.push({ role: 'commanderCreature', count: 1 });
  } else {
    slots.push({ role: 'uncommon', count: 1 });
  }
  slots.push({ role: 'foil', count: 1 }, { role: 'basic', count: 1 });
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
        for (let i = 0; i < slot.count; i++) {
          pack.addCard(legendaryCreatures(pool));
        }
        break;
      case 'background':
        pack.addCard(backgroundCards(pool));
        break;
      case 'commanderCreature':
        pack.addCard(commanderCandidates(pool));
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
