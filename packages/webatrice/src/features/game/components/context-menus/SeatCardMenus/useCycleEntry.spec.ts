import { createElement, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { act, renderHook, waitFor } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { ZoneName, type CardAbility, type CardSupport } from '@autotrice/sockatrice';
import { games, type GamesState } from '@autotrice/data';
import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeZoneEntry } from '@autotrice/data/testing';

import { createMockWebClient } from '../../../../../__test-utils__/mockWebClient';
import { makeReduxWebClientHookWrapper } from '../../../../../__test-utils__/makeHookWrapper';
import { testI18n } from '../../../../../__test-utils__/renderWithProviders';
import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { ContextMenuItem } from '../ContextMenu/ContextMenu';
import { cyclingAbilities, useCycleEntry } from './useCycleEntry';

const labels = (items: ContextMenuItem[]): string[] =>
  items.flatMap((item) => ('label' in item ? [item.label] : []));

const ability = (over: Partial<CardAbility>): CardAbility => ({
  index: 0,
  text: '',
  cost: '',
  isManaAbility: false,
  isCycling: false,
  zone: 'table',
  abilityKey: '',
  automated: true,
  reason: '',
  ...over,
});

const support = (abilities: CardAbility[], faceNames: string[] = ['Grizzly Bears']): CardSupport => ({
  status: abilities.length > 0 ? 'automated' : 'no_script',
  reasons: [],
  summary: '',
  faceNames,
  abilities,
  altCosts: [],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function setup({
  enabled = true,
  target = { cardId: 7, name: 'Grizzly Bears' } as { cardId: number; name: string } | undefined,
  opponentTable = [makeCard({ id: 50, name: 'Cycling Grantor' })],
  setupMock,
}: {
  enabled?: boolean;
  target?: { cardId: number; name: string } | undefined;
  opponentTable?: ReturnType<typeof makeCard>[];
  setupMock?: (query: ReturnType<typeof vi.fn>) => void;
} = {}) {
  const game = makeGameEntry({
    started: true,
    localPlayerId: 1,
    players: {
      1: makePlayerEntry({
        properties: makePlayerProperties({ playerId: 1 }),
        zones: {
          [ZoneName.HAND]: makeZoneEntry({ name: ZoneName.HAND, cards: [makeCard({ id: 7, name: 'Grizzly Bears' })] }),
          [ZoneName.TABLE]: makeZoneEntry({ name: ZoneName.TABLE }),
        },
      }),
      2: makePlayerEntry({
        properties: makePlayerProperties({ playerId: 2 }),
        zones: {
          [ZoneName.TABLE]: makeZoneEntry({ name: ZoneName.TABLE, cards: opponentTable }),
        },
      }),
    },
  });
  const webClient = createMockWebClient();
  const queryMock = vi.mocked(webClient.request.game.queryCardSupport);
  setupMock?.(queryMock);
  const gamesState: GamesState = { games: { 1: game }, pings: {} };
  const { Wrapper: ReduxWrapper, store } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: gamesState },
    webClient,
  });
  const Wrapper = ({ children }: { children: ReactNode }) =>
    createElement(I18nextProvider, { i18n: testI18n }, createElement(ReduxWrapper, null, children));
  const onDone = vi.fn();
  const hook = renderHook(
    ({ isEnabled, tgt }) => useCycleEntry({ gameId: 1, enabled: isEnabled, target: tgt, onDone }),
    { wrapper: Wrapper, initialProps: { isEnabled: enabled, tgt: target } },
  );
  return { ...hook, store, webClient, queryMock, onDone };
}

describe('cyclingAbilities', () => {
  it('keeps the server-reported automated cycling abilities, plain and type', () => {
    const list = [
      ability({ index: 0, text: 'Cycling {2}', isCycling: true }),
      ability({ index: 1, text: 'Plainscycling {1}', isCycling: true }),
      ability({ index: 2, text: 'Draw a card.' }),
    ];
    expect(cyclingAbilities(list).map((a) => a.index)).toEqual([0, 1]);
  });

  it('drops non-automated cycling and returns nothing when the server reports no abilities', () => {
    expect(cyclingAbilities([ability({ isCycling: true, automated: false })])).toEqual([]);
    expect(cyclingAbilities([])).toEqual([]);
  });
});

describe('useCycleEntry', () => {
  it('offers granted Cycling for a hand card by querying with cardId (including 0) and activates on click', async () => {
    const granted = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true, abilityKey: 'G:1:2:AB' });
    const { result, webClient, queryMock, onDone } = setup({
      target: { cardId: 0, name: 'Grizzly Bears' },
      setupMock: (q) => q.mockResolvedValue(support([granted])),
    });

    await waitFor(() => expect(labels(result.current)).toEqual(['Cycle']));
    expect(queryMock).toHaveBeenCalledWith(1, { cardName: 'Grizzly Bears', cardId: 0 });

    const firstItem = result.current[0];
    act(() => {
      if ('onClick' in firstItem) {
        firstItem.onClick?.();
      }
    });
    expect(webClient.request.game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 0, abilityIndex: 0, cycle: true, abilityKey: 'G:1:2:AB', payCost: true },
      expect.any(Function),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('passes cardId on multi-face fallback queries', async () => {
    const granted = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true });
    const { result, queryMock } = setup({
      target: { cardId: 7, name: 'Fire // Ice' },
      setupMock: (q) =>
        q
          .mockResolvedValueOnce(support([], ['Fire', 'Ice']))
          .mockResolvedValueOnce(support([granted], ['Fire'])),
    });

    await waitFor(() => expect(labels(result.current)).toEqual(['Cycle']));
    expect(queryMock).toHaveBeenNthCalledWith(1, 1, { cardName: 'Fire // Ice', cardId: 7 });
    expect(queryMock).toHaveBeenNthCalledWith(2, 1, { cardName: 'Fire // Ice', cardId: 7, faceName: 'Fire // Ice' });
  });

  it('drops the granted entry when a battlefield change removes the source', async () => {
    const granted = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true });
    const next = deferred<CardSupport | null>();
    const { result, store, queryMock } = setup({
      setupMock: (q) =>
        q
          .mockResolvedValueOnce(support([granted]))
          .mockReturnValueOnce(next.promise),
    });

    await waitFor(() => expect(labels(result.current)).toEqual(['Cycle']));

    act(() => {
      store.dispatch(
        games.Actions.cardRemovedFromZone({ gameId: 1, playerId: 2, zoneName: ZoneName.TABLE, cardId: 50 }),
      );
    });

    // Stale granted Cycling clears immediately on board change before the refetch resolves.
    expect(result.current).toEqual([]);
    await waitFor(() => expect(queryMock).toHaveBeenCalledTimes(2));

    await act(async () => {
      next.resolve(support([]));
      await next.promise;
    });
    expect(result.current).toEqual([]);
  });

  it('ignores a late answer from an older board revision', async () => {
    const first = deferred<CardSupport | null>();
    const second = deferred<CardSupport | null>();
    const granted = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true });

    const { result, store, queryMock } = setup({
      setupMock: (q) =>
        q
          .mockReturnValueOnce(first.promise)
          .mockReturnValueOnce(second.promise),
    });

    await waitFor(() => expect(queryMock).toHaveBeenCalledTimes(1));

    act(() => {
      store.dispatch(
        games.Actions.cardRemovedFromZone({ gameId: 1, playerId: 2, zoneName: ZoneName.TABLE, cardId: 50 }),
      );
    });

    await waitFor(() => expect(queryMock).toHaveBeenCalledTimes(2));

    await act(async () => {
      second.resolve(support([]));
      await second.promise;
    });
    expect(result.current).toEqual([]);

    await act(async () => {
      first.resolve(support([granted]));
      await first.promise;
    });
    expect(result.current).toEqual([]);
  });

  it('shows printed Cycling once', async () => {
    const printed = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true });
    const { result } = setup({
      target: { cardId: 7, name: 'Astral Drift' },
      setupMock: (q) => q.mockResolvedValue(support([printed], ['Astral Drift'])),
    });

    await waitFor(() => expect(labels(result.current)).toEqual(['Cycle']));
  });

  it('never queries while the menu is closed even when the board changes', async () => {
    const { result, store, queryMock } = setup({ enabled: false });
    expect(result.current).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();

    act(() => {
      store.dispatch(
        games.Actions.cardRemovedFromZone({ gameId: 1, playerId: 2, zoneName: ZoneName.TABLE, cardId: 50 }),
      );
    });

    await Promise.resolve();
    expect(queryMock).not.toHaveBeenCalled();
    expect(result.current).toEqual([]);
  });

  it('disables cycle entries and guards invocation while arrow targeting is active', async () => {
    setTargetingMode(1, 'arrow');
    try {
      const printed = ability({ index: 0, text: 'Cycling {2}', cost: '2', isCycling: true });
      const { result, webClient } = setup({
        target: { cardId: 7, name: 'Astral Drift' },
        setupMock: (q) => q.mockResolvedValue(support([printed], ['Astral Drift'])),
      });
      await waitFor(() => expect(result.current).toHaveLength(1));
      const item = result.current[0] as Exclude<ContextMenuItem, { divider: true }>;
      expect(item).toMatchObject({
        disabled: true,
        disabledReason: 'Finish or skip targeting first',
      });
      act(() => item.onClick?.());
      expect(webClient.request.game.activateAbility).not.toHaveBeenCalled();
    } finally {
      setTargetingMode(1, null);
    }
  });
});
