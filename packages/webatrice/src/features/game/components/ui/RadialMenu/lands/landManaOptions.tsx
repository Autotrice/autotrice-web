import type { TFunction } from 'i18next';

import { ManaSymbol } from '@app/components';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { LandManaPick } from '../../PlayerBoard/useLandTapMana';
import {
  hasSacrificeManaAbility,
  hasSelfSacrificeManaAbility,
  hasUnmodelledTapMana,
  resolveLandTapSideEffect,
  resolveTapManaEntries,
  type LandManaContext,
  type ManaColorCode,
} from '../../SeatCard/manaIndicators';
import { shownFaceName } from '../../../context-menus/CardContextMenu/castFaces';
import type { RadialOption } from '../radialMenu.types';

/** What the lands provider reads besides the card. */
export interface LandManaRadialContext {
  /** The seat is the local player's and they may act (not a spectator, not a replay). */
  canAct: boolean;
  /** A mana choice is waiting in the dock: no menu until it is answered, so the two never stack. */
  manaChoicePending?: boolean;
  landManaContext: LandManaContext;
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
}

const ICON_SIZE = 30;

function colorName(t: TFunction, color: ManaColorCode): string {
  switch (color) {
    case 'W': return t('PlayerInfoPanel.mana.W');
    case 'U': return t('PlayerInfoPanel.mana.U');
    case 'B': return t('PlayerInfoPanel.mana.B');
    case 'R': return t('PlayerInfoPanel.mana.R');
    case 'G': return t('PlayerInfoPanel.mana.G');
    case 'C': return t('PlayerInfoPanel.mana.C');
  }
}

function pipRow(colors: readonly ManaColorCode[]) {
  return (
    <span className="flex items-center gap-px">
      {colors.map((color) => <ManaSymbol key={color} token={color} size={colors.length > 1 ? 16 : ICON_SIZE} />)}
    </span>
  );
}

/**
 * The options a mana source offers in the radial menu: one per (ability, colour), from the same client data the dock's
 * colour pick uses (`resolveTapManaEntries`). The commit sends the pick through `useLandTapMana`'s `tapForPick`,
 * which goes to the server first where the server handles the tap, exactly as a click would.
 *
 * Null (no menu, the gesture taps directly) when there is nothing to pick: a single option, a tapped or face-down
 * card, a card not ours, or a source whose choice the client cannot lay out (production only the server knows, a
 * sacrifice cost, mana split one pick per mana).
 */
export function landManaRadialOptions(
  card: BattlefieldCardViewModel,
  { canAct, manaChoicePending, landManaContext, helpfulColors, t }: LandManaRadialContext,
): LandManaRadialOption[] | null {
  if (!canAct || manaChoicePending || card.tapped || card.faceDown || !Number.isFinite(Number(card.id))) {
    return null;
  }
  // Not ours: only the local player's own battlefield is in the context.
  if (!landManaContext.ownBattlefield.some((own) => own.id === card.id)) {
    return null;
  }
  const meta = landManaContext.cardMetaByName.get(card.name);
  if (
    hasUnmodelledTapMana(card, meta, landManaContext)
    || hasSacrificeManaAbility(card, meta)
    || hasSelfSacrificeManaAbility(card, meta)
  ) {
    // The server decides what these make (or asks what to sacrifice first); the dock keeps the whole choice.
    return null;
  }
  const sideEffect = resolveLandTapSideEffect(shownFaceName(card), meta);
  const dim = (colors: readonly ManaColorCode[]) => !!helpfulColors && !colors.some((c) => helpfulColors.has(c));
  const withEffects = (label: string, color: ManaColorCode | null) => {
    const effects: string[] = [];
    if (sideEffect?.lifeLossAmount) {
      if (sideEffect.lifeLossOn === 'any') {
        effects.push(t('ManaChoiceDialog.triggersDamage', { amount: sideEffect.lifeLossAmount }));
      } else if (sideEffect.lifeLossOn === 'colored' && color !== 'C') {
        effects.push(t('ManaChoiceDialog.dealsDamage', { amount: sideEffect.lifeLossAmount }));
      }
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
      // Storage land: X is still asked in the dock after the pick.
      if (entry.counterMana.combination) {
        options.push({
          id: `${entryIndex}:X`,
          label: t('LandRadialMana.xAny'),
          icon: <ManaSymbol token="X" size={ICON_SIZE} />,
          dimmed: dim(prod.options),
          pick: { color: prod.options[0], entryIndex },
        });
      } else {
        for (const color of prod.options) {
          options.push({
            id: `${entryIndex}:X:${color}`,
            label: t('LandRadialMana.xOf', { mana: colorName(t, color) }),
            icon: pipRow([color]),
            dimmed: dim([color]),
            pick: { color, entryIndex },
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
      });
      continue;
    }
    if (prod.combination && prod.amount > 1 && prod.options.length > 1) {
      // One pick per mana (filter lands): the dock asks for each.
      return null;
    }
    for (const color of prod.options) {
      const name = colorName(t, color);
      options.push({
        id: `${entryIndex}:${color}`,
        label: withEffects(prod.amount > 1 ? t('LandRadialMana.amountOf', { amount: prod.amount, mana: name }) : name, color),
        icon: pipRow([color]),
        dimmed: dim([color]),
        pick: { color, entryIndex },
      });
    }
  }
  return options.length > 1 ? options : null;
}

/** The pick behind an option of `landManaRadialOptions`. */
export function landManaPickOf(option: RadialOption): LandManaPick | null {
  return 'pick' in option ? (option as LandManaRadialOption).pick : null;
}
