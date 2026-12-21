import { create } from '@bufbuild/protobuf';
import { fireEvent, screen, act } from '@testing-library/react';
import { games, Phase } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { Command_ConfirmCombat_Step, ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { getBlockPick, setBlockPick } from '../../hooks/combatPickStore';
import { GameIdProvider } from '../ui/GameIdContext';
import BlockPanel from './BlockPanel';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice', table: [makeCard({ id: 7, name: 'Wall', pt: '0/4' })] },
    { playerId: 2, name: 'Bob', table: [
      makeCard({ id: 3, name: 'Atraxa', pt: '4/4' }),
      makeCard({ id: 4, name: 'Bear', pt: '2/2' }),
      makeCard({ id: 5, name: 'Wurm', pt: '*/*' }),
      makeCard({ id: 6, name: 'Viper', pt: '1/1', counterList: [{ id: 120, counterType: 'Deathtouch', value: 1 }] }),
      makeCard({ id: 8, name: 'Panther', pt: '3/3', grantedKeywords: ['Deathtouch'] }),
      makeCard({ id: 9, name: 'Kite', pt: '1/1', grantedKeywords: ['Flying'] }),
      makeCard({ id: 10, name: 'Hidden', pt: '2/2', faceDown: true, grantedKeywords: ['Deathtouch'] }),
    ] },
    { playerId: 3, name: 'Carol' },
  ],
};

const atk = (cardId: number, defenderPlayerId: number, blocker: { playerId: number; cardId: number }[] = []) => ({
  attackerPlayerId: 2, attackerCardId: cardId, defenderPlayerId, defenderCardId: -1, blocker,
});

function renderPanel(attack: ReturnType<typeof atk>[], blockersConfirmedPlayerId: number[] = []) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = true;
  game.activePlayerId = 2;
  game.activePhase = Phase.DeclareBlockers;
  game.combat = create(ServerInfo_CombatSchema, { attackersConfirmed: true, attack, blockersConfirmedPlayerId });
  const webClient = createMockWebClient();
  const { store } = renderWithProviders(
    <GameIdProvider value={1}>
      <BlockPanel />
      <div data-testid="wall" data-card-id={7} data-card-owner={1} data-card-zone="table" />
    </GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...webClient.request.game, store };
}

describe('BlockPanel', () => {
  afterEach(() => setBlockPick(1, null));

  it('lists only the attacks aimed at the local defender and mentions the rest on one line', () => {
    renderPanel([atk(3, 1), atk(4, 3)]);
    expect(screen.getAllByTestId('block-row')).toHaveLength(1);
    expect(screen.getByTestId('block-also')).toHaveTextContent('Also: Bear attacks Carol');
  });

  it('tags an attacker with a deathtouch counter, and no other', () => {
    renderPanel([atk(6, 1), atk(3, 1)]);
    const rows = screen.getAllByTestId('block-row-pick');
    expect(rows[0]).toHaveTextContent('Viper · 1 powerdeathtouch');
    expect(screen.getAllByTestId('block-row-deathtouch')).toHaveLength(1);
  });

  it('tags server-granted deathtouch, but not other granted keywords or a face-down card', () => {
    renderPanel([atk(8, 1), atk(9, 1), atk(10, 1)]);
    const rows = screen.getAllByTestId('block-row-pick');
    expect(rows[0]).toHaveTextContent('deathtouch');
    expect(rows[1]).not.toHaveTextContent('deathtouch');
    expect(rows[2]).not.toHaveTextContent('deathtouch');
    expect(screen.getAllByTestId('block-row-deathtouch')).toHaveLength(1);
  });

  it('sums the power of unblocked attacks', () => {
    renderPanel([atk(3, 1), atk(4, 1, [{ playerId: 1, cardId: 7 }])]);
    expect(screen.getByTestId('block-taking')).toHaveTextContent('Taking 4 if nothing changes');
  });

  it('tracks a P/T change made after the combat started', () => {
    const game = renderPanel([atk(3, 1)]);
    expect(screen.getByTestId('block-row-pick')).toHaveTextContent('4 power');
    expect(screen.getByTestId('block-taking')).toHaveTextContent('Taking 4 if nothing changes');
    act(() => {
      game.store.dispatch(games.Actions.cardFieldsUpdated({
        gameId: 1, playerId: 2, zoneName: 'table', cardId: 3, fields: { pt: '6/6' },
      }));
    });
    expect(screen.getByTestId('block-row-pick')).toHaveTextContent('6 power');
    expect(screen.getByTestId('block-taking')).toHaveTextContent('Taking 6 if nothing changes');
  });

  it('says so when some power is unknown', () => {
    renderPanel([atk(3, 1), atk(5, 1)]);
    expect(screen.getByTestId('block-taking')).toHaveTextContent('Taking at least 4');
  });

  it('picks an attack row and unpicks it on a second click', () => {
    renderPanel([atk(3, 1)]);
    fireEvent.click(screen.getByTestId('block-row-pick'));
    expect(getBlockPick(1)).toMatchObject({ attackerPlayerId: 2, attackerCardId: 3, owner: 1 });
    expect(screen.getByTestId('block-add-slot')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('block-row-pick'));
    expect(getBlockPick(1)).toBeNull();
  });

  it('blocks with my creature when a finger taps it after picking an attack, even if the tap drifts a little', () => {
    const game = renderPanel([atk(3, 1)]);
    fireEvent.click(screen.getByTestId('block-row-pick'));
    const wall = screen.getByTestId('wall');
    fireEvent.pointerDown(wall, { clientX: 40, clientY: 40, button: 0, pointerType: 'touch' });
    fireEvent.click(wall, { clientX: 46, clientY: 47 });
    expect(game.declareBlocker).toHaveBeenCalledWith(1, expect.objectContaining({
      cardId: 7, attackerPlayerId: 2, attackerCardId: 3,
    }), { onSuccess: expect.any(Function) });
  });

  it('removes one of my blockers from its chip', () => {
    const game = renderPanel([atk(3, 1, [{ playerId: 1, cardId: 7 }])]);
    fireEvent.click(screen.getByTestId('block-blocker-chip'));
    expect(game.declareBlocker).toHaveBeenCalledWith(1, expect.objectContaining({ cardId: 7 }));
    expect(screen.queryByTestId('block-none')).not.toBeInTheDocument();
  });

  it('No blocks confirms the blocks with none declared', () => {
    const game = renderPanel([atk(3, 1)]);
    fireEvent.click(screen.getByTestId('block-none'));
    expect(game.confirmCombat).toHaveBeenCalledWith(
      1,
      { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: false, force: false },
      { onSuccess: expect.any(Function) },
    );
  });

  it('is hidden once the local blocks are confirmed', () => {
    renderPanel([atk(3, 1)], [1]);
    expect(screen.queryByTestId('block-panel')).not.toBeInTheDocument();
  });
});
