import type { TFunction } from 'i18next';

import type { CardAbility } from '@autotrice/sockatrice';

import { abilitiesForZone } from '../../../context-menus/SeatCardMenus/useCardSupportAbilities';
import { formatAbilityCost } from '../../PlayerBoard/useTapActivatedAbility';
import type { RadialOption } from '../radialMenu.types';

/** A chip for one activated ability, carrying the server's entry so a commit sends the same command as the context menu. */
export interface AbilityRadialOption extends RadialOption {
  ability: CardAbility;
}

/** The non-mana abilities a permanent can have activated from the battlefield (mana abilities stay on the arc). */
export function listedAbilities(abilities: readonly CardAbility[]): CardAbility[] {
  return abilitiesForZone(abilities, 'table').filter((a) => !a.isManaAbility && !a.isCycling);
}

/**
 * One text chip per ability, labelled with its cost and its full text (never shortened). An ability the server cannot
 * run is disabled and shows its reason, when it gives one.
 */
export function abilityRadialOptions(abilities: readonly CardAbility[], t: TFunction): AbilityRadialOption[] {
  return listedAbilities(abilities).map((ability) => {
    const text = ability.text || ability.cost || String(ability.index);
    const cost = formatAbilityCost(ability.cost);
    return {
      id: `ability:${ability.abilityKey}:${ability.index}`,
      label: cost && ability.text ? t('AbilityRadial.chip', { cost, text }) : text,
      icon: null,
      chip: true,
      ability,
      ...(ability.automated ? {} : { disabled: true, ...(ability.reason ? { disabledReason: ability.reason } : {}) }),
    };
  });
}
