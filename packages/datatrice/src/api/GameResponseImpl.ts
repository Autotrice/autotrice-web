import type { Store } from '@reduxjs/toolkit';
import {
  type EffectStaticInfo,
  Event_AttachCard,
  Event_ChangeZoneProperties,
  Event_CreateArrow,
  Event_CreateCounter,
  Event_CreateToken,
  Event_DelCounter,
  Event_DeleteArrow,
  Event_DestroyCard,
  Event_DrawCards,
  Event_DumpZone,
  Event_FlipCard,
  Event_GameLogNotice_NoticeType,
  Event_GameStateChanged,
  Event_RewindApprovalAsked,
  Event_RewindRequested,
  Event_RewindResolved,
  Event_MoveCard,
  Event_RevealCards,
  Event_RollDie,
  Event_SetCardAttr,
  Event_SetCardPrinting,
  Event_SetCardCounter,
  Event_SetCounter,
  Event_Shuffle,
  ServerInfo_Card,
  ServerInfo_Combat,
  ServerInfo_Game,
  ServerInfo_PlayerProperties,
  ServerInfo_Prompt,
  ServerInfo_ResolveHistoryEntry,
  Event_MatchScore,
  Event_PrereleasePairings,
  Event_PrereleaseStandings,
  Event_DraftStarted,
  Event_DraftState,
} from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

import { Actions as GameActions } from '../store/games/game.actions';
import { resolveHistoryFrom } from '../store/games/game.reducer.helpers';

export class GameResponseImpl implements WebsocketTypes.IGameResponse {
  constructor(private store: Store) {}

  clearStore(): void {
    this.store.dispatch(GameActions.clearStore());
  }

  gameStateChanged(gameId: number, data: Event_GameStateChanged): void {
    this.store.dispatch(GameActions.gameStateChanged({ gameId, data }));
  }

  playerJoined(gameId: number, playerProperties: ServerInfo_PlayerProperties): void {
    this.store.dispatch(GameActions.playerJoined({ gameId, playerProperties }));
  }

  playerLeft(gameId: number, playerId: number, reason: number): void {
    this.store.dispatch(GameActions.playerLeft({ gameId, playerId, reason, timeReceived: Date.now() }));
  }

  actingPlayerChanged(gameId: number, playerId: number | undefined): void {
    this.store.dispatch(GameActions.actingPlayerChanged({ gameId, playerId }));
  }

  playerPropertiesChanged(gameId: number, playerId: number, properties: ServerInfo_PlayerProperties, isDeckSelect?: boolean): void {
    this.store.dispatch(GameActions.playerPropertiesChanged({ gameId, playerId, properties, isDeckSelect }));
  }

  deckSelected(gameId: number, deckList: string, requestId?: string): void {
    this.store.dispatch(GameActions.deckSelected({ gameId, deckList, requestId }));
  }

  deckSelectFailed(gameId: number, responseCode: number, failure?: WebsocketTypes.CommandFailure, requestId?: string): void {
    this.store.dispatch(GameActions.deckSelectFailed({ gameId, responseCode, failure, requestId }));
  }

  gameClosed(gameId: number): void {
    this.store.dispatch(GameActions.gameClosed({ gameId }));
  }

  gameHostChanged(gameId: number, hostId: number): void {
    this.store.dispatch(GameActions.gameHostChanged({ gameId, hostId }));
  }

  kicked(gameId: number): void {
    this.store.dispatch(GameActions.kicked({ gameId }));
  }

  gameSay(gameId: number, playerId: number, message: string, timeReceived: number): void {
    this.store.dispatch(GameActions.gameSay({ gameId, playerId, message, timeReceived }));
  }

  cardMoved(
    gameId: number,
    playerId: number,
    data: Event_MoveCard,
    context?: { isUndoDraw?: boolean; isMulligan?: boolean },
  ): void {
    this.store.dispatch(GameActions.cardMoved({ gameId, playerId, data, ...context }));
  }

  cardFlipped(gameId: number, playerId: number, data: Event_FlipCard): void {
    this.store.dispatch(GameActions.cardFlipped({ gameId, playerId, data }));
  }

  cardDestroyed(gameId: number, playerId: number, data: Event_DestroyCard): void {
    this.store.dispatch(GameActions.cardDestroyed({ gameId, playerId, data }));
  }

  cardAttached(gameId: number, playerId: number, data: Event_AttachCard): void {
    this.store.dispatch(GameActions.cardAttached({ gameId, playerId, data }));
  }

  tokenCreated(gameId: number, playerId: number, data: Event_CreateToken): void {
    this.store.dispatch(GameActions.tokenCreated({ gameId, playerId, data }));
  }

  cardAttrChanged(gameId: number, playerId: number, data: Event_SetCardAttr): void {
    this.store.dispatch(GameActions.cardAttrChanged({ gameId, playerId, data }));
  }

  /** IN-GAME-PRINTING: a player changed the art of one of their cards; it now draws from that printing. */
  cardPrintingChanged(gameId: number, playerId: number, data: Event_SetCardPrinting): void {
    this.store.dispatch(GameActions.cardFieldsUpdated({
      gameId,
      playerId,
      zoneName: data.zoneName,
      cardId: data.cardId,
      fields: { providerId: data.providerId },
    }));
  }

  cardCounterChanged(gameId: number, playerId: number, data: Event_SetCardCounter): void {
    this.store.dispatch(GameActions.cardCounterChanged({ gameId, playerId, data }));
  }

  arrowCreated(gameId: number, playerId: number, data: Event_CreateArrow): void {
    this.store.dispatch(GameActions.arrowCreated({ gameId, playerId, data }));
  }

  arrowDeleted(gameId: number, playerId: number, data: Event_DeleteArrow): void {
    this.store.dispatch(GameActions.arrowDeleted({ gameId, playerId, data }));
  }

  counterCreated(gameId: number, playerId: number, data: Event_CreateCounter): void {
    this.store.dispatch(GameActions.counterCreated({ gameId, playerId, data }));
  }

  counterSet(gameId: number, playerId: number, data: Event_SetCounter): void {
    this.store.dispatch(GameActions.counterSet({ gameId, playerId, data }));
  }

  counterDeleted(gameId: number, playerId: number, data: Event_DelCounter): void {
    this.store.dispatch(GameActions.counterDeleted({ gameId, playerId, data }));
  }

  cardsDrawn(gameId: number, playerId: number, data: Event_DrawCards, isMulligan?: boolean): void {
    this.store.dispatch(GameActions.cardsDrawn({ gameId, playerId, data, isMulligan }));
  }

  cardsRevealed(gameId: number, playerId: number, data: Event_RevealCards, replayOptions?: WebsocketTypes.ReplayEventOptions): void {
    this.store.dispatch(GameActions.cardsRevealed({ gameId, playerId, data, replayOptions }));
  }

  zoneViewRevealed(gameId: number, playerId: number, zoneName: string, cards: ServerInfo_Card[], isReversed: boolean): void {
    this.store.dispatch(GameActions.zoneViewRevealed({ gameId, playerId, zoneName, cards, isReversed }));
  }

  zoneShuffled(gameId: number, playerId: number, data: Event_Shuffle, isMulligan?: boolean): void {
    this.store.dispatch(GameActions.zoneShuffled({ gameId, playerId, data, isMulligan }));
  }

  dieRolled(gameId: number, playerId: number, data: Event_RollDie): void {
    this.store.dispatch(GameActions.dieRolled({ gameId, playerId, data }));
  }

  activePlayerSet(gameId: number, activePlayerId: number, turnNumber?: number): void {
    this.store.dispatch(GameActions.activePlayerSet({ gameId, activePlayerId, turnNumber }));
  }

  activePhaseSet(gameId: number, phase: number): void {
    this.store.dispatch(GameActions.activePhaseSet({ gameId, phase }));
  }

  nextTurnAnswered(gameId: number, requestId?: string): void {
    this.store.dispatch(GameActions.nextTurnAnswered({ gameId, requestId }));
  }

  nextTurnFailed(gameId: number, responseCode: number, failure?: WebsocketTypes.CommandFailure, requestId?: string): void {
    this.store.dispatch(GameActions.nextTurnFailed({ gameId, responseCode, failure, requestId }));
  }

  turnReversed(gameId: number, reversed: boolean, playerId?: number): void {
    this.store.dispatch(GameActions.turnReversed({ gameId, reversed, playerId }));
  }

  playerOrderChanged(gameId: number, playerNames: string[], randomized?: boolean, playerIds?: number[]): void {
    this.store.dispatch(GameActions.playerOrderChanged({ gameId, playerNames, randomized, playerIds }));
  }

  zoneDumped(gameId: number, playerId: number, data: Event_DumpZone): void {
    this.store.dispatch(GameActions.zoneDumped({ gameId, playerId, data }));
  }

  zonePropertiesChanged(gameId: number, playerId: number, data: Event_ChangeZoneProperties): void {
    this.store.dispatch(GameActions.zonePropertiesChanged({ gameId, playerId, data }));
  }

  gameLogNotice(
    gameId: number,
    playerId: number,
    noticeType: Event_GameLogNotice_NoticeType,
    details?: WebsocketTypes.GameLogNoticeDetails,
  ): void {
    this.store.dispatch(GameActions.gameLogNotice({ gameId, playerId, noticeType, details }));
    if (noticeType === Event_GameLogNotice_NoticeType.COMBAT_REFUSED) {
      this.store.dispatch(GameActions.combatRefused({
        gameId, playerId, cardName: details?.cardName ?? '', reason: details?.reason ?? '',
      }));
    }
  }

  effectsChanged(gameId: number, effects: string[], effectStaticDetails?: EffectStaticInfo[]): void {
    this.store.dispatch(GameActions.effectsChanged({
      gameId,
      effects,
      ...(effectStaticDetails?.length ? { effectStaticDetails } : {}),
    }));
  }

  cardEffectsChanged(gameId: number, cards: readonly WebsocketTypes.CardEffectsUpdate[]): void {
    this.store.dispatch(GameActions.cardEffectsChanged({ gameId, cards }));
  }

  combatChanged(gameId: number, combat: ServerInfo_Combat | undefined): void {
    this.store.dispatch(GameActions.combatChanged({ gameId, combat }));
  }

  stackChanged(gameId: number, stackOrder: readonly { playerId: number; cardId: number; resolverPlayerId?: number }[]): void {
    this.store.dispatch(GameActions.stackOrderChanged({ gameId, stackOrder }));
  }

  resolveHistoryChanged(gameId: number, entries: readonly ServerInfo_ResolveHistoryEntry[]): void {
    this.store.dispatch(GameActions.resolveHistoryChanged({ gameId, entries: resolveHistoryFrom(entries) }));
  }

  prereleasePairings(gameId: number, pairings: Event_PrereleasePairings): void {
    this.store.dispatch(GameActions.prereleasePairings({ gameId, pairings }));
  }

  prereleaseStandings(gameId: number, standings: Event_PrereleaseStandings): void {
    this.store.dispatch(GameActions.prereleaseStandings({ gameId, standings }));
  }

  prereleaseTradingWindow(gameId: number, open: boolean): void {
    this.store.dispatch(GameActions.prereleaseTradingWindow({ gameId, open }));
  }

  draftStarted(gameId: number, started: Event_DraftStarted): void {
    this.store.dispatch(GameActions.draftStarted({ gameId, started }));
  }

  draftState(gameId: number, state: Event_DraftState): void {
    this.store.dispatch(GameActions.draftState({ gameId, state }));
  }

  matchScore(gameId: number, score: Event_MatchScore): void {
    this.store.dispatch(GameActions.matchScore({ gameId, score }));
  }

  drawOffer(gameId: number, playerId: number): void {
    this.store.dispatch(GameActions.drawOffer({ gameId, playerId }));
  }

  deckRejected(gameId: number, problems: string[]): void {
    this.store.dispatch(GameActions.deckRejected({ gameId, problems }));
  }

  promptRequest(gameId: number, prompt: ServerInfo_Prompt): void {
    this.store.dispatch(GameActions.serverPromptReceived({ gameId, prompt }));
  }

  promptClosed(gameId: number, promptId: number): void {
    this.store.dispatch(GameActions.serverPromptClosed({ gameId, promptId }));
  }

  rewindRequested(gameId: number, data: Event_RewindRequested): void {
    this.store.dispatch(GameActions.rewindRequested({ gameId, data }));
  }

  rewindApprovalAsked(gameId: number, data: Event_RewindApprovalAsked): void {
    this.store.dispatch(GameActions.rewindApprovalAsked({ gameId, data }));
  }

  rewindResolved(gameId: number, data: Event_RewindResolved): void {
    this.store.dispatch(GameActions.rewindResolved({ gameId, data }));
  }

  replayGameLoaded(gameId: number, gameInfo: ServerInfo_Game): void {
    this.store.dispatch(GameActions.replayGameLoaded({ gameId, gameInfo }));
  }

  replayGameUnloaded(gameId: number): void {
    this.store.dispatch(GameActions.replayGameUnloaded({ gameId }));
  }

  replayGameTimeSynced(gameId: number, secondsElapsed: number): void {
    this.store.dispatch(GameActions.gameTimeSynced({ gameId, secondsElapsed }));
  }
}
