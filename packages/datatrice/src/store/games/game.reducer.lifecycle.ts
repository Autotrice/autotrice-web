import { withEventTime, type EventTime } from './game.actionTime';
import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { Event_GameJoined, ServerInfo_Game, ServerInfo_GameSchema } from '@autotrice/sockatrice/generated';
import { cloneWith } from '../../common';
import { Enriched } from '../../types';
import { GamesState } from './game.interfaces';
import { pushEventMessage } from './game.reducer.helpers';
import { EVENT_PLAYER_ID_SYSTEM, formatGameClosed, formatReplayStarted } from './messageLog';

const initialState: GamesState = { games: {}, pings: {} };

export function retainReplayGames(state: GamesState): GamesState {
  const games: GamesState['games'] = {};
  const pings: GamesState['pings'] = {};
  for (const [id, game] of Object.entries(state.games)) {
    if (game.replay) {
      games[Number(id)] = game;
      pings[Number(id)] = state.pings[Number(id)] ?? {};
    }
  }
  return { ...initialState, games, pings };
}

/** The reveal window keeps its own cards, so it has to go with its game or it would open over the next one. */
function dropIncomingReveal(state: GamesState, gameId: number): void {
  if (state.incomingReveal?.gameId === gameId) {
    state.incomingReveal = null;
  }
}

function buildReplayGame(gameInfo: ServerInfo_Game, logStart: boolean, timeReceived: number): Enriched.GameEntry {
  const game: Enriched.GameEntry = {
    info: cloneWith(ServerInfo_GameSchema, gameInfo, { spectatorsOmniscient: true }),
    hostId: -1,
    localPlayerId: -1,
    spectator: true,
    judge: false,
    resuming: false,
    started: false,
    activePlayerId: -1,
    activePhase: -1,
    secondsElapsed: 0,
    reversed: false,
    players: {},
    seatOrder: [],
    messages: [],
    replay: true,
  };
  if (logStart) {
    pushEventMessage(game, EVENT_PLAYER_ID_SYSTEM, formatReplayStarted(gameInfo.gameId), timeReceived);
  }
  return game;
}

// Live-only fields of a game that no Event_GameStateChanged carries (web#852). The resume path in
// gameJoined clears them. The last four are notices a mid-game snapshot keeps; the snapshot after a resume
// arrives while the game is started, so they are cleared here or they would outlive what changed while away.
const RESUME_CLEARED_FIELDS = [
  'resolveRefusals',
  'partialReminder',
  'digReveal',
  'combatRefusal',
  'rollOff',
  'rewindOutcome',
  'commanderReturns',
  'sagaSacrifices',
  'lethalAlerts',
  'gameEndEffects',
] as const satisfies readonly (keyof Enriched.GameEntry)[];

// The server keeps a rewind vote open while a player is disconnected (only leaving ends it) and sends the request
// and the approval prompt once, so a resume keeps them until the request's own timeout has passed. A vote that ended
// while we were away only shows until then; answering it gets an error from the server.
function clearExpiredRewind(game: Enriched.GameEntry, now: number): void {
  const request = game.rewindRequest;
  const open = request !== undefined && now - request.timeReceived < request.timeoutSeconds * 1000;
  if (!open) {
    delete game.rewindRequest;
  }
  if (!open || game.rewindApproval?.requestId !== request.requestId) {
    delete game.rewindApproval;
  }
}

export const lifecycleReducers = {
  clearStore: ((state) => retainReplayGames(state)) as CaseReducer<GamesState>,

  gameJoined: withEventTime(((state, action) => {
    const { data, timeReceived } = action.payload;
    const gameInfo = data.gameInfo;
    if (!gameInfo) {
      return;
    }
    const existing = data.resuming ? state.games[gameInfo.gameId] : undefined;
    if (existing && !existing.replay) {
      // Seamless in-place reconnect: preserve chat/log history and current board until the
      // immediately-following Event_GameStateChanged refreshes the authoritative snapshot.
      existing.info = gameInfo;
      existing.hostId = data.hostId;
      existing.localPlayerId = data.playerId;
      // A rejoin starts at the own seat (Sockatrice forgets the acting test player too).
      delete existing.ownPlayerId;
      existing.spectator = data.spectator;
      existing.judge = data.judge;
      existing.resuming = true;
      existing.started = gameInfo.started;
      // Notices and prompts the server sends once and leaves out of the full state: anything that
      // changed while we were away was never sent, so drop them rather than show a stale one.
      for (const key of RESUME_CLEARED_FIELDS) {
        delete existing[key];
      }
      clearExpiredRewind(existing, timeReceived);
      return;
    }
    dropIncomingReveal(state, gameInfo.gameId);
    state.games[gameInfo.gameId] = {
      info: gameInfo,
      hostId: data.hostId,
      localPlayerId: data.playerId,
      spectator: data.spectator,
      judge: data.judge,
      resuming: data.resuming,
      started: gameInfo.started,
      activePlayerId: -1,
      activePhase: -1,
      secondsElapsed: 0,
      reversed: false,
      players: {},
      seatOrder: [],
      messages: [],
    };
    state.pings[gameInfo.gameId] = {};
  }) as CaseReducer<GamesState, PayloadAction<{ data: Event_GameJoined } & EventTime>>),

  gameLeft: ((state, action) => {
    dropIncomingReveal(state, action.payload.gameId);
    delete state.games[action.payload.gameId];
    delete state.pings[action.payload.gameId];
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  gameClosed: withEventTime(((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game?.replay) {
      pushEventMessage(game, EVENT_PLAYER_ID_SYSTEM, formatGameClosed(), action.payload.timeReceived);
      return;
    }
    dropIncomingReveal(state, action.payload.gameId);
    delete state.games[action.payload.gameId];
    delete state.pings[action.payload.gameId];
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number } & EventTime>>),

  kicked: ((state, action) => {
    dropIncomingReveal(state, action.payload.gameId);
    delete state.games[action.payload.gameId];
    delete state.pings[action.payload.gameId];
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  replayGameLoaded: withEventTime(((state, action) => {
    const { gameId, gameInfo } = action.payload;
    // A rewind goes back to before the reveal.
    dropIncomingReveal(state, gameId);
    state.games[gameId] = buildReplayGame(gameInfo, !state.games[gameId]?.replay, action.payload.timeReceived);
    state.pings[gameId] = {};
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; gameInfo: ServerInfo_Game } & EventTime>>),

  replayGameUnloaded: ((state, action) => {
    if (!state.games[action.payload.gameId]?.replay) {
      return;
    }
    dropIncomingReveal(state, action.payload.gameId);
    delete state.games[action.payload.gameId];
    delete state.pings[action.payload.gameId];
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,
};
