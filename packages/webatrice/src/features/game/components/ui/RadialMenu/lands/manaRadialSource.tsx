import { RotateCcw } from 'lucide-react';
import type { TFunction } from 'i18next';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import { asRadialStep } from '../radialPaging';
import type { RadialCommitResult, RadialOption } from '../radialMenu.types';
import type { RadialCardRef, RadialSource } from '../activation/radialSources';
import type { LandRadialMana } from './useLandRadialMana';

export const UNDO_MANA_OPTION_ID = 'undo-mana';

/** The server's undo record, as `useLandTapMana` keeps it: the one card whose last mana tap can still be undone. */
export interface UndoableMana {
  cardId: string;
  cardName: string;
}

export interface ManaRadialSourceArgs {
  /** The seat's own battlefield card behind a ref, or undefined (another seat, another zone, gone). */
  cardFor: (ref: RadialCardRef) => BattlefieldCardViewModel | undefined;
  landRadialMana: LandRadialMana;
  /** `useLandTapMana().lastServerMana`: null when the server holds no undo (the same rule the rail pill used). */
  lastServerMana: UndoableMana | null;
  /** The same command the battlefield menu's "Undo mana" runs. */
  undoServerMana: () => void;
  /** The seat is the local player's and not read-only. */
  canUndo: boolean;
  t: TFunction;
}

/**
 * The radial source for mana: a land's colour orbs on the arc, plus an "Undo" chip on the card whose mana the server can
 * still undo (only that card: the server keeps one undo record). Everything is computed when the menu opens.
 */
export function createManaRadialSource({
  cardFor,
  landRadialMana,
  lastServerMana,
  undoServerMana,
  canUndo,
  t,
}: ManaRadialSourceArgs): RadialSource {
  return {
    options: (ref) => {
      const card = cardFor(ref);
      if (!card) {
        return null;
      }
      const offer = landRadialMana.step(card);
      // Tapped or not: Ashnod's Altar never taps. `useLandTapMana` drops the record when a tapped card untaps, so a
      // single-colour land still goes back to tapping on one click.
      if (!canUndo || !lastServerMana || lastServerMana.cardId !== card.id) {
        return offer;
      }
      const undo: RadialOption = {
        id: UNDO_MANA_OPTION_ID,
        label: t('PlayerBoard.undoMana', { card: lastServerMana.cardName }),
        icon: <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />,
        chip: true,
      };
      // Appended to the land's step, so its caption stays.
      const first = offer ? asRadialStep(offer) : { options: [] };
      return { ...first, options: [...first.options, undo] };
    },
    onCommit: (ref, option): RadialCommitResult => {
      const card = cardFor(ref);
      if (!card) {
        return;
      }
      if (option.id === UNDO_MANA_OPTION_ID) {
        undoServerMana();
        return;
      }
      // A filter or storage land answers with its next step: hand it back so the pop-out asks it.
      return landRadialMana.onCommit(card, option);
    },
    // An undo is never one stray click: a card whose only option is Undo still opens the menu.
    confirmOption: (option) => option.id === UNDO_MANA_OPTION_ID,
    // Undo on an untapped card is not a way to tap it.
    asideFromTap: (ref, option) => option.id === UNDO_MANA_OPTION_ID && !cardFor(ref)?.tapped,
  };
}
