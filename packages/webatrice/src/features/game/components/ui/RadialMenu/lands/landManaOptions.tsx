import type { TFunction } from 'i18next';

import { ManaSymbol } from '@app/components';

import { isSameBoardCard } from '../../../../utils/boardCardKey';
import { cardMetaFor } from '../../../battlefield/Battlefield/tokenScriptMeta';
import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { LandManaPick } from '../../PlayerBoard/useLandTapMana';
import {
  hasSacrificeManaAbility,
  hasSelfSacrificeManaAbility,
  hasUnmodelledTapMana,
  landHasPlainMana,
  makesColorForFree,
  manaPickCost,
  mayHaveGrantedMana,
  metaWithoutPaidMana,
  resolveLandTapSideEffect,
  resolveTapManaEntries,
  type LandManaContext,
  type ManaPickCost,
  type ManaColorCode,
} from '../../SeatCard/manaIndicators';
import { shownFaceName } from '../../../context-menus/CardContextMenu/castFaces';
import type { RadialOption, RadialStep } from '../radialMenu.types';

/** What the lands provider reads besides the card. */
export interface LandManaRadialContext {
  /** The seat is the local player's and they may act (not a spectator, not a replay). */
  canAct: boolean;
  /** A mana choice is waiting in its pop-out: no menu until it is answered, so the two never stack. */
  manaChoicePending?: boolean;
  landManaContext: LandManaContext;
  /**
   * Abilities that cost mana are listed apart, with their cost (`useLandTapMana().paidManaApart`), so the colours here
   * are only those the card makes without them.
   */
  paidManaApart?: boolean;
  /**
   * The colours that would help pay the cost open in the pay-cost panel; options of other colours are dimmed. Null
   * when no panel is open, or when any colour helps (a generic part is still unpaid).
   */
  helpfulColors?: ReadonlySet<ManaColorCode> | null;
  t: TFunction;
}

/** An option of the lands provider: a colour from one of the card's mana abilities. */
export interface LandManaRadialOption extends RadialOption {
  pick: LandManaPick;
  /** Every colour it adds at once (a bounce land); absent when it adds only the picked ones. */
  makes?: readonly ManaColorCode[];
  /**
   * The follow-up this option still needs before it can tap (the second mana of a filter land, X of a storage land).
   * Absent when the option is the last answer. The pick of the last answer carries everything asked on the way.
   */
  next?: () => RadialStep;
  /** The caption of the step this option is first offered in, for options that are themselves a follow-up question. */
  stepCaption?: string;
}

/** X values past this many show as a column of chips (paged) instead of round options on the arc. */
const MAX_ROUND_X_VALUES = 9;

const ICON_SIZE = 30;

export function colorName(t: TFunction, color: ManaColorCode): string {
  switch (color) {
    case 'W': return t('PlayerInfoPanel.mana.W');
    case 'U': return t('PlayerInfoPanel.mana.U');
    case 'B': return t('PlayerInfoPanel.mana.B');
    case 'R': return t('PlayerInfoPanel.mana.R');
    case 'G': return t('PlayerInfoPanel.mana.G');
    case 'C': return t('PlayerInfoPanel.mana.C');
  }
}

export function pipRow(colors: readonly ManaColorCode[]) {
  return (
    <span className="flex items-center gap-px">
      {colors.map((color) => <ManaSymbol key={color} token={color} size={colors.length > 1 ? 16 : ICON_SIZE} />)}
    </span>
  );
}

interface FollowUpArgs {
  t: TFunction;
  entryIndex: number;
  /** The card's name, for the caption. */
  cardName: string;
  dim: (colors: readonly ManaColorCode[]) => boolean;
}

/**
 * One mana of a combination ("one pick per mana", a filter land's two mana or X mana split among colours): which
 * colour is the `picked.length + 1`-th of `amount`. The last pick carries every colour picked, which is what the dock's
 * per-mana slots would hold. `x` is the X an earlier step chose, carried through.
 */
function manaStep(
  args: FollowUpArgs & { colors: readonly ManaColorCode[]; amount: number; picked: readonly ManaColorCode[]; x?: number },
): RadialStep {
  const { t, entryIndex, cardName, dim, colors, amount, picked, x } = args;
  const index = picked.length + 1;
  const options: LandManaRadialOption[] = colors.map((color) => {
    const picks = [...picked, color];
    return {
      id: `${entryIndex}:mana${index}:${color}`,
      label: colorName(t, color),
      icon: pipRow([color]),
      dimmed: dim([color]),
      pick: { color: picks[0], entryIndex, picks, ...(x !== undefined ? { x } : {}) },
      ...(picks.length < amount ? { next: () => manaStep({ ...args, picked: picks }) } : {}),
    };
  });
  return { options, caption: t('LandRadialMana.captionMana', { card: cardName, index, total: amount }) };
}

/**
 * X of a storage land: 0 to `max`. `chosen` is the colour picked before (null when the mana may be split among
 * `colors`, which asks one colour per mana after X).
 */
function xStep(
  args: FollowUpArgs & { colors: readonly ManaColorCode[]; max: number; chosen: ManaColorCode | null },
): RadialStep {
  const { t, entryIndex, cardName, colors, max, chosen } = args;
  const chips = max + 1 > MAX_ROUND_X_VALUES;
  const options: LandManaRadialOption[] = Array.from({ length: max + 1 }, (_, value) => ({
    id: `${entryIndex}:x${value}`,
    label: t('ManaChoice.chooseXValue', { value }),
    icon: chips ? null : <span className="text-base font-bold tabular-nums text-text-primary">{value}</span>,
    ...(chips ? { chip: true } : {}),
    pick: { color: chosen ?? colors[0], entryIndex, x: value },
    ...(chosen === null && value > 0 && colors.length > 1
      ? { next: () => manaStep({ ...args, amount: value, picked: [], x: value }) }
      : {}),
  }));
  return { options, caption: t('LandRadialMana.captionX', { card: cardName }) };
}

/**
 * Every option a tap of this mana source has, even when it is only one: one per (ability, colour), from the same client data the dock's
 * colour pick uses (`resolveTapManaEntries`). The commit sends the pick through `useLandTapMana`'s `tapForPick`,
 * which goes to the server first where the server handles the tap, exactly as a click would.
 *
 * An option that needs more answers (X of a storage land, one colour per mana of a filter land) carries `next`, the
 * step asked after it; the tap goes out only when the last one is answered.
 *
 * Null for a tapped or face-down card, a card not ours, or a source whose choice only the server can lay out
 * (production only the server knows, a sacrifice cost or a spend choice: their candidates arrive with the server's
 * answer to the tap, so they are asked in the pop-out once the tap is sent).
 */
function manaTapOptions(
  card: BattlefieldCardViewModel,
  { canAct, manaChoicePending, landManaContext, paidManaApart, helpfulColors, t }: LandManaRadialContext,
): LandManaRadialOption[] | null {
  if (!canAct || manaChoicePending || card.tapped || card.faceDown || !Number.isFinite(Number(card.id))) {
    return null;
  }
  // Not ours: only the local player's own battlefield is in the context.
  if (!landManaContext.ownBattlefield.some((own) => isSameBoardCard(own, card, landManaContext.ownPlayerId))) {
    return null;
  }
  const fullMeta = cardMetaFor(card, landManaContext.cardMetaByName);
  const meta = (paidManaApart ? metaWithoutPaidMana(card, fullMeta, landManaContext) : null) ?? fullMeta;
  if (
    hasUnmodelledTapMana(card, meta, landManaContext)
    || hasSacrificeManaAbility(card, meta)
    // A granted ability may make the colors for the tap alone (The World Tree): then nothing need be sacrificed.
    || (hasSelfSacrificeManaAbility(card, meta)
      && (!landHasPlainMana(card, meta) || mayHaveGrantedMana(card, meta, landManaContext)))
  ) {
    // The server decides what these make (or asks what to sacrifice first); the pop-out asks the whole choice once the tap is sent.
    return null;
  }
  const sideEffect = resolveLandTapSideEffect(shownFaceName(card), meta);
  const dim = (colors: readonly ManaColorCode[]) => !!helpfulColors && !colors.some((c) => helpfulColors.has(c));
  const withEffects = (label: string, color: ManaColorCode | null, cost?: ManaPickCost | null) => {
    const effects: string[] = [];
    if (sideEffect?.lifeLossAmount) {
      if (sideEffect.lifeLossOn === 'any') {
        effects.push(t('ManaChoice.triggersDamage', { amount: sideEffect.lifeLossAmount }));
      } else if (sideEffect.lifeLossOn === 'colored' && color !== 'C') {
        effects.push(t('ManaChoice.dealsDamage', { amount: sideEffect.lifeLossAmount }));
      }
    }
    if (cost?.life && sideEffect?.lifeLossOn !== 'colored') {
      effects.push(t('ManaChoice.payLife', { amount: cost.life }));
    }
    if (cost?.energy) {
      effects.push(t('ManaChoice.payEnergy', { amount: cost.energy }));
    }
    if (cost?.sacrificesSelf) {
      effects.push(t('ManaChoice.sacrificesSelf'));
    }
    return effects.length > 0 ? t('LandRadialMana.withEffects', { option: label, effects: effects.join(', ') }) : label;
  };

  const options: LandManaRadialOption[] = [];
  const entries = resolveTapManaEntries(card, meta, landManaContext);
  for (const [entryIndex, entry] of entries.entries()) {
    const prod = entry.production;
    // Aura bonus mana is added with whichever ability is picked; it is no option of its own.
    if (entry.isBonus || prod.amount <= 0 || prod.options.length === 0) {
      continue;
    }
    if (entry.counterMana) {
      // Storage land: X is asked next, in the pop-out (and, when X may be split among colours, a colour per mana).
      const base = { t, entryIndex, cardName: entry.sourceName, dim };
      const max = entry.counterMana.maxX;
      if (entry.counterMana.combination) {
        options.push({
          id: `${entryIndex}:X`,
          label: t('LandRadialMana.xAny'),
          icon: <ManaSymbol token="X" size={ICON_SIZE} />,
          dimmed: dim(prod.options),
          pick: { color: prod.options[0], entryIndex },
          next: () => xStep({ ...base, colors: prod.options, max, chosen: null }),
        });
      } else {
        for (const color of prod.options) {
          options.push({
            id: `${entryIndex}:X:${color}`,
            label: t('LandRadialMana.xOf', { mana: colorName(t, color) }),
            icon: pipRow([color]),
            dimmed: dim([color]),
            pick: { color, entryIndex },
            next: () => xStep({ ...base, colors: prod.options, max, chosen: color }),
          });
        }
      }
      continue;
    }
    if (prod.mode === 'all') {
      // Every colour at once (a bounce land): one option, nothing to choose within it.
      const names = prod.options.map((color) => colorName(t, color)).join(' + ');
      options.push({
        id: `${entryIndex}:all`,
        label: withEffects(prod.amount > 1 ? t('LandRadialMana.amountOf', { amount: prod.amount, mana: names }) : names, null),
        icon: pipRow(prod.options),
        dimmed: dim(prod.options),
        pick: { color: prod.options[0], entryIndex },
        makes: prod.options,
      });
      continue;
    }
    if (prod.combination && prod.amount > 1 && prod.options.length > 1) {
      // One pick per mana (filter lands): the first mana is this step, the others follow in the pop-out.
      const step = manaStep({
        t,
        entryIndex,
        cardName: entry.sourceName,
        dim,
        colors: prod.options,
        amount: prod.amount,
        picked: [],
      });
      options.push(...(step.options as LandManaRadialOption[]).map((option) => ({ ...option, stepCaption: step.caption })));
      continue;
    }
    const costs = new Map(prod.options.map((color) => [color, manaPickCost(card, fullMeta, color, landManaContext)]));
    for (const color of prod.options) {
      const cost = costs.get(color);
      const makes = cost?.makes;
      if (makes?.slice(0, makes.indexOf(color)).some((earlier) => costs.get(earlier)?.makes)) {
        // Added together with an earlier one ("Add {W}{B}."): one option for both.
        continue;
      }
      const name = (makes ?? [color]).map((made) => colorName(t, made)).join(' + ');
      options.push({
        id: `${entryIndex}:${color}`,
        label: withEffects(prod.amount > 1 ? t('LandRadialMana.amountOf', { amount: prod.amount, mana: name }) : name, color, cost),
        icon: pipRow(makes ?? [color]),
        dimmed: dim(makes ?? [color]),
        pick: { color, entryIndex, ...(makes ? { makes } : {}) },
        ...(makes ? { makes } : {}),
      });
    }
  }
  return options;
}

/** Whether there is something to pick: several options, or a single one that asks more (a storage land's X). */
const isManaChoice = (options: readonly LandManaRadialOption[]) => options.length > 1 || !!options[0]?.next;

/**
 * The options a mana source offers in the radial menu (`manaTapOptions`), or null when there is nothing to pick: no
 * menu, and the gesture taps directly (a basic land, a mana rock).
 */
export function landManaRadialOptions(card: BattlefieldCardViewModel, context: LandManaRadialContext): LandManaRadialOption[] | null {
  const options = manaTapOptions(card, context);
  return options && isManaChoice(options) ? options : null;
}

/**
 * The one thing tapping this card for mana gives, when there is nothing to pick (`{T}: Add {C}.`). It opens no menu of
 * its own; a pop-out opened for the card's other abilities shows it on its Tap option. Null otherwise.
 */
export function soleManaOption(card: BattlefieldCardViewModel, context: LandManaRadialContext): LandManaRadialOption | null {
  const options = manaTapOptions(card, context);
  return options?.length === 1 && !isManaChoice(options) ? options[0] : null;
}

/** What the first step of `landManaRadialOptions` is asking, when all of its options answer the same question. */
export function landManaRadialCaption(options: readonly LandManaRadialOption[]): string | undefined {
  const captions = new Set(options.map((option) => option.stepCaption));
  return captions.size === 1 ? [...captions][0] : undefined;
}

/**
 * The pick that taps another selected single-colour mana source for what `picked` gave on the clicked one: only when it
 * makes just that colour for free. Null when that source cannot make the colour, would pay life, damage or mana for it,
 * or needs an answer of its own (multi-colour sources are asked their own colour instead).
 */
export function matchingManaPick(
  other: BattlefieldCardViewModel,
  options: readonly LandManaRadialOption[],
  picked: LandManaRadialOption,
  sameName: boolean,
  landManaContext: LandManaContext,
): LandManaPick | null {
  const { pick } = picked;
  if (pick.x !== undefined) {
    return null;
  }
  const meta = cardMetaFor(other, landManaContext.cardMetaByName);
  const isFree = (colors: readonly ManaColorCode[]) => colors.every((color) => makesColorForFree(other, meta, color));
  if (sameName && options.some((o) => o.pick.entryIndex === pick.entryIndex && o.pick.color === pick.color)) {
    return isFree(picked.makes ?? pick.picks ?? [pick.color]) ? { ...pick, freeOnly: true } : null;
  }
  if (picked.makes || (pick.picks?.length ?? 1) > 1) {
    return null;
  }
  const match = options.find((o) => !o.next && (o.makes ?? [o.pick.color]).includes(pick.color));
  return match && isFree([pick.color]) ? { ...match.pick, freeOnly: true } : null;
}

/** The pick behind an option of `landManaRadialOptions`. */
export function landManaPickOf(option: RadialOption): LandManaPick | null {
  return 'pick' in option ? (option as LandManaRadialOption).pick : null;
}
