import '../../src/polyfills';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { create } from '@bufbuild/protobuf';
import { rooms } from '@autotrice/data';
import { Event_RoomSaySchema, ServerInfo_PlayStateSchema } from '@autotrice/sockatrice/generated';
import { createRoot } from 'react-dom/client';
import { StyledEngineProvider } from '@mui/material/styles';

import { DatatriceProvider, useWebClient, WebClientProvider } from '@autotrice/data/react';
import { makeUser } from '@autotrice/data/testing';
import { extensions, useAppDispatch } from '@app/store';
import { AppThemeProvider } from '@app/components';
import { currentMaxExpandedChats, dispatchChatDock } from '@app/hooks';
import { CLIENT_CONFIG, CLIENT_OPTIONS } from '../../src/clientConfig';
import AppShell from '../../src/AppShell';
import { connected31State, connectedWithRoomsState } from '../../src/__test-utils__/storeFixtures';
import { buildLayoutGame } from './fixture';
import { applyCombatFixture, type CombatMode } from './combatFixture';
import { installFakeRulesServer } from './fakeRulesServer';
import { setCachedDraft } from '../../src/features/decks/deckEditorCache';

import '../../src/i18n';
import '../../src/index.css';

const query = new URLSearchParams(window.location.search);
const players = Number(query.get('players') ?? 4);
const spectator = query.get('as') === 'spectator';
const commander = query.get('commander') === '1';
const stack = query.get('stack') === '1';
const railParam = query.get('rail');
const rail = railParam === '1' ? 1 : railParam === '2' ? 2 : undefined;
const counters = query.get('counters') === '1';
const combatParam = query.get('combat');
const combatMode: CombatMode | undefined = combatParam === 'attack' || combatParam === 'block' || combatParam === 'unblocked'
  ? combatParam : undefined;
const sick = query.get('sick') === '1';
const graveParam = query.get('grave');
const handParam = query.get('hand');
const cardSupport = query.get('support') === '1';
const chatPeers = ['mainman879', 'Bobby4261789', 'Jsiggy54', 'GolbogDoomslay'];

Object.defineProperty(window, 'onbeforeunload', { configurable: true, get: () => null, set: () => undefined });
const route = query.get('route');
window.localStorage.setItem('webatrice.lastRoute', route === 'home' ? '/'
  : route === 'room' ? '/room/1' : route === 'deck' ? '/deck/draft/layout' : '/game/1');
if (route === 'deck') {
  setCachedDraft('layout', { name: '', meta: { v: 1, updatedAt: '2026-10-11T00:00:00Z' }, cards: [], format: '' });
}

const built = buildLayoutGame({
  players, spectator, commander: commander || rail != null, stack, rail, counters, sick,
  grave: graveParam ? Number(graveParam) : undefined,
  hand: handParam ? Number(handParam) : undefined,
  cardSupport,
  dmgSources: query.get('dmgsources') ? Number(query.get('dmgsources')) : undefined, // PREVIEW ONLY
  mana: query.get('mana') === '1', // PREVIEW ONLY
  counterDemo: query.get('counters') === 'demo', // PREVIEW ONLY
  scenario: query.get('typical') === '1' ? 'typical' : query.get('early') === '1' ? 'early' : undefined, // PREVIEW ONLY
});
// manual=1: card automation off, so mana choices are the client's own.
if (query.get('manual') === '1') {
  built.info = { ...built.info, automateCardEffects: false };
}
// details=1: the turn bar shows the turn number, the land plays and a lasting effect, as in a real automated game.
if (query.get('details') === '1') {
  built.turnNumber = 12;
  built.effects = ['Disrupt Decorum: Goad all creatures you don\'t control.'];
  built.players[1]!.properties.playState = create(ServerInfo_PlayStateSchema, { landsPlayed: 0, maxLandPlays: 1 });
}
// control=1: the local player controls the last seat's turn (a "Mindslaver" effect) and plays from that seat.
if (query.get('control') === '1') {
  const controlled = Object.values(built.players).at(-1)!;
  controlled.properties.turnControllerId = 1;
  controlled.properties.userInfo!.name = 'Bartholomew_13';
  built.ownPlayerId = 1;
  built.localPlayerId = controlled.properties.playerId;
  built.activePlayerId = controlled.properties.playerId;
}
const combatGame = combatMode && !spectator ? applyCombatFixture(built, combatMode) : built;
// lobby=1: the same seats before the game starts, so the route shows the pre-game lobby instead of the board.
const game = query.get('lobby') === '1'
  ? { ...combatGame, started: false, info: { ...combatGame.info, started: false } }
  : combatGame;
const self = makeUser({ name: spectator ? 'AzureJay' : 'Alex' });
const seated = Object.values(game.players).map((p) => p.properties.userInfo!);
const users = Object.fromEntries(
  [self, ...chatPeers.map((name) => makeUser({ name })), ...seated].map((u) => [u.name, u]),
);
const base = connected31State as Record<string, Record<string, unknown>>;
const state = {
  ...base,
  server: { ...base.server, user: self, users: { ...(base.server.users as object), ...users } },
  rooms: query.get('route') === 'room' ? {
    ...connectedWithRoomsState.rooms,
    rooms: { 1: { ...connectedWithRoomsState.rooms!.rooms[1], users: Object.fromEntries(
      Array.from({ length: 403 }, (_, index) => {
        const user = makeUser({ name: `person${index}` });
        return [user.name, user];
      }),
    ) } },
    messages: { 1: Array.from({ length: 320 }, (_, index) => ({
      ...create(Event_RoomSaySchema, {
        name: `speaker${index}`,
        message: `speaker${index}: line ${index} https://example.com/${index} @person1 ${'wrapped words '.repeat(index % 5 * 12)}`,
      }),
      id: index + 1000,
      timeReceived: 1,
    })) },
  } : { ...base.rooms, joinedGameIds: { 1: { 1: true } } },
  games: { ...base.games, games: { 1: game } },
};

const keepSession = () => (next: (a: unknown) => unknown) => (a: { type?: string }) =>
  (a.type === 'server/initialized' ? a : next(a));

declare global {
  interface Window {
    layoutHarness: { openChats: (open: number, minimised?: number) => void; closeChats: () => void; say: (message: string) => void };
  }
}
window.layoutHarness = {
  openChats: (open, minimised = 0) => {
    const names = chatPeers.slice(0, open + minimised);
    names.forEach((name) => dispatchChatDock({ type: 'open', name, max: currentMaxExpandedChats(name) }));
    names.slice(0, minimised).forEach((name) => dispatchChatDock({ type: 'minimise', name }));
  },
  closeChats: () => chatPeers.forEach((name) => dispatchChatDock({ type: 'close', name })),
  say: () => undefined,
};

/** With support=1, puts the fake rules server behind the client's game commands before anything on the board can send one. */
function WithRulesServer({ children }: { children: ReactNode }) {
  const client = useWebClient();
  useState(() => (cardSupport ? installFakeRulesServer(client) : null));
  return children;
}

function RoomActions() {
  const dispatch = useAppDispatch();
  useEffect(() => {
    window.layoutHarness.say = (message) => dispatch(rooms.Actions.roomSayReceived({
      roomId: 1, message: { ...create(Event_RoomSaySchema, { name: 'arrival', message }), timeReceived: Date.now() },
    }));
  }, [dispatch]);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <DatatriceProvider extensions={extensions} preloadedState={state as never} additionalMiddleware={[keepSession as never]}>
    <WebClientProvider config={CLIENT_CONFIG} options={CLIENT_OPTIONS}>
      <WithRulesServer>
        <StyledEngineProvider injectFirst>
          <AppThemeProvider>
            <Suspense fallback="loading">
              <RoomActions />
              <AppShell />
            </Suspense>
          </AppThemeProvider>
        </StyledEngineProvider>
      </WithRulesServer>
    </WebClientProvider>
  </DatatriceProvider>,
);
