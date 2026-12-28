import type { TFunction } from 'i18next';
import { createElement } from 'react';

import type { CardAbility } from '@autotrice/sockatrice';

import { ManaSymbols, SymbolText } from '@app/components';
import { abilityEffectInWords, costTextInWords, formatAbilityCost } from '@app/utils';

import { abilitiesForZone } from '../../../context-menus/SeatCardMenus/useCardSupportAbilities';
import { abilityCostRequiresTap, abilityHasNonTapCost } from '../../PlayerBoard/useTapActivatedAbility';
import type { RadialOption } from '../radialMenu.types';

/** A chip for one activated ability, carrying the server's entry so a commit sends the same command as the context menu. */
export interface AbilityRadialOption extends RadialOption {
  ability: CardAbility;
}

/**
 * A mana ability whose cost sacrifices something (`Sac<1/Creature>`, Ashnod's Altar, Treasure). The mana arc only offers
 * a tap for mana and declines these, so they are listed as ability chips instead of being left with nothing.
 */
export function isSacrificeManaAbility(a: CardAbility): boolean {
  return a.isManaAbility && abilityHasNonTapCost(a.cost) && a.cost.split(/\s+/).some((tok) => tok.startsWith('Sac<'));
}

/**
 * The abilities a permanent can have activated from the battlefield. Plain mana abilities stay on the arc; a mana
 * ability with a sacrifice cost is listed here, because the arc does not offer it.
 */
export function listedAbilities(abilities: readonly CardAbility[], withSacrificeMana = false): CardAbility[] {
  return abilitiesForZone(abilities, 'table')
    .filter((a) => (!a.isManaAbility || (withSacrificeMana && isSacrificeManaAbility(a))) && !a.isCycling);
}

/**
 * One text chip per ability, labelled with its cost and its full text (never shortened). A cost made only of symbols
 * is drawn as symbols before the text; any other cost stays in the text. An ability the server cannot run is disabled
 * and shows its reason, when it gives one.
 */
const SYMBOLS_ONLY = /^(?:\{[^}]+\})+$/;

export function abilityRadialOptions(
  abilities: readonly CardAbility[],
  t: TFunction,
  withSacrificeMana = false,
  cardTapped = false,
  cardName?: string,
): AbilityRadialOption[] {
  return listedAbilities(abilities, withSacrificeMana).map((ability) => {
    const cost = formatAbilityCost(ability.cost, t, cardName);
    const text = abilityEffectInWords(ability, t, cardName) || cost || String(ability.index);
    const label = cost && ability.text ? t('AbilityRadial.chip', { cost, text }) : text;
    const symbolCost = !!ability.text && SYMBOLS_ONLY.test(cost);
    return {
      id: `ability:${ability.abilityKey}:${ability.index}`,
      label,
      icon: symbolCost ? createElement(ManaSymbols, { cost, size: 16 }) : null,
      text: createElement(SymbolText, { text: symbolCost ? text : label, size: 13 }),
      chip: true,
      ability,
      // The server refuses a mana ability on activateAbility ("tap it for mana instead"), but a sacrifice one commits
      // through tapForMana, which it does run: that chip stays enabled.
      // A sacrifice cost alone is payable on a tapped card; with a {T} in the cost it is not, as on the mana arc.
      ...(ability.automated || (isSacrificeManaAbility(ability) && !(cardTapped && abilityCostRequiresTap(ability.cost)))
        ? {}
        : { disabled: true, ...(ability.reason ? { disabledReason: costTextInWords(ability.reason, t, cardName) } : {}) }),
    };
  });
}
