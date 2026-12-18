import { create } from '@bufbuild/protobuf';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { Phase } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';
import { ServerInfo_PromptSchema, ServerInfo_CombatSchema } from '@cockatrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { createPendingPointerStore } from '../../hooks/pendingPointerStore';
import type { PendingTarget, PendingTargetPicker } from '../../hooks/usePendingTarget';
import { GameIdProvider } from '../ui/GameIdContext';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import { PendingTargetProvider } from '../ui/PendingTargetContext';
import ActionRail from './ActionRail';

function pickerStub(pending: PendingTarget | null): PendingTargetPicker {
  return {
    pending,
    pointer: createPendingPointerStore(),
    startArrow: vi.fn(),
    startAttach: vi.fn(),
    cancel: vi.fn(),
    finish: vi.fn(),
    pick: vi.fn(() => false),
    pickArrowAt: vi.fn(() => false),
    pickAttachTarget: vi.fn(() => false),
  };
}

function renderRail(opts: {
  prompt?: 'self' | 'other';
  combat?: boolean;
  readOnly?: boolean;
  defending?: boolean;
  pending?: PendingTarget | null;
} = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = true;
  game.activePlayerId = 1;
  game.activePhase = Phase.DeclareAttackers;
  if (opts.prompt) {
    game.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7, casterPlayerId: 1, responderPlayerId: opts.prompt === 'self' ? 1 : 2, sourceCardName: 'Test Charm',
      }),
      timeReceived: Date.now(),
    };
  }
  if (opts.defending) {
    game.activePlayerId = 2;
    game.activePhase = Phase.DeclareBlockers;
    game.combat = create(ServerInfo_CombatSchema, {
      attackersConfirmed: true,
      attack: [{ attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1 }],
    });
  } else if (opts.combat) {
    game.combat = create(ServerInfo_CombatSchema, {
      attack: [{ attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1 }],
    });
  }
  const picker = pickerStub(opts.pending ?? null);
  const view = renderWithProviders(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={opts.readOnly ?? false}>
        <PendingTargetProvider value={picker}><ActionRail /></PendingTargetProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
    { preloadedState, webClient: createMockWebClient() },
  );
  return { ...view, picker };
}

const primary = () => screen.getByTestId('action-rail-primary');

const arrowPick = (picked: number, min = 2, max = 3): PendingTarget => ({
  kind: 'arrow',
  source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Bolt' },
  min,
  max,
  picked,
});

describe('ActionRail', () => {
  it('has no items in either slot when nothing is pending (zero height via CSS)', () => {
    renderRail({ combat: false, readOnly: true });
    expect(primary().children).toHaveLength(0);
    expect(screen.getByTestId('action-rail-secondary').children).toHaveLength(0);
  });

  it('shows combat controls in the primary slot', () => {
    renderRail({ combat: true });
    expect(screen.getByTestId('combat-bar')).toBeInTheDocument();
  });

  it('lets a server prompt preempt combat: waiting banner for others, answer chip for the responder', () => {
    const a = renderRail({ combat: true, prompt: 'other' });
    expect(screen.getByTestId('server-prompt-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();
    expect(primary().children).toHaveLength(1);
    a.unmount();
    renderRail({ combat: true, prompt: 'self' });
    expect(screen.getByTestId('action-rail-answering')).toBeInTheDocument();
    expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();
  });

  it('keeps the block panel for a defender in the blockers step while a prompt is pending', () => {
    renderRail({ defending: true });
    expect(screen.getByTestId('block-panel')).toBeInTheDocument();
    cleanup();
    renderRail({ defending: true, prompt: 'other' });
    expect(screen.getByTestId('server-prompt-banner')).toBeInTheDocument();
    expect(screen.getByTestId('block-panel')).toBeInTheDocument();
  });

  it('hides combat actions when read-only', () => {
    renderRail({ combat: true, readOnly: true });
    expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();
  });

  it('shows a multi-target pick with Done disabled below the minimum', () => {
    renderRail({ pending: arrowPick(1) });
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    expect(screen.getByTestId('target-pick-done')).toBeDisabled();
  });

  it('enables Done at the minimum, finishes on Done and cancels on Skip', () => {
    const { picker } = renderRail({ pending: arrowPick(2) });
    const done = screen.getByTestId('target-pick-done');
    expect(done).toBeEnabled();
    fireEvent.click(done);
    expect(picker.finish).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('target-pick-skip'));
    expect(picker.cancel).toHaveBeenCalledTimes(1);
  });

  it('shows no target bar for a single-target pick', () => {
    renderRail({ pending: arrowPick(0, 1, 1) });
    expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument();
  });

  it('shows no target bar when read-only', () => {
    renderRail({ pending: arrowPick(1), readOnly: true });
    expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument();
  });
});
