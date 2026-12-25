import { createElement, Fragment, type ReactNode } from 'react';
import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { games, Phase } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ServerInfo_CombatSchema, type ServerInfo_Card } from '@autotrice/sockatrice/generated';

import { lookupCardsCached } from '../../../services/cards/catalog/lookup';
import { createMockWebClient, renderWithProviders } from '../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../__test-utils__/seatFixtures';

vi.mock('../../../services/cards/catalog/lookup', async () =>
  (await import('../__test-utils__/unknownCardCatalog')).unknownCardCatalog());
import DefenderChips from '../components/combat/DefenderChips';
import { GameIdProvider } from '../components/ui/GameIdContext';
import { GameSelectionProvider } from '../components/ui/GameSelectionContext';
import { setTargetingMode } from './boardInteractionMode';
import { getArmedDefender } from './combatPickStore';
import { useGameSelection, type GameSelection } from './useGameSelection';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
    { playerId: 3, name: 'Cy' },
  ],
};

type AttackSpec = { attackerPlayerId: number; attackerCardId: number; defenderPlayerId: number; defenderCardId: number };

function card(owner: number, id: number, zone = 'table') {
  return createElement('div', {
    key: `${owner}-${zone}-${id}`,
    'data-testid': `card-${owner}-${zone}-${id}`,
    'data-card-id': id,
    'data-card-owner': owner,
    'data-card-zone': zone,
  });
}

function setup(options: { attack?: AttackSpec[]; selected?: string[]; table?: ServerInfo_Card[]; liveSelection?: boolean } = {}) {
  liveSelection = null;
  const preloadedState = buildSeatGameState({
    ...SPEC,
    seats: SPEC.seats.map((seat, index) => (index === 0 && options.table ? { ...seat, table: options.table } : seat)),
  });
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = true;
  game.activePlayerId = 1;
  game.activePhase = Phase.DeclareAttackers;
  if (options.attack) {
    game.combat = create(ServerInfo_CombatSchema, { attack: options.attack });
  }
  const webClient = createMockWebClient();
  const selected = new Set(options.selected ?? []);
  const content = createElement(Fragment, null,
    createElement(DefenderChips),
    card(1, 5), card(1, 6), card(2, 9), card(1, 4, 'hand'),
    createElement('div', { 'data-testid': 'stray' }),
    createElement('span', { 'data-testid': 'bob-life', 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': 2 }),
    createElement('span', { 'data-testid': 'self-life', 'data-arrow-target-kind': 'player', 'data-arrow-target-player-id': 1 }),
  );
  const selectionProvider = options.liveSelection
    ? createElement(LiveSelectionHost, null, content)
    : createElement(GameSelectionProvider, {
      selectedCardKeys: selected,
      setSelectedCardKeys: () => undefined,
      children: content,
    });
  const utils = renderWithProviders(
    createElement(GameIdProvider, { value: 1 }, selectionProvider),
    { preloadedState, webClient },
  );
  return { ...utils, declare: vi.mocked(webClient.request.game.declareAttacker) };
}

let liveSelection: GameSelection | null = null;

function LiveSelectionHost({ children }: { children: ReactNode }) {
  const selection = useGameSelection();
  liveSelection = selection;
  return createElement(GameSelectionProvider, { ...selection, children });
}

const arm = (id: number) => fireEvent.click(screen.getByTestId(`defender-chip-${id}`));
const clickCard = (owner: number, id: number, zone = 'table') =>
  fireEvent.click(screen.getByTestId(`card-${owner}-${zone}-${id}`));

describe('useCombatPick', () => {
  it('arms and disarms a defender from its chip', () => {
    setup();
    arm(2);
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('defender-chip-3')).toHaveAttribute('aria-pressed', 'false');
    arm(2);
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'false');
    expect(getArmedDefender(1)).toBeNull();
  });

  it('does nothing to clicks while nothing is armed', () => {
    const { declare } = setup();
    clickCard(1, 5);
    expect(declare).not.toHaveBeenCalled();
  });

  it('declares an own creature at the armed defender, then removes it on the next click', () => {
    const { declare, store } = setup();
    arm(2);
    clickCard(1, 5);
    expect(declare).toHaveBeenLastCalledWith(
      1,
      { cardId: 5, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
    act(() => {
      store.dispatch(games.Actions.combatChanged({
        gameId: 1,
        combat: create(ServerInfo_CombatSchema, {
          attack: [{ attackerPlayerId: 1, attackerCardId: 5, defenderPlayerId: 2, defenderCardId: -1 }],
        }),
      }));
    });
    clickCard(1, 5);
    expect(declare).toHaveBeenLastCalledWith(1, { cardId: 5, remove: true });
  });

  it('redeclares a creature that attacks another defender', () => {
    const { declare } = setup({
      attack: [{ attackerPlayerId: 1, attackerCardId: 5, defenderPlayerId: 3, defenderCardId: -1 }],
    });
    arm(2);
    clickCard(1, 5);
    expect(declare).toHaveBeenCalledTimes(1);
    expect(declare).toHaveBeenCalledWith(
      1,
      { cardId: 5, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
  });

  it('sends every selected own battlefield card when a chip is clicked', () => {
    const { declare } = setup({ selected: ['1-table-5', '1-table-6', '2-table-9', '1-hand-4'] });
    arm(2);
    expect(declare).toHaveBeenCalledTimes(2);
    expect(declare).toHaveBeenCalledWith(
      1,
      { cardId: 5, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
    expect(declare).toHaveBeenCalledWith(
      1,
      { cardId: 6, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
    expect(getArmedDefender(1)).toBeNull();
  });

  it('leaves summoning-sick creatures out of a multi-card attack but declares the rest (#1763)', () => {
    const { declare } = setup({
      selected: ['1-table-5', '1-table-6'],
      table: [
        makeCard({ id: 5, name: 'Sick Bears', summoningSick: true, hasHaste: false }),
        makeCard({ id: 6, name: 'Ready Bears' }),
      ],
    });
    arm(2);
    expect(declare).toHaveBeenCalledTimes(1);
    expect(declare).toHaveBeenCalledWith(
      1,
      { cardId: 6, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
    expect(getArmedDefender(1)).toBeNull();
  });

  it('declares a summoning-sick creature that has haste (#1763)', () => {
    const { declare } = setup({
      selected: ['1-table-5'],
      table: [makeCard({ id: 5, name: 'Hasty Bears', summoningSick: true, hasHaste: true })],
    });
    arm(2);
    expect(declare).toHaveBeenCalledWith(
      1,
      { cardId: 5, defenderPlayerId: 2, defenderCardId: -1, force: false },
      { onSuccess: expect.any(Function) },
    );
  });

  it('stays armed when every selected creature is summoning sick (#1763)', () => {
    const { declare } = setup({
      selected: ['1-table-5'],
      table: [makeCard({ id: 5, name: 'Sick Bears', summoningSick: true })],
    });
    arm(2);
    expect(declare).not.toHaveBeenCalled();
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('passes stray clicks through and stays armed', () => {
    const { declare } = setup();
    arm(2);
    const onClick = vi.fn();
    window.addEventListener('click', onClick);
    fireEvent.click(screen.getByTestId('stray'));
    clickCard(2, 9);
    clickCard(1, 4, 'hand');
    fireEvent.click(screen.getByTestId('self-life'));
    window.removeEventListener('click', onClick);
    expect(onClick).toHaveBeenCalledTimes(4);
    expect(declare).not.toHaveBeenCalled();
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('consumes a click on an own card so nothing else sees it', () => {
    setup();
    arm(2);
    const onClick = vi.fn();
    window.addEventListener('click', onClick);
    clickCard(1, 5);
    window.removeEventListener('click', onClick);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('re-arms to another opponent when their player target is clicked', () => {
    const { declare } = setup();
    arm(3);
    fireEvent.click(screen.getByTestId('bob-life'));
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('defender-chip-3')).toHaveAttribute('aria-pressed', 'false');
    expect(declare).not.toHaveBeenCalled();
  });

  it('does not toggle a card after a drag', () => {
    const { declare } = setup();
    arm(2);
    const el = screen.getByTestId('card-1-table-5');
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.click(el, { clientX: 60, clientY: 10 });
    expect(declare).not.toHaveBeenCalled();
  });

  it('declares on a finger tap that drifts a few pixels, but not on a mouse click that moves as far', () => {
    const { declare } = setup();
    arm(2);
    const el = screen.getByTestId('card-1-table-5');
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10, button: 0, pointerType: 'mouse' });
    fireEvent.click(el, { clientX: 17, clientY: 14 });
    expect(declare).not.toHaveBeenCalled();
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10, button: 0, pointerType: 'touch' });
    fireEvent.click(el, { clientX: 17, clientY: 14 });
    expect(declare).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ cardId: 5, defenderPlayerId: 2 }),
      { onSuccess: expect.any(Function) },
    );
  });

  it('still treats a finger swipe past the touch slop as a drag', () => {
    const { declare } = setup();
    arm(2);
    const el = screen.getByTestId('card-1-table-5');
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10, button: 0, pointerType: 'touch' });
    fireEvent.click(el, { clientX: 10, clientY: 22 });
    expect(declare).not.toHaveBeenCalled();
  });

  it('disarms on Escape and only consumes Escape while armed', () => {
    setup();
    const idle = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    window.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);
    arm(2);
    const armed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(armed);
    });
    expect(armed.defaultPrevented).toBe(true);
    expect(screen.getByTestId('defender-chip-2')).toHaveAttribute('aria-pressed', 'false');
  });

  it('disarms combat on Escape before clearing the selection', () => {
    setup({ liveSelection: true });
    arm(2);
    act(() => liveSelection?.setSelectedCardKeys(new Set(['1-table-5'])));

    const first = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(first);
    });
    expect(first.defaultPrevented).toBe(true);
    expect(getArmedDefender(1)).toBeNull();
    expect(liveSelection?.selectedCardKeys.size).toBe(1);

    const second = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    act(() => {
      window.dispatchEvent(second);
    });
    expect(liveSelection?.selectedCardKeys.size).toBe(0);
  });

  it('disarms when the player can no longer declare', () => {
    const { store } = setup();
    arm(2);
    expect(getArmedDefender(1)).not.toBeNull();
    act(() => {
      store.dispatch(games.Actions.activePhaseSet({ gameId: 1, phase: Phase.DeclareBlockers }));
    });
    expect(getArmedDefender(1)).toBeNull();
    expect(screen.queryByTestId('defender-chips')).not.toBeInTheDocument();
  });

  it('yields the click to a pending arrow pick (targeting beats declaring)', () => {
    const { declare } = setup();
    arm(2);
    act(() => setTargetingMode(1, 'arrow'));
    clickCard(1, 5);
    expect(declare).not.toHaveBeenCalled();
    act(() => setTargetingMode(1, null));
    clickCard(1, 5);
    expect(declare).toHaveBeenCalledTimes(1);
  });

  it('re-arms to an opponent planeswalker when clicked while armed, and declares creatures against it', async () => {
    const prevImpl = vi.mocked(lookupCardsCached).getMockImplementation();
    vi.mocked(lookupCardsCached).mockResolvedValue(new Map([
      ['Jace Beleren', { found: true, source: 'dexie', name: 'Jace Beleren', typeLine: 'Legendary Planeswalker — Jace', printings: [] }],
    ]));
    try {
      const preloadedState = buildSeatGameState({
        localPlayerId: 1,
        seats: [
          { playerId: 1, name: 'Alice', table: [makeCard({ id: 5, name: 'Grizzly Bears' })] },
          { playerId: 2, name: 'Bob', table: [makeCard({ id: 9, name: 'Jace Beleren' })] },
          { playerId: 3, name: 'Cy' },
        ],
      });
      const game = preloadedState.games.games[1];
      game.started = true;
      game.info.automateCardEffects = true;
      game.activePlayerId = 1;
      game.activePhase = Phase.DeclareAttackers;

      const webClient = createMockWebClient();
      renderWithProviders(
        createElement(GameIdProvider, { value: 1 },
          createElement(GameSelectionProvider, {
            selectedCardKeys: new Set<string>(),
            setSelectedCardKeys: () => undefined,
            children: createElement(Fragment, null, createElement(DefenderChips), card(1, 5), card(2, 9)),
          })),
        { preloadedState, webClient },
      );

      const walkerChip = await waitFor(() => screen.getByTestId('defender-chip-2-9'));
      arm(3);
      await waitFor(() => {
        clickCard(2, 9);
        expect(walkerChip).toHaveAttribute('aria-pressed', 'true');
      });
      expect(getArmedDefender(1)).toEqual({ playerId: 2, cardId: 9, owner: 1 });

      clickCard(1, 5);
      expect(vi.mocked(webClient.request.game.declareAttacker)).toHaveBeenCalledWith(1, {
        cardId: 5,
        defenderPlayerId: 2,
        defenderCardId: 9,
        force: false,
      }, { onSuccess: expect.any(Function) });
    } finally {
      if (prevImpl) {
        vi.mocked(lookupCardsCached).mockImplementation(prevImpl);
      }
    }
  });
});
