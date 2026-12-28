import { create } from '@bufbuild/protobuf';
import { fireEvent, screen } from '@testing-library/react';
import { Phase } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { getArmedDefender, getBlockPick } from '../../hooks/combatPickStore';
import { GameIdProvider } from '../ui/GameIdContext';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import { GameViewportProvider, type GameViewportContextValue } from '../ui/GameViewportContext';
import PermanentActionBar from '../ui/PlayerBoard/PermanentActionBar';
import { PlayerSeatProvider } from '../ui/PlayerBoard/PlayerSeatContext';
import CombatBar from './CombatBar';

vi.mock('../context-menus/SeatCardMenus/useCardSupportAbilities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../context-menus/SeatCardMenus/useCardSupportAbilities')>()),
  useCardSupportAbilities: () => [],
}));
vi.mock('../context-menus/SeatCardMenus/useAbilityBoardRevision', () => ({ useAbilityBoardRevision: () => '' }));

const VIEWPORT: GameViewportContextValue = {
  viewport: 'desktop',
  isMobile: false,
  isTablet: false,
  isCompact: false,
  isCoarsePointer: false,
  dockDrawerOpen: false,
  setDockDrawerOpen: vi.fn(),
  toggleDockDrawer: vi.fn(),
};

const CREATURE = 5;
const OTHER_CREATURE = 6;
const LAND = 7;

/** The combat bar beside the selected creature's action bar, with the local player's creatures and land on the table. */
function setup(step: 'attack' | 'block') {
  const blocking = step === 'block';
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [
      { playerId: 1, name: 'Alice' },
      { playerId: 2, name: 'Bob', table: [makeCard({ id: 3, name: 'Ogre', pt: '3/3' })] },
    ],
  });
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = true;
  game.activePlayerId = blocking ? 2 : 1;
  game.activePhase = blocking ? Phase.DeclareBlockers : Phase.DeclareAttackers;
  if (blocking) {
    game.combat = create(ServerInfo_CombatSchema, {
      attackersConfirmed: true,
      attack: [{ attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1 }],
    });
  }
  const bear = { id: String(CREATURE), name: 'Bear', scryfallId: 'ghi', tapped: false, pt: '2/2' };
  const seat = {
    isSelf: true,
    canAct: true,
    menuOwnerId: 1,
    cardMetaByName: new Map(),
    battlefieldDisplayList: [bear],
    selection: { zone: 'battlefield', ids: new Set([bear.id]) },
    cardOps: { forSelection: () => null },
    openSeatCardMenu: vi.fn(),
  } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];
  const webClient = createMockWebClient();
  renderWithProviders(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={false}>
        <GameViewportProvider value={VIEWPORT}>
          <PlayerSeatProvider value={seat}>
            <CombatBar />
            <PermanentActionBar />
            {[CREATURE, OTHER_CREATURE, LAND].map((id) => (
              <div key={id} data-testid={`card-${id}`} data-card-id={id} data-card-owner={1} data-card-zone="table" />
            ))}
          </PlayerSeatProvider>
        </GameViewportProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
    { preloadedState, webClient },
  );
  return webClient.request.game;
}

const toggleCollapse = () => fireEvent.click(screen.getByTestId('combat-collapse-toggle'));

/** Choose Block/Attack on the selected creature's action bar, then the attacker/defender. */
function pickFromActionBar(step: 'attack' | 'block') {
  // The action bar is visibility-hidden without layout, so query it with `hidden`.
  fireEvent.click(screen.getByRole('button', { name: `PermanentActionBar.${step}`, hidden: true }));
  fireEvent.click(screen.getByRole('menuitem', { name: step === 'block' ? 'Ogre' : 'Bob', hidden: true }));
}

describe('CombatBar collapsed, with a combat pick', () => {
  it('opens the bar when a block pick starts from the action bar, and the next creature clicked blocks', () => {
    const game = setup('block');
    toggleCollapse();

    pickFromActionBar('block');

    expect(getBlockPick(1)).not.toBeNull();
    expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
    expect(screen.getByTestId('combat-bar-detail')).toBeVisible();
    fireEvent.click(screen.getByTestId(`card-${OTHER_CREATURE}`));
    expect(vi.mocked(game.declareBlocker).mock.calls.map(([, params]) => params)).toContainEqual(
      expect.objectContaining({ cardId: OTHER_CREATURE, attackerPlayerId: 2, attackerCardId: 3 }),
    );
  });

  it('opens the bar when a defender is armed from the action bar, and the next creature clicked attacks', () => {
    const game = setup('attack');
    toggleCollapse();

    pickFromActionBar('attack');

    expect(getArmedDefender(1)).not.toBeNull();
    expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
    fireEvent.click(screen.getByTestId(`card-${OTHER_CREATURE}`));
    expect(vi.mocked(game.declareAttacker).mock.calls.map(([, params]) => params)).toContainEqual(
      expect.objectContaining({ cardId: OTHER_CREATURE, defenderPlayerId: 2 }),
    );
  });

  it.each(['block', 'attack'] as const)('sends no land to combat when the bar is collapsed with a %s pick active', (step) => {
    const game = setup(step);
    pickFromActionBar(step);

    toggleCollapse();
    fireEvent.click(screen.getByTestId(`card-${LAND}`));

    expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');
    expect(game.declareBlocker).not.toHaveBeenCalled();
    expect(game.declareAttacker).not.toHaveBeenCalled();
  });
});
