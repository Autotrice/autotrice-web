import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import { makeGameEntry, makePlayerEntry, makePlayerProperties } from '@autotrice/data/testing';
import type { WebClient } from '@autotrice/sockatrice';
import { Event_DraftStartedSchema, Event_DraftStateSchema } from '@autotrice/sockatrice/generated';

import { connectedWithRoomsState, createMockWebClient, makeStoreState, renderWithProviders } from '../../../__test-utils__';
import { resetArenaEventsCache } from '../../../feature-widgets/arena-events/arenaEvents';
import { parseCube } from './DraftEventPanel';
import GameLobby from '../GameLobby';

const navigateSpy = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateSpy };
});
vi.mock('../../../feature-widgets/sealed/setPool', () => ({
  fetchDraftableSets: vi.fn(() => Promise.resolve([
    { code: 'fra', name: 'Fracture', releasedAt: '2026-01-01' },
    { code: 'eoe', name: 'Edge of Eternities', releasedAt: '2026-02-01' },
  ])),
  fetchPrereleaseSets: vi.fn(() => Promise.resolve([
    { code: 'fra', name: 'Fracture', releasedAt: '2026-01-01' },
    { code: 'eoe', name: 'Edge of Eternities', releasedAt: '2026-02-01' },
  ])),
  // the pack-opening effect is not under test here: never resolve it
  fetchSetPool: vi.fn(() => new Promise(() => {})),
}));

function draftState(hostId = 1) {
  const entry = makeGameEntry({
    hostId,
    localPlayerId: 1,
    started: false,
    players: {
      1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }) }),
      2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2, userInfo: { name: 'Bob' } }) }),
    },
    seatOrder: [1, 2],
  });
  entry.info.maxPlayers = 8;
  entry.info.draftEvent = true;
  entry.info.commanderRules = true;
  entry.info.roomId = 1;
  return makeStoreState({
    ...connectedWithRoomsState,
    server: { ...connectedWithRoomsState.server, backendDecks: { root: { items: [] } } },
    games: { games: { 1: entry } },
  });
}

function renderDraft(hostId = 1) {
  const webClient = createMockWebClient() as unknown as WebClient;
  const utils = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: draftState(hostId), webClient });
  return { ...utils, webClient };
}

const started = (setCode = 'fra') => games.Actions.draftStarted({
  gameId: 1,
  started: create(Event_DraftStartedSchema, { setCode, packs: 3, seat: ['Alice', 'Bob'] }),
});

describe('GameLobby — Draft Commander', () => {
  it('notes an Arena event for the picked set without disabling anything', async () => {
    const now = Date.now();
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: '/arena-events.json' } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{
        setCode: 'FRA',
        format: 'draft',
        name: 'Fracture Quick Draft',
        start: new Date(now - 86_400_000).toISOString(),
        end: new Date(now + 86_400_000).toISOString(),
        url: 'https://magic.wizards.com/en/news/mtg-arena/example',
      }]),
    }));
    try {
      renderDraft();
      expect(await screen.findByRole('note')).toHaveTextContent('ArenaEventNotice.active');
      expect(screen.getByRole('link', { name: /ArenaEventNotice\.link/ }))
        .toHaveAttribute('href', 'https://magic.wizards.com/en/news/mtg-arena/example');
      await waitFor(() => expect(screen.getByRole('button', { name: 'DraftEventPanel.start' })).toBeEnabled());
      expect(screen.getByRole('combobox', { name: 'DraftEventPanel.set' })).toBeEnabled();
      expect(screen.getByRole('radio', { name: 'DraftEventPanel.sourceSet' })).toBeEnabled();
      expect(screen.getByRole('radio', { name: 'DraftEventPanel.sourceCube' })).toBeEnabled();
    } finally {
      delete window.Cockatrice;
      resetArenaEventsCache();
      vi.unstubAllGlobals();
    }
  });

  it('offers the draft to the host, and waits for them otherwise', async () => {
    const { unmount } = renderDraft();
    expect(screen.getByRole('region', { name: 'DraftEventPanel.heading' })).toBeInTheDocument();
    expect(screen.getByText('DraftEventPanel.notStarted')).toHaveAttribute('role', 'status');
    await waitFor(() => expect(screen.getByRole('button', { name: 'DraftEventPanel.start' })).toBeEnabled());
    unmount();

    renderDraft(2);
    expect(screen.getByText('DraftEventPanel.waitingHost')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'DraftEventPanel.start' })).toBeNull();
  });

  it('starts the draft with the picked set and says when the server refuses', async () => {
    const { webClient } = renderDraft();
    await waitFor(() => expect(screen.getByRole('button', { name: 'DraftEventPanel.start' })).toBeEnabled());
    vi.mocked(webClient.request.rooms.draftStart).mockResolvedValueOnce({
      ok: false, responseCode: 3, draft: { status: 12, message: 'Too few players.', gameId: 1 } as never,
    });
    fireEvent.click(screen.getByRole('button', { name: 'DraftEventPanel.start' }));
    expect(webClient.request.rooms.draftStart).toHaveBeenCalledWith(1, 1, 'fra', { packs: 3 });
    expect(await screen.findByRole('alert')).toHaveTextContent('Too few players.');
  });

  it('shows the caller\'s pack and sends the pick by index', async () => {
    const { store, webClient } = renderDraft();
    act(() => {
      store.dispatch(started());
      store.dispatch(games.Actions.draftState({
        gameId: 1,
        state: create(Event_DraftStateSchema, { packRound: 1, pickNumber: 1, pack: [{ name: 'Forest' }, { name: 'Island' }] }),
      }));
    });
    expect(screen.getByText('DraftEventPanel.round')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Island'));
    expect(webClient.request.rooms.draftPick).toHaveBeenCalledWith(1, 1, 1);
  });

  it('shows the finished pool and links to the deck builder', () => {
    const { store } = renderDraft();
    act(() => {
      store.dispatch(started());
      store.dispatch(games.Actions.draftState({
        gameId: 1,
        state: create(Event_DraftStateSchema, {
          complete: true,
          packRound: 3,
          pickNumber: 15,
          pool: [{ name: 'Forest' }, { name: 'Forest' }, { name: 'Sol Ring' }],
        }),
      }));
    });
    expect(screen.getByText('DraftEventPanel.yourPool')).toBeInTheDocument();
    expect(screen.getAllByText(/Sol Ring/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'DraftEventPanel.buildDeck' }));
    expect(navigateSpy).toHaveBeenLastCalledWith('/decks?draftPool=1&game=1&draftCommander=1');
  });

  it('lets the host resolve a departed player\'s pick', () => {
    const state = draftState();
    delete state.games.games[1].players[2];
    state.games.games[1].seatOrder = [1];
    const webClient = createMockWebClient() as unknown as WebClient;
    const { store } = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    act(() => {
      store.dispatch(started());
    });
    fireEvent.click(screen.getByRole('button', { name: 'DraftEventPanel.resolve' }));
    expect(webClient.request.rooms.draftPick).toHaveBeenCalledWith(1, 1, 0, 'Bob');
  });

  it('shows no deck or ready controls while the draft runs', () => {
    const { store } = renderDraft();
    act(() => {
      store.dispatch(started());
    });
    expect(screen.queryByText('GameLobby.deck.heading')).toBeNull();
  });
});

describe('parseCube', () => {
  it('reads one card per line, counts, and skips blanks and comments', () => {
    expect(parseCube('Sol Ring\n2 Forest\n\n# a comment\n3  Island ')).toEqual([
      { name: 'Sol Ring' },
      { name: 'Forest' },
      { name: 'Forest' },
      { name: 'Island' },
      { name: 'Island' },
      { name: 'Island' },
    ]);
  });

  it('caps the list', () => {
    expect(parseCube('10 Forest', 4)).toHaveLength(4);
  });
});
