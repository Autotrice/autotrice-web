import { withEventTime, type EventTime } from './game.actionTime';
import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { ZoneName } from '@autotrice/sockatrice';
import {
  Event_DumpZone,
  Event_GameLogNotice_NoticeType,
  Event_RollDie,
  Event_Shuffle,
  ServerInfo_CardSchema,
  ServerInfo_Zone_ZoneType,
} from '@autotrice/sockatrice/generated';
import type { GameLogNoticeDetails } from '@autotrice/sockatrice/types';
import { cloneWith } from '../../common';
import { isMoveNoticeReason } from '../../common/gameLog/moveNotice';
import type { Enriched } from '../../types';
import { GamesState } from './game.interfaces';
import {
  MAX_GAME_MESSAGES,
  type NoticeStateSnapshot,
  clearNoticeDismissed,
  clearZoneKnownCards,
  commanderReturnKey,
  gameSecondsNow,
  invalidateCommanderReturns,
  markNoticeDismissed,
  partialReminderKey,
  pushEventMessage,
  pushRefusal,
  resolveRefusalKey,
  upsertGameEndEffect,
  upsertLethalAlert,
} from './game.reducer.helpers';
import {
  formatDieRolled,
  formatUndoDrawFailed,
  formatCommanderDamageLethal,
  formatCommanderZoneChange,
  formatCommanderPairing,
  formatEmptyLibraryDraw,
  formatHandSizeExceeded,
  formatHandSizeKept,
  formatGameEndEffect,
  formatLifeLethal,
  formatCardResolved,
  formatCardPartiallyResolved,
  formatMonarchDraw,
  formatResolveRefused,
  formatAbilityActivated,
  formatTriggerOffered,
  formatResolveUndone,
  formatLethalDamage,
  formatLoyaltyZero,
  formatSagaSacrifice,
  formatSbaLegendRule,
  formatSbaZeroToughness,
  formatSbaUnattachedAura,
  formatZoneAllCapped,
  formatGraveyardCardMoved,
  formatGraveyardRedirected,
  formatRegenerated,
  formatDamagePrevented,
  formatAltCastExiled,
  formatSpellLeftStack,
  formatCastRestricted,
  formatLibraryLooked,
  formatAuraAttached,
  formatPhaseStop,
  formatOfferGroupStopped,
  formatOffersMerged,
  formatShortcutDone,
  formatShortcutRefused,
  formatUndoResolveFailed,
  formatTriggerFloodCapped,
  formatEotBuffsCleared,
  formatEffectStaticsEnded,
  formatLandPlayLimit,
  formatControlChanged,
  formatSpellCountered,
  formatEnteredTapped,
  formatPhasedOut,
  formatPhasedIn,
  formatEnteredAttacking,
  formatManaAdded,
  formatCycled,
  formatAltCostPaid,
  formatCostPaid,
  formatManaRefused,
  formatManaUndone,
  formatUndoManaFailed,
  formatCombatRefused,
  formatCombatDamageDealt,
  formatLibrarySearched,
  formatCombatDamageUndone,
  formatPoisonLethal,
  formatZoneDumped,
  formatZoneShuffled,
} from './messageLog';

export const TRIGGER_OFFERED_NOTICE_TYPE = Event_GameLogNotice_NoticeType.TRIGGER_OFFERED;

/** A notice with card_id -1 has no card (an SBA overflow, or a card the player can't see): drop the name. */
function noticeCardName(details: { cardId: number; cardName: string } | undefined): string {
  return details && details.cardId >= 0 ? details.cardName : '';
}

const REFUSAL_NOTICE_TYPES: ReadonlySet<Event_GameLogNotice_NoticeType> = new Set([
  Event_GameLogNotice_NoticeType.CAST_RESTRICTED,
  Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
  Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED,
  Event_GameLogNotice_NoticeType.COMBAT_REFUSED,
]);

export const chatReducers = {
  gameSay: ((state, action) => {
    const { gameId, playerId, message, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    if (game.messages.length >= MAX_GAME_MESSAGES) {
      game.messages = game.messages.slice(game.messages.length - MAX_GAME_MESSAGES + 1);
    }
    const senderName = game.players[playerId]?.properties.userInfo?.name;
    game.messages.push({
      playerId,
      message,
      timeReceived,
      gameSeconds: gameSecondsNow(game, timeReceived),
      kind: 'chat',
      senderName,
    });
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; message: string; timeReceived: number }>>,

  zoneShuffled: withEventTime(((state, action) => {
    const { gameId, playerId, data, isMulligan } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    // A shuffle randomizes the zone, invalidating any known card positions. Cards
    // moved into a hidden library before the shuffle (e.g. a mulligan's hand→library
    // returns) were tracked in order/byId by cardMovedBetweenZones; drop that
    // identity tracking so the library doesn't render a known face-up top card or
    // leak the moved cards. Only hidden zones lose knowledge this way — a visible or
    // private zone's identities are still known to its owner, so never blank those.
    const zone = game.players[playerId]?.zones[data.zoneName];
    if (zone?.type === ServerInfo_Zone_ZoneType.HiddenZone) {
      clearZoneKnownCards(zone);
    }
    invalidateCommanderReturns(game, playerId, data.zoneName);
    // A mulligan's shuffle is folded into its single mulligan line, so the
    // state work stays but the shuffle line is skipped (logShuffle).
    if (!isMulligan) {
      pushEventMessage(game, playerId, formatZoneShuffled(game, playerId), action.payload.timeReceived);
    }
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; data: Event_Shuffle; isMulligan?: boolean } & EventTime>
  >),

  zoneDumped: withEventTime(((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    pushEventMessage(game, playerId, formatZoneDumped(game, playerId, data), action.payload.timeReceived);
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_DumpZone } & EventTime>>),

  dieRolled: withEventTime(((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    pushEventMessage(game, playerId, formatDieRolled(game, playerId, data), action.payload.timeReceived);
    if (game.rollOff && game.rollOff.winnerId === undefined && data.sides === 20) {
      game.rollOff.rolls.push({ playerId, value: data.value });
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_RollDie } & EventTime>>),

  gameLogNotice: withEventTime(((state, action) => {
    const { gameId, playerId, noticeType, details } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const time = action.payload.timeReceived;
    if (REFUSAL_NOTICE_TYPES.has(noticeType)) {
      pushRefusal(game, {
        noticeType,
        playerId,
        cardId: details?.cardId ?? -1,
        // A cast refusal without a card id names no card, as its log line does.
        cardName: noticeType === Event_GameLogNotice_NoticeType.CAST_RESTRICTED
          ? noticeCardName(details)
          : details?.cardName ?? '',
        reason: details?.reason ?? '',
        timeReceived: time,
      });
    }
    // The log names who resolved it. Everything else here stays with the event's player, the controller.
    const resolvedBy = details?.resolvedByPlayerId ?? playerId;
    switch (noticeType) {
      case Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED:
        pushEventMessage(game, playerId, formatUndoDrawFailed(game, playerId), action.payload.timeReceived);
        break;
      case Event_GameLogNotice_NoticeType.COMMANDER_DAMAGE_LETHAL:
        upsertLethalAlert(game, playerId, 'commanderDamage', time);
        pushEventMessage(game, playerId, formatCommanderDamageLethal(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.LIFE_LETHAL:
        upsertLethalAlert(game, playerId, 'life', time);
        pushEventMessage(game, playerId, formatLifeLethal(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.POISON_LETHAL:
        upsertLethalAlert(game, playerId, 'poison', time);
        pushEventMessage(game, playerId, formatPoisonLethal(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED: {
        const count = details?.value ?? 0;
        // Undefined when the server did not send it (an older server or replay); a real limit can be 0.
        const limit = details?.limit;
        game.handSizeAlert = { playerId, count, limit, timeReceived: time };
        pushEventMessage(game, playerId, formatHandSizeExceeded(game, playerId, count, limit), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.HAND_SIZE_KEPT: {
        // The player overrode the hold: the server advances the turn, but the hold is over either way.
        if (game.handSizeAlert?.playerId === playerId) {
          delete game.handSizeAlert;
        }
        pushEventMessage(game, playerId, formatHandSizeKept(game, playerId, details?.value ?? 0, details?.limit), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.GAME_END_EFFECT: {
        // Advisory only: the effect named the player, but nothing ends here. Offer a concede they may decline.
        const cardName = details?.cardName ?? '';
        const outcome = details?.reason === 'wins' ? 'wins' : 'loses';
        upsertGameEndEffect(game, playerId, cardName, outcome, time);
        pushEventMessage(game, playerId, formatGameEndEffect(game, playerId, cardName, outcome), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.MONARCH_DRAW:
        pushEventMessage(game, playerId, formatMonarchDraw(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.EMPTY_LIBRARY_DRAW:
        upsertLethalAlert(game, playerId, 'emptyLibrary', time);
        pushEventMessage(game, playerId, formatEmptyLibraryDraw(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.CARD_RESOLVED: {
        const cardName = details?.cardName ?? '';
        game.lastResolve = { cardName, playerId };
        if (details?.cardId != null && details.cardId >= 0 && game.resolveRefusals) {
          delete game.resolveRefusals[resolveRefusalKey(playerId, details.cardId)];
          if (Object.keys(game.resolveRefusals).length === 0) {
            delete game.resolveRefusals;
          }
        }
        pushEventMessage(game, resolvedBy, formatCardResolved(game, resolvedBy, cardName), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED: {
        const cardName = details?.cardName ?? '';
        const reason = details?.reason ?? '';
        game.lastResolve = { cardName, playerId, ...(reason ? { partialWarning: reason } : {}) };
        const trimmedWarning = reason.trim();
        if (trimmedWarning) {
          game.partialReminder = { cardName, playerId, warning: trimmedWarning };
          clearNoticeDismissed(game, 'partialReminder');
        }
        pushEventMessage(game, resolvedBy, formatCardPartiallyResolved(game, resolvedBy, cardName, reason), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.RESOLVE_REFUSED: {
        const isMoveNotice = details?.moveNotice ?? isMoveNoticeReason(details?.reason ?? '');
        if (details?.cardId != null && details.cardId >= 0 && !isMoveNotice) {
          game.resolveRefusals = {
            ...game.resolveRefusals,
            [resolveRefusalKey(playerId, details.cardId)]: {
              playerId,
              cardName: details.cardName ?? '',
              reason: details.reason ?? '',
            },
          };
        }
        pushEventMessage(
          game,
          resolvedBy,
          formatResolveRefused(game, resolvedBy, details?.cardName ?? '', details?.reason ?? '', isMoveNotice),
          time,
        );
        break;
      }
      case TRIGGER_OFFERED_NOTICE_TYPE:
        pushEventMessage(game, playerId, formatTriggerOffered(game, playerId, details?.cardName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.ABILITY_ACTIVATED:
        pushEventMessage(
          game, playerId, formatAbilityActivated(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time,
        );
        break;
      case Event_GameLogNotice_NoticeType.RESOLVE_UNDONE: {
        const undoneName = details?.cardName ?? '';
        if (
          game.lastResolve?.partialWarning
          || (game.partialReminder && game.partialReminder.playerId === playerId && game.partialReminder.cardName === undoneName)
        ) {
          delete game.partialReminder;
        }
        delete game.lastResolve;
        pushEventMessage(game, playerId, formatResolveUndone(game, playerId, undoneName), time);
        break;
      }
      case Event_GameLogNotice_NoticeType.LETHAL_DAMAGE:
        pushEventMessage(game, playerId, formatLethalDamage(game, playerId, details?.cardName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.LOYALTY_ZERO:
        pushEventMessage(game, playerId, formatLoyaltyZero(game, playerId, details?.cardName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.SBA_SAGA_SACRIFICE: {
        const chapters = details?.value ?? 0;
        pushEventMessage(game, playerId, formatSagaSacrifice(game, playerId, details?.cardName ?? '', chapters), time);
        // The server never sacrifices it; the owner's client offers the move. One offer per card.
        if (playerId === game.localPlayerId && details && details.cardId >= 0) {
          clearNoticeDismissed(game, 'sagaSacrifices', String(details.cardId));
          const offers = (game.sagaSacrifices ?? []).filter((offer) => offer.cardId !== details.cardId);
          offers.push({ cardId: details.cardId, cardName: details.cardName, chapters });
          game.sagaSacrifices = offers;
        }
        break;
      }
      case Event_GameLogNotice_NoticeType.SBA_LEGEND_RULE:
        pushEventMessage(
          game, playerId,
          formatSbaLegendRule(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.SBA_ZERO_TOUGHNESS:
        pushEventMessage(
          game, playerId,
          formatSbaZeroToughness(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.SBA_UNATTACHED_AURA:
        pushEventMessage(
          game, playerId,
          formatSbaUnattachedAura(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.ZONE_ALL_CAPPED:
        pushEventMessage(
          game, playerId,
          formatZoneAllCapped(game, playerId, noticeCardName(details), details?.value ?? 0),
          time);
        break;
      case Event_GameLogNotice_NoticeType.GRAVEYARD_CARD_MOVED:
        pushEventMessage(
          game, playerId,
          formatGraveyardCardMoved(
            game, playerId, noticeCardName(details), details?.zoneName ?? '', details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.GRAVEYARD_REDIRECTED:
        pushEventMessage(
          game, playerId,
          formatGraveyardRedirected(
            game, playerId, noticeCardName(details), details?.zoneName ?? '', details?.value ?? 0,
            details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.REGENERATED:
        pushEventMessage(
          game, playerId,
          formatRegenerated(game, playerId, noticeCardName(details), details?.value ?? 0),
          time);
        break;
      case Event_GameLogNotice_NoticeType.DAMAGE_PREVENTED:
        pushEventMessage(
          game, playerId,
          formatDamagePrevented(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.ALT_CAST_EXILED:
        pushEventMessage(
          game, playerId,
          formatAltCastExiled(game, playerId, noticeCardName(details), details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.SPELL_LEFT_STACK:
        pushEventMessage(
          game, playerId,
          formatSpellLeftStack(game, playerId, noticeCardName(details), details?.zoneName ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.CAST_RESTRICTED:
        pushEventMessage(
          game, playerId,
          formatCastRestricted(game, playerId, noticeCardName(details), details?.reason ?? '', details?.cardId),
          time);
        break;
      case Event_GameLogNotice_NoticeType.LIBRARY_LOOKED:
        pushEventMessage(
          game, playerId,
          formatLibraryLooked(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.AURA_ATTACHED:
        pushEventMessage(
          game, playerId,
          formatAuraAttached(
            game, playerId, noticeCardName(details), details?.reason ?? '', details?.value ?? -1),
          time);
        break;
      case Event_GameLogNotice_NoticeType.PHASE_STOP:
        pushEventMessage(game, playerId, formatPhaseStop(game, playerId, details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.OFFER_GROUP_STOPPED:
        pushEventMessage(
          game, resolvedBy,
          formatOfferGroupStopped(
            game, resolvedBy, noticeCardName(details), details?.value ?? 0, details?.remaining ?? 0,
            details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.OFFERS_MERGED:
        pushEventMessage(
          game, playerId,
          formatOffersMerged(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.remaining ?? 0),
          time);
        break;
      case Event_GameLogNotice_NoticeType.SHORTCUT_DONE:
        pushEventMessage(
          game, playerId,
          formatShortcutDone(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.SHORTCUT_REFUSED:
        pushEventMessage(
          game, playerId, formatShortcutRefused(game, playerId, details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED:
        pushEventMessage(
          game, playerId, formatUndoResolveFailed(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED:
        pushEventMessage(game, playerId, formatTriggerFloodCapped(game, playerId, details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.EOT_BUFFS_CLEARED:
        pushEventMessage(game, playerId, formatEotBuffsCleared(game, playerId, details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.EFFECT_STATICS_ENDED:
        pushEventMessage(game, playerId, formatEffectStaticsEnded(game, playerId, details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.LAND_PLAY_LIMIT:
        pushEventMessage(
          game, playerId,
          formatLandPlayLimit(game, playerId, noticeCardName(details), details?.value ?? 0),
          time);
        break;
      case Event_GameLogNotice_NoticeType.CONTROL_CHANGED:
        pushEventMessage(
          game,
          playerId,
          formatControlChanged(game, playerId, details?.cardName ?? '', details?.value ?? 0, details?.reason ?? ''),
          time,
        );
        break;
      case Event_GameLogNotice_NoticeType.SPELL_COUNTERED:
        pushEventMessage(
          game, playerId, formatSpellCountered(game, playerId, details?.cardName ?? '', details?.zoneName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.ENTERED_ATTACKING: {
        pushEventMessage(
          game, playerId, formatEnteredAttacking(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        // The server also sets the attacking attribute; marking here too keeps the board right whatever the order.
        // Reassign a fresh clone: Immer can't draft protobuf-es messages, so an in-place write would go untracked.
        const cardId = details?.cardId ?? -1;
        const table = game.players[playerId]?.zones[ZoneName.TABLE];
        const token = cardId >= 0 ? table?.byId[cardId] : undefined;
        if (table && token) {
          table.byId[cardId] = cloneWith(ServerInfo_CardSchema, token, { attacking: true });
        }
        break;
      }
      case Event_GameLogNotice_NoticeType.PHASED_OUT:
        pushEventMessage(game, playerId, formatPhasedOut(game, playerId, details?.cardName ?? '', details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.PHASED_IN:
        pushEventMessage(game, playerId, formatPhasedIn(game, playerId, details?.cardName ?? '', details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.ENTERED_TAPPED:
        pushEventMessage(game, playerId, formatEnteredTapped(game, playerId, details?.cardName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.MANA_ADDED:
        pushEventMessage(
          game, playerId,
          formatManaAdded(game, playerId, details?.cardName ?? '', details?.value ?? 0, details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.ALT_COST_PAID:
        pushEventMessage(
          game, playerId, formatAltCostPaid(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.COST_PAID:
        pushEventMessage(
          game, playerId,
          formatCostPaid(
            game, playerId, noticeCardName(details), details?.value ?? 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.CYCLED:
        pushEventMessage(game, playerId, formatCycled(game, playerId, details?.cardName ?? '', details?.value ?? 0), time);
        break;
      case Event_GameLogNotice_NoticeType.MANA_REFUSED:
        pushEventMessage(
          game, playerId, formatManaRefused(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.MANA_UNDONE:
        pushEventMessage(game, playerId, formatManaUndone(game, playerId, details?.cardName ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.UNDO_MANA_FAILED:
        pushEventMessage(
          game, playerId, formatUndoManaFailed(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.COMBAT_REFUSED:
        pushEventMessage(
          game, playerId, formatCombatRefused(game, playerId, details?.cardName ?? '', details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.LIBRARY_SEARCHED:
        pushEventMessage(
          game, playerId,
          formatLibrarySearched(game, playerId, details?.cardName ?? '', (details?.value ?? 0) > 0, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_DEALT:
        pushEventMessage(
          game, playerId, formatCombatDamageDealt(game, playerId, details?.value ?? 0, details?.reason ?? ''), time);
        break;
      case Event_GameLogNotice_NoticeType.COMBAT_DAMAGE_UNDONE:
        pushEventMessage(game, playerId, formatCombatDamageUndone(game, playerId), time);
        break;
      case Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE: {
        if (!details) {
          break;
        }
        pushEventMessage(game, playerId, formatCommanderZoneChange(game, playerId, details.cardName, details.zoneName), time);
        // Only the owner gets the card's id (hidden zones show it to no one else), so only the
        // owner's client can offer the return.
        if (playerId === game.localPlayerId && details.cardId >= 0) {
          clearNoticeDismissed(game, 'commanderReturns', commanderReturnKey(details.zoneName, details.cardId));
          const offers = (game.commanderReturns ?? []).filter((offer) => offer.cardName !== details.cardName);
          offers.push({
            zoneName: details.zoneName,
            cardId: details.cardId,
            position: details.value,
            cardName: details.cardName,
          });
          game.commanderReturns = offers;
        }
        break;
      }
      case Event_GameLogNotice_NoticeType.COMMANDER_PAIRING:
        pushEventMessage(
          game, playerId,
          formatCommanderPairing(
            game, playerId, noticeCardName(details), (details?.value ?? 0) === 1, details?.reason ?? ''),
          time);
        break;
      case Event_GameLogNotice_NoticeType.DIG_UNTIL:
        if (details?.revealedCards?.length) {
          game.digReveal = {
            playerId,
            cards: details.revealedCards,
            foundId: details.cardId,
            foundZone: details.zoneName,
            timeReceived: time,
          };
        }
        break;
      default:
        break;
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number; playerId: number; noticeType: Event_GameLogNotice_NoticeType;
    details?: GameLogNoticeDetails;
  } & EventTime>>),

  sagaSacrificeDismissed: ((state, action) => {
    const { gameId, cardId } = action.payload;
    const game = state.games[gameId];
    if (!game?.sagaSacrifices?.some((offer) => offer.cardId === cardId)) {
      return;
    }
    markNoticeDismissed(game, 'sagaSacrifices', String(cardId));
    game.sagaSacrifices = game.sagaSacrifices.filter((offer) => offer.cardId !== cardId);
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; cardId: number }>>,

  commanderReturnDismissed: ((state, action) => {
    const { gameId, zoneName, cardId } = action.payload;
    const game = state.games[gameId];
    if (!game?.commanderReturns?.some((offer) => offer.zoneName === zoneName && offer.cardId === cardId)) {
      return;
    }
    markNoticeDismissed(game, 'commanderReturns', commanderReturnKey(zoneName, cardId));
    game.commanderReturns = game.commanderReturns.filter(
      (offer) => offer.zoneName !== zoneName || offer.cardId !== cardId,
    );
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; zoneName: string; cardId: number }>>,

  lastResolveDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      // The undo chip only; a partial-resolve reminder is dismissed separately (partialReminderDismissed).
      delete game.lastResolve;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  partialReminderDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game?.partialReminder) {
      markNoticeDismissed(game, 'partialReminder', partialReminderKey(game.partialReminder));
      delete game.partialReminder;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  lethalAlertDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game?.lethalAlerts?.some((alert) => alert.id === action.payload.id)) {
      return;
    }
    markNoticeDismissed(game, 'lethalAlerts', action.payload.id);
    const remaining = game.lethalAlerts.filter((alert) => alert.id !== action.payload.id);
    if (remaining.length > 0) {
      game.lethalAlerts = remaining;
    } else {
      delete game.lethalAlerts;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; id: string }>>,

  gameEndEffectDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game?.gameEndEffects?.some((effect) => effect.id === action.payload.id)) {
      return;
    }
    markNoticeDismissed(game, 'gameEndEffects', action.payload.id);
    const remaining = game.gameEndEffects.filter((effect) => effect.id !== action.payload.id);
    if (remaining.length > 0) {
      game.gameEndEffects = remaining;
    } else {
      delete game.gameEndEffects;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; id: string }>>,

  digRevealDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      delete game.digReveal;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  /**
   * The state snapshot's `hand_size_hold` (or its absence): the server's authoritative hold, set on join or
   * reconnect. A snapshot without a hold clears any alert.
   */
  handSizeHoldSnapshot: ((state, action) => {
    const { gameId, hold, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    if (hold) {
      game.handSizeAlert = { playerId: hold.playerId, count: hold.handSize, limit: hold.limit, timeReceived };
    } else {
      delete game.handSizeAlert;
    }
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; hold?: { playerId: number; handSize: number; limit?: number }; timeReceived: number }>
  >,

  /**
   * The full state snapshot's typed NoticeState (Event_GameStateChanged fields 44-49): replaces all six
   * notice fields wholesale so reconnecting or dropping a notice matches the server state, while keeping
   * locally dismissed notices hidden until raised again, cleared from the server snapshot, or reset.
   */
  noticeStateSnapshot: ((state, action) => {
    const { gameId, snapshot } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const dismissed = game.dismissedNotices;
    const nextDismissed: Enriched.DismissedNotices = {};

    function applyDismissibleList<T>(
      items: T[] | undefined,
      prevDismissed: string[] | undefined,
      keyOf: (item: T) => string,
    ): { visible?: T[]; keptDismissed?: string[] } {
      if (!items) {
        return {};
      }
      const dismissedSet = new Set(prevDismissed);
      const keptDismissed = items.map(keyOf).filter((id) => dismissedSet.has(id));
      const visible = items.filter((item) => !dismissedSet.has(keyOf(item)));
      return {
        ...(visible.length > 0 ? { visible } : {}),
        ...(keptDismissed.length > 0 ? { keptDismissed } : {}),
      };
    }

    const lethal = applyDismissibleList(snapshot.lethalAlerts, dismissed?.lethalAlerts, (alert) => alert.id);
    if (lethal.keptDismissed) {
      nextDismissed.lethalAlerts = lethal.keptDismissed;
    }
    if (lethal.visible) {
      game.lethalAlerts = lethal.visible;
    } else {
      delete game.lethalAlerts;
    }

    const gameEnd = applyDismissibleList(snapshot.gameEndEffects, dismissed?.gameEndEffects, (effect) => effect.id);
    if (gameEnd.keptDismissed) {
      nextDismissed.gameEndEffects = gameEnd.keptDismissed;
    }
    if (gameEnd.visible) {
      game.gameEndEffects = gameEnd.visible;
    } else {
      delete game.gameEndEffects;
    }

    if (snapshot.partialReminder) {
      const key = partialReminderKey(snapshot.partialReminder);
      if (dismissed?.partialReminder === key) {
        nextDismissed.partialReminder = key;
        delete game.partialReminder;
      } else {
        game.partialReminder = snapshot.partialReminder;
      }
    } else {
      delete game.partialReminder;
    }

    if (snapshot.resolveRefusals) {
      game.resolveRefusals = snapshot.resolveRefusals;
    } else {
      delete game.resolveRefusals;
    }

    const commander = applyDismissibleList(
      snapshot.commanderReturns,
      dismissed?.commanderReturns,
      (offer) => commanderReturnKey(offer.zoneName, offer.cardId),
    );
    if (commander.keptDismissed) {
      nextDismissed.commanderReturns = commander.keptDismissed;
    }
    if (commander.visible) {
      game.commanderReturns = commander.visible;
    } else {
      delete game.commanderReturns;
    }

    const saga = applyDismissibleList(
      snapshot.sagaSacrifices,
      dismissed?.sagaSacrifices,
      (offer) => String(offer.cardId),
    );
    if (saga.keptDismissed) {
      nextDismissed.sagaSacrifices = saga.keptDismissed;
    }
    if (saga.visible) {
      game.sagaSacrifices = saga.visible;
    } else {
      delete game.sagaSacrifices;
    }

    if (Object.keys(nextDismissed).length > 0) {
      game.dismissedNotices = nextDismissed;
    } else {
      delete game.dismissedNotices;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; snapshot: NoticeStateSnapshot }>>,
};
