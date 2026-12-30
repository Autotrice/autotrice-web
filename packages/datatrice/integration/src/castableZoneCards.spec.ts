import { create } from '@bufbuild/protobuf';
import { ZoneName } from '@autotrice/sockatrice';
import {
  Event_GameJoinedSchema,
  Event_GameStateChangedSchema,
  ServerInfo_CardSchema,
  ServerInfo_GameSchema,
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_PlayerSchema,
  ServerInfo_PlayPermission_Reason,
  ServerInfo_PlayPermissionSchema,
  ServerInfo_PlayStateSchema,
  ServerInfo_ZoneSchema,
} from '@autotrice/sockatrice/generated';
import { describe, expect, it } from 'vitest';
import { attachResponseHandlers, createStore, games } from '../../src';

// Integration: a player's play_state arrives through Event_PlayerPropertiesChanged and
// drives getCastableZoneCards over the real store (zones from the game snapshot).

const GAME_ID = 42;

function zone(name: string, cardIds: Array<[number, string]>) {
  return create(ServerInfo_ZoneSchema, {
    name,
    type: 1,
    withCoords: false,
    cardCount: cardIds.length,
    cardList: cardIds.map(([id, cardName]) => create(ServerInfo_CardSchema, { id, name: cardName })),
    alwaysRevealTopCard: false,
    alwaysLookAtTopCard: false,
  });
}

function player(playerId: number, userName: string) {
  return create(ServerInfo_PlayerSchema, {
    properties: create(ServerInfo_PlayerPropertiesSchema, { playerId, userInfo: { name: userName } }),
    deckList: '',
    zoneList: [
      zone(ZoneName.HAND, [[2, 'In Hand']]),
      zone(ZoneName.GRAVE, [[9, 'Faithless Looting']]),
      zone(ZoneName.EXILE, [[4, 'Bonecrusher Giant'], [5, 'Other']]),
    ],
    counterList: [],
    arrowList: [],
  });
}

function permission(zoneName: string, cardId: number, extra: Record<string, unknown> = {}) {
  return create(ServerInfo_PlayPermissionSchema, {
    cardPlayerId: 1,
    zone: zoneName,
    cardId,
    sourcePlayerId: -1,
    sourceCardId: -1,
    ...extra,
  });
}

function seedGame() {
  const store = createStore();
  const response = attachResponseHandlers(store);
  response.session.gameJoined(create(Event_GameJoinedSchema, {
    gameInfo: create(ServerInfo_GameSchema, { gameId: GAME_ID, roomId: 1, description: 'castable zones', started: true }),
    hostId: 1,
    playerId: 1,
    spectator: false,
    judge: false,
    resuming: false,
  }));
  response.game.gameStateChanged(GAME_ID, create(Event_GameStateChangedSchema, {
    playerList: [player(1, 'Alice'), player(2, 'Bob')],
    gameStarted: true,
    activePlayerId: 1,
    activePhase: 0,
  }));
  return { store, response };
}

function sendPlayState(
  response: ReturnType<typeof attachResponseHandlers>,
  permissions: ReturnType<typeof permission>[],
) {
  response.game.playerPropertiesChanged(GAME_ID, 1, create(ServerInfo_PlayerPropertiesSchema, {
    playerId: 1,
    playState: create(ServerInfo_PlayStateSchema, { permissions }),
  }));
}

describe('integration: castable zone cards from play_state', () => {
  it('lists only the local player exile and graveyard permissions with their reasons', () => {
    const { store, response } = seedGame();
    expect(games.Selectors.getCastableZoneCards(store.getState(), GAME_ID)).toEqual([]);

    sendPlayState(response, [
      permission(ZoneName.GRAVE, 9, { reason: ServerInfo_PlayPermission_Reason.FLASHBACK }),
      // Duplicate without a reason, then with one: the entry with a reason wins.
      permission(ZoneName.EXILE, 4),
      permission(ZoneName.EXILE, 4, { reason: ServerInfo_PlayPermission_Reason.ADVENTURE }),
      // Duplicate with a reason after a reason is kept as the first entry.
      permission(ZoneName.EXILE, 4, { reason: ServerInfo_PlayPermission_Reason.FORETELL }),
      // An older server sends no reason: the card is still listed.
      permission(ZoneName.EXILE, 5),
      permission(ZoneName.EXILE, 5),
      permission(ZoneName.HAND, 2, { reason: ServerInfo_PlayPermission_Reason.MAY_PLAY_EFFECT }),
      permission(ZoneName.GRAVE, 7, { cardPlayerId: 2, reason: ServerInfo_PlayPermission_Reason.FLASHBACK }),
      permission(ZoneName.EXILE, -1, { reason: ServerInfo_PlayPermission_Reason.FORETELL }),
      permission(ZoneName.EXILE, 99, { reason: ServerInfo_PlayPermission_Reason.FORETELL }),
    ]);

    const state = store.getState();
    const result = games.Selectors.getCastableZoneCards(state, GAME_ID);
    expect(result.map((c) => [c.zoneName, c.cardId, c.reason])).toEqual([
      [ZoneName.GRAVE, 9, ServerInfo_PlayPermission_Reason.FLASHBACK],
      [ZoneName.EXILE, 4, ServerInfo_PlayPermission_Reason.ADVENTURE],
      [ZoneName.EXILE, 5, undefined],
    ]);
    expect(result[0].card.name).toBe('Faithless Looting');
    expect(result[1].card.name).toBe('Bonecrusher Giant');
    expect(games.Selectors.getCastableZoneCards(state, GAME_ID)).toBe(result);
    expect(games.Selectors.getCastableZoneCards(state, 999)).toEqual([]);

    // A later play_state replaces the previous one whole; an empty one clears the highlight.
    sendPlayState(response, []);
    expect(games.Selectors.getCastableZoneCards(store.getState(), GAME_ID)).toEqual([]);
  });

  it('replaces the castable list when play_state changes', () => {
    const { store, response } = seedGame();
    sendPlayState(response, [permission(ZoneName.GRAVE, 9, { reason: ServerInfo_PlayPermission_Reason.FLASHBACK })]);
    const first = games.Selectors.getCastableZoneCards(store.getState(), GAME_ID);
    expect(first.map((c) => c.cardId)).toEqual([9]);

    sendPlayState(response, [permission(ZoneName.EXILE, 5, { reason: ServerInfo_PlayPermission_Reason.MAYHEM })]);
    const second = games.Selectors.getCastableZoneCards(store.getState(), GAME_ID);
    expect(second.map((c) => [c.cardId, c.reason])).toEqual([[5, ServerInfo_PlayPermission_Reason.MAYHEM]]);
    expect(second).not.toBe(first);
  });
});
