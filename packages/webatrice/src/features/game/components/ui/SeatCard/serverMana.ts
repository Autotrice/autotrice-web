// The only code that reads the server's mana summary (ServerInfo_CardMana). A card that carries one is described by it
// alone; a card without one (manual game, hand, face down) keeps the client's reading of its text.
import { ServerInfo_CardMana_Refusal, type ServerInfo_CardMana } from '@autotrice/sockatrice/generated';

import { WUBRG_ORDER, type LandManaIndicator, type ManaColorCode } from './manaIndicators';

export interface ServerTapOption {
  /** Command_TapForMana's `ability_index`. */
  abilityIndex: number;
  /** Command_TapForMana's `ability_key`; '' = the printed ability at `abilityIndex`. */
  abilityKey: string;
  /** The mana letters, in the server's order, repeats included ('CC'). */
  produces: readonly ManaColorCode[];
  /** True: `amount` of one letter of `produces`. False: all of them, `amount` times. */
  choose: boolean;
  amount: number;
  /** `choose`: `amount` may be split among the letters. */
  combination: boolean;
  /** `choose`: the picks must all differ. */
  differentColors: boolean;
  /** The ability's own mana cost; '' = none. The server's summary ignores the pool. */
  manaCost: string;
  lifeCost: number;
  selfDamage: number;
  triggerDamage: number;
  sacrificesSelf: boolean;
  sacrificeCost: string;
  restriction: string;
  dynamic: boolean;
  /** The cost includes `{T}`. */
  taps: boolean;
  /** The cost includes `{Q}` (untap symbol; subject to summoning sickness like `{T}`). */
  untaps: boolean;
  refusal: ServerInfo_CardMana_Refusal;
}

export function serverManaIsAuthoritative<T extends { serverMana?: ServerInfo_CardMana }>(
  card: T,
): card is T & { serverMana: ServerInfo_CardMana } {
  return card.serverMana != null;
}

const LETTERS: readonly ManaColorCode[] = [...WUBRG_ORDER, 'C'];

function manaLetters(produces: string): ManaColorCode[] {
  return [...produces].filter((letter): letter is ManaColorCode => (LETTERS as readonly string[]).includes(letter));
}

export function serverTapOptions(summary: ServerInfo_CardMana): ServerTapOption[] {
  return summary.abilities.map((ability) => ({
    abilityIndex: ability.abilityIndex,
    abilityKey: ability.abilityKey,
    produces: manaLetters(ability.produces),
    choose: ability.choose,
    amount: ability.amount,
    combination: ability.combination,
    differentColors: ability.differentColors,
    manaCost: ability.manaCost,
    lifeCost: ability.lifeCost,
    selfDamage: ability.selfDamage,
    triggerDamage: ability.triggerDamage,
    sacrificesSelf: ability.sacrificesSelf,
    sacrificeCost: ability.sacrificeCost,
    restriction: ability.restriction,
    dynamic: ability.dynamic,
    taps: ability.taps,
    untaps: ability.untaps,
    refusal: ability.refusal,
  }));
}

/** Summoning sickness still shows what the card will make; every other refusal means it makes nothing now. */
function showsMana(option: ServerTapOption): boolean {
  return option.refusal === ServerInfo_CardMana_Refusal.NONE || option.refusal === ServerInfo_CardMana_Refusal.SUMMONING_SICK;
}

export function serverManaIndicator(summary: ServerInfo_CardMana): LandManaIndicator | null {
  const options = serverTapOptions(summary);
  if (options.length === 0) {
    return summary.unmodelled ? { colors: [], dynamic: true } : null;
  }
  const usable = options.filter(showsMana);
  const made = new Set(usable.flatMap((option) => option.produces));
  const coloured = WUBRG_ORDER.filter((color) => made.has(color));
  const colors: ManaColorCode[] = made.has('C') ? [...coloured, 'C'] : coloured;
  const amount = Math.max(0, ...usable.map((option) => option.amount * (option.choose ? 1 : option.produces.length)));
  const dynamic = options.some((option) => option.dynamic) || colors.length === 0;
  return {
    colors,
    ...(dynamic ? { dynamic: true } : {}),
    ...(amount > 1 ? { amount } : {}),
  };
}

/** The ability a tap ran: the server names a granted one by key, a printed one by index. */
export function serverTapOption(
  summary: ServerInfo_CardMana,
  abilityIndex: number,
  abilityKey: string | undefined,
): ServerTapOption | undefined {
  return serverTapOptions(summary).find((option) => abilityKey
    ? option.abilityKey === abilityKey
    : option.abilityKey === '' && option.abilityIndex === abilityIndex);
}

/** Whether every tap-usable ability of the card costs mana of its own (a Signet): such a card taps after free sources. */
export function serverTapsOnlyForMana(summary: ServerInfo_CardMana): boolean {
  const tapAbilities = summary.abilities.filter((ability) => !(ability.untaps && !ability.taps));
  return tapAbilities.length > 0 && tapAbilities.every((ability) => ability.manaCost !== '');
}
