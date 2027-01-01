import type { TFunction } from 'i18next';

import { resolveCardTableRow } from '../../battlefield/Battlefield/cardPlacement';
import { metaForFace } from '../../context-menus/CardContextMenu/castFaces';
import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { isServerAbilityToken } from '../ClientStackResolverContext';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { isTriggerOfferCard } from './stackTriggers';

export const isStackTriggerOffer = isTriggerOfferCard;

/**
 * A stack object that is not a real card and can be removed in one click: a server ability token, a
 * token destroyed when it leaves the stack, or a trigger offer. Removal is a move off the stack, which
 * the server turns into destroying it.
 */
export function isRemovableStackItem(
  card: { destroyOnZoneChange?: boolean; annotation?: string; abilityToken?: boolean },
): boolean {
  return Boolean(card.abilityToken || card.destroyOnZoneChange) || isStackTriggerOffer(card);
}

/** True when the cast face of a stack card is an Aura (server attaches it on resolve). */
function isAuraStackCard(meta: SeatCardMeta | undefined, activeFace?: string): boolean {
  if (!meta) {
    return false;
  }
  if (activeFace && meta.faces?.length) {
    const lower = activeFace.trim().toLowerCase();
    const matched = meta.faces.find((face) => face.name.trim().toLowerCase() === lower);
    if (matched) {
      return /\bAura\b/i.test(matched.typeLine ?? '');
    }
  }
  if (meta.faces?.length) {
    return /\bAura\b/i.test(meta.faces[0].typeLine ?? meta.typeLine ?? '');
  }
  const frontTypeLine = (meta.typeLine ?? '').split('//')[0] ?? '';
  return /\bAura\b/i.test(frontTypeLine);
}

export function isServerResolvedStackCard(
  card: StackSummaryItem['card'],
  meta: SeatCardMeta | undefined,
): boolean {
  if (isStackTriggerOffer(card) || isServerAbilityToken(card) || isAuraStackCard(meta, card.activeFace)) {
    return true;
  }
  const cast = metaForFace(meta, card.activeFace, card.name);
  return !(cast && (cast.tableRow != null || cast.typeLine) && resolveCardTableRow(cast) !== 3);
}

export const stackOwnerLabel = (item: StackSummaryItem, t: TFunction) =>
  item.playerName ?? t('GameLog.player.number', { id: item.playerId });
