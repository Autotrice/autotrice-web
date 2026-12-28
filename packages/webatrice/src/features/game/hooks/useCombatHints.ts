import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useBoardPick } from './boardPickStore';
import { useGameId } from '../components/ui/GameIdContext';
import { attackerHint, blockerHint, type HintCard, type HintReason } from './combatHints';
import { useCombatPick } from './useCombatPick';
import { useCombat } from './useCombat';

export interface CardHintView {
  /** Dim the card: it cannot take the role the player is declaring. */
  dim: boolean;
  /** Outline the card: it is a legal pick (an attacker to declare, a blocker, or a blockable attack). */
  outline: boolean;
  reason?: string;
  /** The digit that picks this card while a question waits on a board pick. */
  badge?: number;
}

/**
 * Per-card combat hints for the battlefield. Own creatures are hinted while a defender is armed
 * (attackers) or an attack is picked / blocks are open (blockers); opponents' attackers aimed at the
 * local player are outlined while blocks are open. While a seat question waits on a board pick (a sacrifice cost),
 * the eligible permanents are outlined and numbered and every other card is dimmed. Returns undefined for cards that
 * need no hint.
 */
export function useCombatHints(): (card: HintCard & { id: number }, ownerId: number) => CardHintView | undefined {
  const { t } = useTranslation();
  const reasonText = useCallback((reason: HintReason | undefined): string | undefined => {
    switch (reason) {
      case 'tapped': return t('CombatHints.tapped');
      case 'summoningSick': return t('CombatHints.summoningSick');
      case 'notCreature': return t('CombatHints.notCreature');
      default: return undefined;
    }
  }, [t]);
  const gameId = useGameId();
  const { enabled, canBlock, isBlockableAttacker } = useCombat();
  const { armed, blockPick } = useCombatPick();
  const boardPick = useBoardPick(gameId);
  return useCallback((card, ownerId) => {
    // An open board pick outranks combat: while the question waits, only its cards are live, so an armed attack or
    // block click on one of them answers the question instead (the pick swallows the press). The combat hints are
    // back as soon as the question ends and the pick is cleared.
    if (boardPick) {
      const eligible = ownerId === boardPick.owner && boardPick.cards.has(card.id);
      return eligible ? { dim: false, outline: true, badge: boardPick.cards.get(card.id) } : { dim: true, outline: false };
    }
    if (gameId == null || !enabled) {
      return undefined;
    }
    if (armed && ownerId === armed.owner) {
      const hint = attackerHint(card);
      return { dim: !hint.legal, outline: hint.legal, reason: reasonText(hint.reason) };
    }
    if (canBlock && blockPick && ownerId === blockPick.owner) {
      const hint = blockerHint(card);
      return { dim: !hint.legal, outline: hint.legal, reason: reasonText(hint.reason) };
    }
    if (canBlock && isBlockableAttacker(ownerId, card.id)) {
      return { dim: false, outline: true, reason: t('CombatHints.blockable') };
    }
    return undefined;
  }, [gameId, boardPick, enabled, canBlock, armed, blockPick, isBlockableAttacker, reasonText, t]);
}
