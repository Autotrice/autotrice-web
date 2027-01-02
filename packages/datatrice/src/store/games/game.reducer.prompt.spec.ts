import { create } from '@bufbuild/protobuf';
import {
  Event_GameStateChangedSchema,
  ServerInfo_PlayerSchema,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
} from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import type { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';
import { Selectors } from './game.selectors';

const prompt = (promptId: number) =>
  create(ServerInfo_PromptSchema, { promptId, kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Pay 2?' });

const pending = (state: GamesState, gameId: number) => Selectors.getServerPrompt({ games: state }, gameId);

const stateWith = () => makeState({ games: { 1: makeGameEntry() } });

describe('server prompt reducers', () => {
  it('stores the received prompt with its arrival time', () => {
    const next = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 1, prompt: prompt(4), timeReceived: 99 }));
    expect(pending(next, 1)).toEqual({ prompt: prompt(4), timeReceived: 99 });
  });

  it('replaces a pending prompt with the next question', () => {
    let state = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 1, prompt: prompt(4) }));
    state = gamesReducer(state, Actions.serverPromptReceived({ gameId: 1, prompt: prompt(5) }));
    expect(pending(state, 1)?.prompt.promptId).toBe(5);
  });

  it('clears the prompt when it closes', () => {
    let state = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 1, prompt: prompt(4) }));
    state = gamesReducer(state, Actions.serverPromptClosed({ gameId: 1, promptId: 4 }));
    expect(pending(state, 1)).toBeUndefined();
  });

  it('ignores a close for a prompt that is no longer pending', () => {
    let state = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 1, prompt: prompt(5) }));
    state = gamesReducer(state, Actions.serverPromptClosed({ gameId: 1, promptId: 4 }));
    expect(pending(state, 1)?.prompt.promptId).toBe(5);
  });

  it('ignores prompts for unknown games', () => {
    const state = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 9, prompt: prompt(4) }));
    expect(pending(state, 9)).toBeUndefined();
  });

  it('a resync carrying pending_prompt restores it, and one without clears it', () => {
    const withPrompt = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true, pendingPrompt: prompt(7) }));
    let state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, ...withPrompt!, timeReceived: 5 }));
    expect(pending(state, 1)).toEqual({ prompt: prompt(7), timeReceived: 5 });

    const without = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...without! }));
    expect(pending(state, 1)).toBeUndefined();
  });

  it('a delta update with explicit is_full_state = false leaves a pending prompt alone', () => {
    const state = gamesReducer(stateWith(), Actions.serverPromptReceived({ gameId: 1, prompt: prompt(4) }));
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      isFullState: false,
      playerList: [create(ServerInfo_PlayerSchema, {})],
      activePhase: 2,
    }));
    expect(update?.pendingPrompt).toBeUndefined();
    const next = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...update! }));
    expect(pending(next, 1)?.prompt.promptId).toBe(4);
  });
});
