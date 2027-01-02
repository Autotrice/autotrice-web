import { createSelector } from '@reduxjs/toolkit';
import { Enriched } from '../../types';
import { ServerInfo_User, ServerInfo_User_UserLevelFlag } from '@autotrice/sockatrice/generated';
import { SortUtil } from '../../common';
import { shallowArrayEqual } from '../shallowArrayEqual';
import { GameFilters, RoomsState } from './rooms.interfaces';
import { ServerState } from '../server/server.interfaces';
import {
  DEFAULT_GAME_FILTERS,
  GameFilterContext,
  gameMatchesFilters,
  isGameFiltersAtDefaults,
} from './gameFilters';

type State = {
  rooms: RoomsState;
  server?: ServerState;
};

const EMPTY_GAMES: Enriched.Game[] = [];
const EMPTY_USERS: ServerInfo_User[] = [];
const EMPTY_CHANNEL_MESSAGES: Enriched.ChannelMessage[] = [];
const EMPTY_GAMES_MAP: { [id: number]: Enriched.Game } = {};
const EMPTY_USERS_MAP: { [name: string]: ServerInfo_User } = {};

const ZERO_COUNTS = { visible: 0, total: 0 };

const getSortedRoomGamesBase = createSelector(
  [
    (state: State, roomId: number) => state.rooms.rooms[roomId]?.games,
    (state: State) => state.rooms.sortGamesBy,
    (state: State) => state.server?.locale,
  ],
  (games, sortBy, locale): Enriched.Game[] => {
    if (!games) {
      return EMPTY_GAMES;
    }
    return SortUtil.sortedByField(Object.values(games), sortBy, locale);
  }
);

// `nowSeconds` is the caller's clock (Unix seconds) for the game-age filter. A selector that read the clock
// itself would only re-filter when another input changed, so an aged-out game stayed listed.
const getFilteredRoomGamesBase = createSelector(
  [
    getSortedRoomGamesBase,
    (state: State, roomId: number) => state.rooms.gameFilters?.[roomId],
    (state: State) => state.server?.user,
    (state: State) => state.server?.buddyList,
    (state: State) => state.server?.ignoreList,
    (_state: State, _roomId: number, nowSeconds: number) => nowSeconds,
  ],
  (sorted, filters, user, buddyList, ignoreList, nowSeconds): Enriched.Game[] => {
    if (!filters || isGameFiltersAtDefaults(filters)) {
      return sorted;
    }
    const ctx: GameFilterContext = {
      isOwnUserRegistered: user
        ? (user.userLevel & ServerInfo_User_UserLevelFlag.IsRegistered) ===
          ServerInfo_User_UserLevelFlag.IsRegistered
        : false,
      isUserBuddy: (name) => Boolean(buddyList?.[name]),
      isUserIgnored: (name) => Boolean(ignoreList?.[name]),
      nowSeconds,
    };
    return sorted.filter((game) => gameMatchesFilters(game, filters, ctx));
  },
  // A clock tick that hides no game keeps the same list.
  { memoizeOptions: { resultEqualityCheck: shallowArrayEqual } },
);

export const Selectors = {
  getRooms: ({ rooms }: State) => rooms.rooms,
  getRoom: ({ rooms }: State, id: number) => rooms.rooms[id],
  getJoinedRoomIds: ({ rooms }: State) => rooms.joinedRoomIds,
  getJoinedGameIds: ({ rooms }: State) => rooms.joinedGameIds,
  getMessages: ({ rooms }: State) => rooms.messages,
  getSortGamesBy: ({ rooms: { sortGamesBy } }: State) => sortGamesBy,
  getSortUsersBy: ({ rooms: { sortUsersBy } }: State) => sortUsersBy,

  getJoinedRooms: createSelector(
    [(state: State) => state.rooms.rooms, (state: State) => state.rooms.joinedRoomIds],
    (rooms, joined) => Object.values(rooms).filter(room => joined[room.info.roomId]),
    // A change in a room the user has not joined rebuilds `rooms`; keep the same list then.
    { memoizeOptions: { resultEqualityCheck: shallowArrayEqual } },
  ),

  getJoinedGames: createSelector(
    [
      (state: State, roomId: number) => state.rooms.rooms[roomId]?.games,
      (state: State, roomId: number) => state.rooms.joinedGameIds[roomId],
    ],
    (games, joined): Enriched.Game[] => {
      if (!games || !joined) {
        return EMPTY_GAMES;
      }
      return Object.values(games).filter(game => joined[game.info.gameId]);
    },
    // A change in a game the user has not joined rebuilds `games`; keep the same list then.
    { memoizeOptions: { resultEqualityCheck: shallowArrayEqual } },
  ),

  getRoomMessages: (state: State, roomId: number) => state.rooms.messages[roomId],

  getRoomChannelMessages: (state: State, roomId: number, channelId: string): Enriched.ChannelMessage[] =>
    state.rooms.channelMessages[roomId]?.[channelId] ?? EMPTY_CHANNEL_MESSAGES,

  getRoomGames: (state: State, roomId: number) => state.rooms.rooms[roomId]?.games ?? EMPTY_GAMES_MAP,

  getRoomUsers: (state: State, roomId: number) => state.rooms.rooms[roomId]?.users ?? EMPTY_USERS_MAP,

  getSortedRoomGames: getSortedRoomGamesBase,

  getSortedRoomUsers: createSelector(
    [
      (state: State, roomId: number) => state.rooms.rooms[roomId]?.users,
      (state: State) => state.rooms.sortUsersBy,
      (state: State) => state.server?.locale,
    ],
    (users, sortBy, locale): ServerInfo_User[] => {
      if (!users) {
        return EMPTY_USERS;
      }
      return SortUtil.sortedUsersByField(Object.values(users), sortBy, locale);
    }
  ),

  getSelectedGameId: (state: State, roomId: number): number | undefined =>
    state.rooms.selectedGameIds?.[roomId],

  getGameFilters: (state: State, roomId: number): GameFilters =>
    state.rooms.gameFilters?.[roomId] ?? DEFAULT_GAME_FILTERS,

  isGameFilterActive: (state: State, roomId: number): boolean => {
    const filters = state.rooms.gameFilters?.[roomId];
    if (!filters) {
      return false;
    }
    return !isGameFiltersAtDefaults(filters);
  },

  getJoinGamePending: ({ rooms }: State) => rooms.joinGamePending,
  getJoinGameError: ({ rooms }: State) => rooms.joinGameError,
  getJoinRoomError: ({ rooms }: State) => rooms.joinRoomError,

  getFilteredRoomGames: getFilteredRoomGamesBase,

  getRoomGameCounts: createSelector(
    [getSortedRoomGamesBase, getFilteredRoomGamesBase],
    (sorted, filtered): { visible: number; total: number } => {
      if (sorted.length === 0) {
        return ZERO_COUNTS;
      }
      return { visible: filtered.length, total: sorted.length };
    },
    {
      memoizeOptions: {
        resultEqualityCheck: (
          a: { visible: number; total: number },
          b: { visible: number; total: number },
        ) => a.visible === b.visible && a.total === b.total,
      },
    }
  ),
}
