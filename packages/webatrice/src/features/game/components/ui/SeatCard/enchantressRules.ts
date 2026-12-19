import type { BattlefieldCardViewModel, PlayerCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import type { WubrgColor } from './manaIndicators';
import { isLandCard, isSagaTypeLine } from './sagaEffects';
import { clientRuleFor } from './clientCardRules';

export type EnchantressAbilityId = 'eivor_combat_damage' | 'utopia_sprawl_setup';

export const WUBRG_COLOR_NAME: Readonly<Record<WubrgColor, string>> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
};

export interface EnchantressAbilityDescriptor {
  id: EnchantressAbilityId;
}

const BATTLEFIELD_PAYOFF_ABILITIES: Readonly<Record<string, readonly EnchantressAbilityDescriptor[]>> = {
  'eivor, wolf-kissed': [{ id: 'eivor_combat_damage' }],
  'utopia sprawl': [{ id: 'utopia_sprawl_setup' }],
};

export function enchantressAbilitiesForCard(cardName: string): readonly EnchantressAbilityDescriptor[] {
  const table = BATTLEFIELD_PAYOFF_ABILITIES[cardName.toLowerCase()] ?? [];
  return table.filter((d) => clientRuleFor(cardName, d.id, d));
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
