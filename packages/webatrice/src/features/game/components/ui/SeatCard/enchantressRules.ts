import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import type { WubrgColor } from './manaIndicators';
import { landStaticsOf } from './landStatics';
import { isLandCard } from './sagaEffects';
import { clientRuleFor } from './clientCardRules';

export type EnchantressAbilityId = 'utopia_sprawl_setup';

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
  'utopia sprawl': [{ id: 'utopia_sprawl_setup' }],
};

export function enchantressAbilitiesForCard(cardName: string): readonly EnchantressAbilityDescriptor[] {
  const table = BATTLEFIELD_PAYOFF_ABILITIES[cardName.toLowerCase()] ?? [];
  return table.filter((d) => clientRuleFor(cardName, d.id, d));
}

/**
 * Face-up Forests you control eligible to be enchanted by Utopia Sprawl
 * (includes Forest duals/shocks/triomes, plus all lands while a permanent of
 * yours makes them Forests in addition to their other types).
 */
export function eligibleForestTargets(
  ownBattlefield: readonly BattlefieldCardViewModel[],
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): BattlefieldCardViewModel[] {
  const allLandsAreForests = ownBattlefield.some((c) => {
    const types = c.faceDown ? undefined : landStaticsOf(cardMetaByName.get(c.name)?.text).types;
    return !!types && types.additive && (types.scope === 'every' || types.scope === 'own') && types.colors.includes('G');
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
