import { CaseReducer, PayloadAction, original } from '@reduxjs/toolkit';
import { isFieldSet } from '@bufbuild/protobuf';
import { Event_GameStateChanged, HandSizeHoldSchema } from '@autotrice/sockatrice/generated';
import { GameCommandFailedPayload, GamesState } from './game.interfaces';
import { withEventTime, type EventTime } from './game.actionTime';
import { chatReducers } from './game.reducer.chat';
import {
  carryForwardResyncState,
  gameInfoUpdateFrom,
  hasNoticeStateSnapshot,
  isFullStateEvent,
  normalizePlayers,
  noticeStateSnapshotFrom,
  pushEventMessage,
  stepRunner,
} from './game.reducer.helpers';
import { primitiveReducers } from './game.reducer.primitives';
import {
  EVENT_PLAYER_ID_SYSTEM,
  formatActivePhaseSet,
  formatActivePlayerSet,
  formatGameStart,
  formatTurnReversed,
} from './messageLog';

/** How many recent phase changes the trail keeps. */
export const PHASE_TRAIL_CAP = 10;

export const turnReducers = {
  gameHostChanged: ((state, action) => {
    const { gameId, hostId } = action.payload;
    const game = state.games[gameId];
    if (game) {
      game.hostId = hostId;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; hostId: number }>>,

  // One reducer for the whole snapshot: players, hand-size hold, game info and the start line change state once,
  // so the event notifies subscribers once (web#852).
  gameStateChanged: withEventTime<{ gameId: number; data: Event_GameStateChanged } & EventTime>((state, action) => {
    const { gameId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const run = stepRunner(state, action.type);
    const wasStarted = game.started;
    const hadHandSizeAlert = game.handSizeAlert != null;
    const update = gameInfoUpdateFrom(data);
    const nextStarted = update?.gameStarted ?? wasStarted;
    const isFullState = isFullStateEvent(data);
    const hasNoticeState = hasNoticeStateSnapshot(data);

    if (data.playerList?.length > 0) {
      const players = normalizePlayers(data.playerList);
      // The committed players, not draft proxies: their pieces are copied into the new entries.
      carryForwardResyncState(original(game)?.players ?? game.players, players);
      const order = data.playerList.map((p) => p.properties.playerId);
      // A snapshot inside one running game (a rewind, unconcede, party or turn-control resync) keeps legacy notices
      // only when is_full_state is not true; when is_full_state is true, fields 44-49 replace all six notice fields below.
      // Keep dismissedNotices throughout a running game so noticeStateSnapshot does not resurrect them on undo/resync.
      const sameRunningGame = wasStarted && nextStarted;
      run(primitiveReducers.gamePlayersReplaced, {
        gameId,
        players,
        order,
        resync: !hasNoticeState && sameRunningGame,
        keepDismissedNotices: sameRunningGame,
      });
    }

    // A hold in the event sets it. A missing hold clears it only on a full snapshot (`is_full_state = true` or
    // legacy player_list). The hold ends on its own through the kept notice, the turn passing, or the hand fitting the limit.
    if (data.handSizeHold || (isFullState && hadHandSizeAlert)) {
      run(chatReducers.handSizeHoldSnapshot, {
        gameId,
        hold: data.handSizeHold
          ? {
            playerId: data.handSizeHold.playerId,
            handSize: data.handSizeHold.handSize,
            // Proto2 optional: unset reads as 0, which is also a real limit.
            limit: isFieldSet(data.handSizeHold, HandSizeHoldSchema.field.limit) ? data.handSizeHold.limit : undefined,
          }
          : undefined,
        timeReceived,
      });
    }

    if (update) {
      run(primitiveReducers.gameInfoUpdated.reducer, { gameId, ...update, timeReceived });
    }

    if (hasNoticeState) {
      run(chatReducers.noticeStateSnapshot, {
        gameId,
        snapshot: nextStarted ? noticeStateSnapshotFrom(data, timeReceived) : {},
      });
    }

    if (!wasStarted && nextStarted) {
      pushEventMessage(game, EVENT_PLAYER_ID_SYSTEM, formatGameStart(), timeReceived);
    }
  }),

  activePlayerSet: withEventTime<{ gameId: number; activePlayerId: number; turnNumber?: number } & EventTime>((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    // No turn line before the game starts (the setup and resume assignment moves from -1) or when the player is the same.
    const logTurn = game.started && game.activePlayerId !== action.payload.activePlayerId;
    // The hold ends with the turn. The server can end it without a kept notice, and the same player can take the
    // next turn, so a new turn number clears it as well as a new active player.
    const { turnNumber } = action.payload;
    if (game.activePlayerId !== action.payload.activePlayerId || (turnNumber !== undefined && turnNumber !== game.turnNumber)) {
      delete game.handSizeAlert;
    }
    game.activePlayerId = action.payload.activePlayerId;
    if (action.payload.turnNumber !== undefined) {
      game.turnNumber = action.payload.turnNumber;
    }
    if (game.rollOff && game.rollOff.winnerId === undefined) {
      if (game.rollOff.rolls.length > 0) {
        game.rollOff.winnerId = action.payload.activePlayerId;
      } else {
        // A server without the roll-off.
        delete game.rollOff;
      }
    }
    if (logTurn) {
      pushEventMessage(
        game, action.payload.activePlayerId, formatActivePlayerSet(game, action.payload.activePlayerId), action.payload.timeReceived,
      );
    }
  }),

  rollOffDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      delete game.rollOff;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  activePhaseSet: withEventTime<{ gameId: number; phase: number } & EventTime>((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    const changed = game.activePhase !== action.payload.phase;
    if (changed) {
      const seq = (game.phaseTrailSeq ?? 0) + 1;
      game.phaseTrailSeq = seq;
      game.phaseTrail = [...(game.phaseTrail ?? []), { seq, phase: action.payload.phase }].slice(-PHASE_TRAIL_CAP);
    }
    game.activePhase = action.payload.phase;
    // No phase line on the initial phase replay (game not started) or when the phase is the same.
    if (changed && game.started) {
      pushEventMessage(game, EVENT_PLAYER_ID_SYSTEM, formatActivePhaseSet(action.payload.phase), action.payload.timeReceived);
    }
  }),

  nextTurnAnswered: (() => {}) as CaseReducer<GamesState, PayloadAction<{ gameId: number; requestId?: string }>>,
  nextTurnFailed: (() => {}) as CaseReducer<GamesState, PayloadAction<GameCommandFailedPayload>>,

  turnReversed: withEventTime<{ gameId: number; reversed: boolean; playerId?: number } & EventTime>((state, action) => {
    const { gameId, reversed, playerId, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const message = playerId != null && game.players[playerId] ? formatTurnReversed(game, playerId, reversed) : null;
    game.reversed = reversed;
    if (playerId != null) {
      pushEventMessage(game, playerId, message, timeReceived);
    }
  }),
};
