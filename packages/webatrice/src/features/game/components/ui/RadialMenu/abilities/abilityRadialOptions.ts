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
 * A mana ability that costs mana and nothing else but the tap (`RW T`, a filter land; `1 T`). An {X} cost is left out:
 * a tap for mana has no X.
 */
export function isPaidManaAbility(a: CardAbility): boolean {
  const cost = a.cost.split(/\s+/).filter((tok) => tok !== '' && tok !== 'T');
  return a.isManaAbility && cost.length > 0 && cost.every((tok) => tok !== 'X' && tok !== 'Q' && !tok.includes('<'));
}

/** Which mana abilities are listed as chips, because the mana arc does not offer them. */
export interface ListedManaAbilities {
  /** Those with a sacrifice in the cost. */
  sacrifice?: boolean;
  /** Those that cost mana, on a card where they are a choice of their own (`useLandTapMana().listsPaidMana`). */
  paid?: boolean;
}

/** The abilities a permanent can have activated from the battlefield. Plain mana abilities stay on the arc. */
export function listedAbilities(abilities: readonly CardAbility[], mana: ListedManaAbilities = {}): CardAbility[] {
  return abilitiesForZone(abilities, 'table').filter((a) => !a.isCycling
    && (!a.isManaAbility || (!!mana.sacrifice && isSacrificeManaAbility(a)) || (!!mana.paid && isPaidManaAbility(a))));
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
  mana: ListedManaAbilities = {},
  cardTapped = false,
  cardName?: string,
): AbilityRadialOption[] {
  return listedAbilities(abilities, mana).map((ability) => {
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
      // The server refuses a mana ability on activateAbility ("tap it for mana instead"), but the ones listed here
      // commit through tapForMana, which it does run: those chips stay enabled.
      // A sacrifice cost alone is payable on a tapped card; with a {T} in the cost it is not, as on the mana arc.
      ...(ability.automated || (ability.isManaAbility && !(cardTapped && abilityCostRequiresTap(ability.cost)))
        ? {}
        : { disabled: true, ...(ability.reason ? { disabledReason: costTextInWords(ability.reason, t, cardName) } : {}) }),
    };
  });
}
