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

/** `sacrificeCost` also carries these other costs, in the server's words: "untapped Elf", "card to discard: ...", "cards to exile: ...". */
const NOT_A_SACRIFICE = /^(?:untapped |cards? to )/;

/**
 * Whether tapping the card uses this ability: its cost taps the card, or is only a sacrifice (Ashnod's Altar, Gold).
 * Any other ability (life, mana, loyalty, {Q}) is the player's to pick by itself.
 */
export function usedByTap(
  ability: Pick<ServerTapOption, 'taps' | 'untaps' | 'sacrificesSelf' | 'sacrificeCost' | 'manaCost' | 'lifeCost'>,
): boolean {
  return ability.taps || (!ability.untaps && ability.manaCost === '' && ability.lifeCost === 0
    && (ability.sacrificeCost ? !NOT_A_SACRIFICE.test(ability.sacrificeCost) : ability.sacrificesSelf));
}

/** What a tap that names no ability may run, and the abilities it must leave alone. */
export interface ServerPlainTap {
  used: readonly ServerTapOption[];
  apart: readonly ServerTapOption[];
  /**
   * The ability to name, when there is something to leave alone and only one can run: a tap that names none would have the
   * server run another one in its place.
   */
  only?: ServerTapOption;
}

/** Costs no mana and sacrifices nothing: what a tap means when the card has such an ability. */
const isFree = (option: ServerTapOption) => option.manaCost === '' && !option.sacrificesSelf && option.sacrificeCost === '';

/**
 * `paidApart`: the pop-out lists the abilities that cost mana, with their cost, so a tap leaves them alone when the card has
 * a free one. A card with only paid ones (a Signet) still taps for them.
 */
export function serverPlainTap(summary: ServerInfo_CardMana, paidApart: boolean): ServerPlainTap {
  const options = serverTapOptions(summary);
  const tapping = options.filter(usedByTap);
  const free = tapping.filter(isFree);
  const used = paidApart && free.length > 0 ? tapping.filter((option) => option.manaCost === '') : tapping;
  const apart = options.filter((option) => !used.includes(option));
  const meant = free.length > 0 ? free : used;
  const runnable = meant.filter((option) => option.refusal === ServerInfo_CardMana_Refusal.NONE);
  // None can run: the server says why for the first.
  const only = apart.length > 0 && runnable.length <= 1 ? runnable[0] ?? meant[0] : undefined;
  return { used, apart, ...(only ? { only } : {}) };
}

/** Whether the abilities that cost mana are a choice of their own: beside a free one, or several of them. */
export function serverListsPaidMana(summary: ServerInfo_CardMana): boolean {
  const tapping = serverTapOptions(summary).filter(usedByTap);
  const paid = tapping.filter((option) => option.manaCost !== '');
  return paid.length > 1 || (paid.length > 0 && tapping.some(isFree));
}

/** Whether every tap-usable ability of the card costs mana of its own (a Signet): such a card taps after free sources. */
export function serverTapsOnlyForMana(summary: ServerInfo_CardMana): boolean {
  const tapAbilities = summary.abilities.filter(usedByTap);
  return tapAbilities.length > 0 && tapAbilities.every((ability) => ability.manaCost !== '');
}
