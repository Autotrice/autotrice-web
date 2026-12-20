import { create } from '@bufbuild/protobuf';
import { fireEvent, screen } from '@testing-library/react';
import { Phase } from '@autotrice/data';
import { makeCard, makeCounter } from '@autotrice/data/testing';
import { Command_ConfirmCombat_Step, ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import AttackSummary, { parsePower } from './AttackSummary';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    {
      playerId: 1,
      name: 'Alice',
      table: [
        makeCard({ id: 3, name: 'Atraxa', pt: '4/4' }),
        makeCard({ id: 4, name: 'Soldier', pt: '1/1' }),
        makeCard({ id: 5, name: 'Soldier', pt: '1/1' }),
        makeCard({ id: 6, name: 'Wurm', pt: '*/*' }),
      ],
    },
    {
      playerId: 2,
      name: 'Bob',
      life: 31,
      table: [makeCard({ id: 20, name: 'Jace', pt: '' })],
    },
  ],
};

const atk = (cardId: number, defenderPlayerId = 2, defenderCardId = -1) => ({
  attackerPlayerId: 1, attackerCardId: cardId, defenderPlayerId, defenderCardId,
});

function renderSummary(options: {
  automateCardEffects?: boolean;
  phase?: number;
  attacks?: ReturnType<typeof atk>[];
  cmdr?: number;
} = {}) {
  const { automateCardEffects = true, phase = Phase.DeclareAttackers, attacks = [], cmdr } = options;
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = automateCardEffects;
  game.activePlayerId = 1;
  game.activePhase = phase;
  game.combat = create(ServerInfo_CombatSchema, { attack: attacks });
  if (cmdr != null) {
    game.players[2].counters[50] = makeCounter({ id: 50, name: 'Cmdr dmg: Atraxa (Alice)', count: cmdr });
    game.players[2].counters[51] = makeCounter({ id: 51, name: 'Cmdr dmg: Other (Carol)', count: 7 });
  }
  const webClient = createMockWebClient();
  renderWithProviders(
    <GameIdProvider value={1}><AttackSummary /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return webClient.request.game;
}

describe('AttackSummary', () => {
  it('parses power from P/T', () => {
    expect(parsePower('3/4')).toBe(3);
    expect(parsePower('*/4')).toBeUndefined();
    expect(parsePower('')).toBeUndefined();
  });

  it('groups attacks by defender with duplicates collapsed and power totals', () => {
    renderSummary({ attacks: [atk(3), atk(4), atk(5), atk(4, 2, 20)] });
    const rows = screen.getAllByTestId('attack-summary-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Bob (31 life): Atraxa, Soldier ×2, 6 damage');
    expect(rows[1]).toHaveTextContent('Jace (Bob): Soldier, 1 damage');
  });

  it('marks totals with unknown power', () => {
    renderSummary({ attacks: [atk(3), atk(6)] });
    expect(screen.getByTestId('attack-summary-row')).toHaveTextContent('Atraxa, Wurm, 4+ damage (some power unknown)');
  });

  it('shows only my commander damage to the defender', () => {
    renderSummary({ attacks: [atk(3)], cmdr: 21 });
    expect(screen.getByTestId('attack-summary-row')).toHaveTextContent('21 commander damage so far');
    expect(screen.getByTestId('attack-summary-row')).not.toHaveTextContent('28');
  });

  it('clears each attack', () => {
    const game = renderSummary({ attacks: [atk(3), atk(4)] });
    fireEvent.click(screen.getByTestId('attack-summary-clear'));
    expect(game.declareAttacker).toHaveBeenCalledTimes(2);
    expect(game.declareAttacker).toHaveBeenCalledWith(1, { cardId: 3, remove: true });
    expect(game.declareAttacker).toHaveBeenCalledWith(1, { cardId: 4, remove: true });
  });

  it('has no second confirm button; the bar confirm locks the attackers', () => {
    renderSummary({ attacks: [atk(3)] });
    expect(screen.queryByTestId('attack-summary-skip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('attack-summary-attack')).not.toBeInTheDocument();
  });

  it('skips combat with no attackers', () => {
    const game = renderSummary();
    fireEvent.click(screen.getByTestId('attack-summary-skip'));
    expect(game.confirmCombat).toHaveBeenCalledWith(1, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm: false });
  });

  it('is hidden outside the declare step and without automation', () => {
    renderSummary({ phase: Phase.FirstMain, attacks: [atk(3)] });
    expect(screen.queryByTestId('attack-summary')).not.toBeInTheDocument();
  });

  it('is hidden when automation is off', () => {
    renderSummary({ automateCardEffects: false });
    expect(screen.queryByTestId('attack-summary')).not.toBeInTheDocument();
  });
});
