import { create } from '@bufbuild/protobuf';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Phase } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName, type GameCommands } from '@autotrice/sockatrice';
import {
  ServerInfo_CombatSchema,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { createPendingPointerStore } from '../../hooks/pendingPointerStore';
import type { PendingTarget, PendingTargetPicker } from '../../hooks/usePendingTarget';
import type { ValidTargets } from '../../hooks/useValidTargets';
import { makeCardKey } from '../../utils/CardRegistry/CardRegistryContext';
import ServerPromptDialog from '../../dialogs/ServerPromptDialog/ServerPromptDialog';
import { GameIdProvider } from '../ui/GameIdContext';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import { PendingTargetProvider } from '../ui/PendingTargetContext';
import ManaChoiceDialog from '../ui/PlayerBoard/ManaChoiceDialog';
import ManaUndoPill from '../ui/PlayerBoard/ManaUndoPill';
import PayCostDialog from '../ui/PlayerBoard/PayCostDialog';
import TapAbilityChoiceDialog from '../ui/PlayerBoard/TapAbilityChoiceDialog';
import ActionRail from './ActionRail';
import { DecisionDockItem, DecisionDockProvider } from './DecisionDock';

interface RailOptions {
  prompt?: 'self' | 'other';
  promptKind?: ServerInfo_Prompt_Kind;
  promptText?: string;
  combat?: boolean;
  readOnly?: boolean;
  defending?: boolean;
  pending?: PendingTarget | null;
  seats?: Array<{
    playerId: number;
    name: string;
    table?: ReturnType<typeof makeCard>[];
    grave?: ReturnType<typeof makeCard>[];
    exile?: ReturnType<typeof makeCard>[];
  }>;
  decisions?: Array<{
    label: string;
    order?: number;
    pendingCount?: number;
    interactive?: boolean;
    playerInitiated?: boolean;
  }>;
  extra?: React.ReactNode;
}

function DockDecision({
  label,
  order,
  pendingCount,
  interactive,
  playerInitiated,
}: {
  label: string;
  order?: number;
  pendingCount?: number;
  interactive?: boolean;
  playerInitiated?: boolean;
}) {
  return (
    <DecisionDockItem
      order={order}
      pendingCount={pendingCount}
      interactive={interactive}
      playerInitiated={playerInitiated}
    >
      <div data-testid={`decision-${label}`}>{label}</div>
    </DecisionDockItem>
  );
}

function pickerStub(pending: PendingTarget | null): PendingTargetPicker {
  return {
    pending,
    pointer: createPendingPointerStore(),
    startArrow: vi.fn(),
    startAttach: vi.fn(),
    cancel: vi.fn(),
    clearPicked: vi.fn(),
    nextSlot: vi.fn(),
    backSlot: vi.fn(),
    finish: vi.fn(),
    pick: vi.fn(() => false),
    pickArrowAt: vi.fn(() => false),
    pickAttachTarget: vi.fn(() => false),
  };
}

function renderRail(opts: RailOptions = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: opts.seats ?? [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = true;
  game.activePlayerId = 1;
  game.activePhase = Phase.DeclareAttackers;
  if (opts.prompt) {
    game.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7,
        casterPlayerId: 1,
        responderPlayerId: opts.prompt === 'self' ? 1 : 2,
        sourceCardName: 'Test Charm',
        ...(opts.promptKind != null ? { kind: opts.promptKind } : {}),
        ...(opts.promptText != null ? { text: opts.promptText } : {}),
        ...(opts.promptKind === ServerInfo_Prompt_Kind.UNLESS_PAY
          ? { options: [{ label: 'Pay 1' }, { label: 'Don\'t pay' }] }
          : {}),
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
  const webClient = createMockWebClient();
  return {
    ...renderWithProviders(
      <GameIdProvider value={1}>
        <GameReadOnlyProvider value={opts.readOnly ?? false}>
          <PendingTargetProvider value={picker}>
            <DecisionDockProvider>
              <ActionRail />
              {opts.decisions?.map((decision) => <DockDecision key={decision.label} {...decision} />)}
              {opts.extra}
            </DecisionDockProvider>
          </PendingTargetProvider>
        </GameReadOnlyProvider>
      </GameIdProvider>,
      { preloadedState, webClient },
    ),
    webClient,
    picker,
  };
}

const primary = () => screen.getByTestId('action-rail-primary');

const arrowPick = (
  picked: number,
  min = 2,
  max = 3,
  promptText = '',
): PendingTarget => {
  const targets: ValidTargets | undefined = promptText
    ? {
      cardKeys: new Set(),
      unknownCardKeys: new Set(),
      playerKeys: new Set(),
      wardCostsByCardKey: new Map(),
      minTargets: min,
      maxTargets: max,
      promptText,
      targetZones: [],
      allowDuplicateTargets: false,
    }
    : undefined;
  return {
    kind: 'arrow',
    source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Bolt' },
    min,
    max,
    picked,
    ...(targets ? { targets } : {}),
  };
};

const NONE_MANA = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

const PAY_PLAN: GameCommands.PayCostPlan = {
  status: 'forced',
  paid: false,
  cost: '2 W',
  baseCost: '2 W',
  commanderTax: 0,
  pool: { ...NONE_MANA, w: 2 },
  spend: { ...NONE_MANA, w: 2 },
  life: 0,
  shortfall: 0,
  reasons: [],
  issues: [],
  sources: [],
  needsTap: false,
  adjustments: [],
};

describe('ActionRail', () => {
  it('has no items in either slot when nothing is pending (zero height via CSS)', () => {
    renderRail({ combat: false, readOnly: true });
    expect(primary().children).toHaveLength(0);
    expect(screen.getByTestId('action-rail-secondary').children).toHaveLength(0);
  });

  it('floats over the board: absolute, content-width and never a flex sibling taking board space', () => {
    renderRail({ combat: true });
    const rail = screen.getByTestId('action-rail');
    expect(rail).toHaveClass('absolute', 'pointer-events-none', 'w-max');
    expect(rail).not.toHaveClass('shrink-0');
    expect(rail).not.toHaveClass('w-full');
    expect(rail.className).not.toMatch(/(^|\s)(relative|static)(\s|$)/);
  });

  it('renders nothing in either slot when empty', () => {
    renderRail({ combat: false, readOnly: true });
    expect(screen.getByTestId('action-rail-primary')).toBeEmptyDOMElement();
    expect(screen.getByTestId('action-rail-secondary')).toBeEmptyDOMElement();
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
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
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

  it('shows only the highest-priority docked decision and counts the rest as waiting', () => {
    renderRail({ decisions: [{ label: 'later', order: 20 }, { label: 'first', order: 0 }] });
    expect(screen.getByTestId('decision-first')).toBeInTheDocument();
    expect(screen.queryByTestId('decision-later')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-rail-waiting')).toHaveTextContent('ActionRail.moreWaiting');
    expect(primary().children).toHaveLength(2);
  });

  it('keeps a docked decision clickable inside the pointer-events-none rail', () => {
    const onClick = vi.fn();
    renderRail({
      extra: (
        <DecisionDockItem>
          <button type="button" data-testid="decision-button" onClick={onClick}>Answer</button>
        </DecisionDockItem>
      ),
    });
    const button = screen.getByTestId('decision-button');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    // pointer-events inherits: the nearest ancestor that sets it must be auto, not the rail's none.
    const rail = screen.getByTestId('action-rail');
    expect(rail).toHaveClass('pointer-events-none');
    let node: HTMLElement | null = button;
    let nearest = '';
    while (node && node !== rail) {
      nearest = /pointer-events-(auto|none)/.exec(node.className)?.[0] ?? '';
      if (nearest) {
        break;
      }
      node = node.parentElement;
    }
    expect(nearest).toBe('pointer-events-auto');
  });

  it('shows a single docked decision without a waiting indicator', () => {
    renderRail({ decisions: [{ label: 'only' }] });
    expect(screen.getByTestId('decision-only')).toBeInTheDocument();
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
  });

  it('counts the choices queued behind a single docked dialog as waiting', () => {
    renderRail({ decisions: [{ label: 'mana', order: 0, pendingCount: 3 }] });
    expect(screen.getByTestId('decision-mana')).toBeInTheDocument();
    expect(screen.getByTestId('action-rail-waiting')).toBeInTheDocument();
    expect(primary().children).toHaveLength(2);
  });

  it('counts a mana choice queued behind the cost panel as waiting', () => {
    renderRail({
      extra: (
        <>
          <PayCostDialog cardName="Swords" plan={PAY_PLAN} onConfirm={vi.fn()} onCancel={vi.fn()} />
          <ManaChoiceDialog
            choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 }}
            remainingCount={2}
            onChoose={vi.fn()}
            onDismiss={vi.fn()}
            onDismissAll={vi.fn()}
          />
        </>
      ),
    });
    expect(screen.getByTestId('pay-cost-dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-rail-waiting')).toHaveAttribute('data-count', '2');
  });

  describe('Undo mana pill (#630)', () => {
    const manaChoice = (
      <ManaChoiceDialog
        choice={{ cardId: '10', cardName: 'Ornithopter of Paradise', options: ['W', 'U', 'B', 'R', 'G'], amount: 1 }}
        remainingCount={1}
        onChoose={vi.fn()}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />
    );
    const pill = <ManaUndoPill cardName="Sol Ring" onUndo={vi.fn()} />;

    it('shows the pill alone in the slot without a waiting count', () => {
      renderRail({ extra: pill });
      expect(within(screen.getByTestId('decision-dock')).getByTestId('undo-mana')).toBeInTheDocument();
      expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
    });

    it('never counts as "more waiting" behind a mana choice', () => {
      renderRail({ extra: <>{pill}{manaChoice}</> });
      expect(screen.getByTestId('mana-choice-dialog')).toBeInTheDocument();
      expect(screen.queryByTestId('undo-mana')).not.toBeInTheDocument();
      expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
    });

    it('gives the slot to any decision, even one with a later order, without counting itself', () => {
      renderRail({ extra: pill, decisions: [{ label: 'late', order: 50 }] });
      expect(screen.getByTestId('decision-late')).toBeInTheDocument();
      expect(screen.queryByTestId('undo-mana')).not.toBeInTheDocument();
      expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
    });

    it('is not counted behind the cost panel: only the queued mana choice is', () => {
      renderRail({
        extra: (
          <>
            {pill}
            <PayCostDialog cardName="Galadriel's Dismissal" plan={PAY_PLAN} onConfirm={vi.fn()} onCancel={vi.fn()} />
            {manaChoice}
          </>
        ),
      });
      expect(screen.queryByTestId('undo-mana')).not.toBeInTheDocument();
      expect(screen.getByTestId('action-rail-waiting')).toHaveAttribute('data-count', '1');
    });

    it('is not counted behind an open server prompt', () => {
      renderRail({ prompt: 'self', extra: pill });
      expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
      expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
    });
  });

  it('counts a queued server-triggered dialog behind an open server prompt too', () => {
    renderRail({
      prompt: 'self',
      extra: <ServerPromptDialog />,
      decisions: [{ label: 'reveal', order: 5, interactive: false, pendingCount: 3 }],
    });
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
    expect(screen.queryByTestId('decision-reveal')).not.toBeInTheDocument();
    expect(screen.getByTestId('server-prompt-waiting')).toHaveAttribute('data-count', '3');
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
  });

  it('makes the server prompt the single primary decision and queues non-player-initiated docked decisions behind it', () => {
    renderRail({ prompt: 'self', extra: <ServerPromptDialog />, decisions: [{ label: 'a' }, { label: 'b' }] });
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
    expect(screen.queryByTestId('decision-a')).not.toBeInTheDocument();
    expect(screen.queryByTestId('decision-b')).not.toBeInTheDocument();
    expect(screen.getByTestId('server-prompt-waiting')).toHaveTextContent('+2 waiting');
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
  });

  it('keeps the waiting count in the rail when the local prompt pop-up is not there to carry it', () => {
    renderRail({ prompt: 'other', decisions: [{ label: 'a', order: 0 }, { label: 'b', order: 1 }] });
    expect(screen.getByTestId('action-rail-waiting')).toHaveAttribute('data-count', '2');
  });

  it('shows the countdown and waiting count on the minimised prompt chip', () => {
    renderRail({
      prompt: 'self',
      extra: <ServerPromptDialog />,
      decisions: [{ label: 'a', order: 0, interactive: false, pendingCount: 2 }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(screen.getByTestId('popup-chip-detail')).toHaveTextContent('+2 waiting');
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
  });

  it('keeps player-initiated decisions visible alongside an open server prompt while queued items wait', () => {
    renderRail({
      prompt: 'self',
      extra: <ServerPromptDialog />,
      decisions: [
        { label: 'reveal', order: 0, interactive: false },
        { label: 'tap', order: 1, playerInitiated: true },
      ],
    });
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('decision-dock')).getByTestId('decision-tap')).toBeInTheDocument();
    expect(screen.queryByTestId('decision-reveal')).not.toBeInTheDocument();
    expect(screen.getByTestId('server-prompt-waiting')).toHaveTextContent('+1 waiting');

    cleanup();
    renderRail({
      prompt: 'other',
      decisions: [{ label: 'mana', order: 0, playerInitiated: true }],
    });
    expect(screen.getByTestId('server-prompt-banner')).toBeInTheDocument();
    expect(within(screen.getByTestId('decision-dock')).getByTestId('decision-mana')).toBeInTheDocument();
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
  });

  it('hides interactive docked decisions and the queue count in read-only views', () => {
    renderRail({ readOnly: true, decisions: [{ label: 'a' }, { label: 'b' }] });
    expect(screen.queryByTestId('decision-a')).not.toBeInTheDocument();
    expect(screen.queryByTestId('decision-b')).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();

    cleanup();
    renderRail({
      readOnly: true,
      prompt: 'other',
      decisions: [{ label: 'mana', order: 0, playerInitiated: true }],
    });
    expect(screen.getByTestId('server-prompt-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('decision-mana')).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();
  });

  it('holds the mana choice back during an arrow pick and shows it when the pick ends', () => {
    const onChoose = vi.fn();
    const mana = (
      <ManaChoiceDialog
        choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 }}
        remainingCount={1}
        onChoose={onChoose}
        onDismiss={vi.fn()}
        onDismissAll={vi.fn()}
      />
    );
    renderRail({ pending: arrowPick(1), extra: mana });
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'w' });
    expect(onChoose).not.toHaveBeenCalled();
    cleanup();

    // The pick over, the rail mounts its decision slot and the same choice opens (it is not left hidden).
    renderRail({ extra: mana });
    expect(screen.getByTestId('mana-choice-dialog')).toBeVisible();
    fireEvent.keyDown(window, { key: 'w' });
    expect(onChoose).toHaveBeenCalledWith('W');
  });

  it('shows ManaChoiceDialog in front of an UNLESS_PAY server prompt, centred and out of the rail', () => {
    const onChoose = vi.fn();
    const onDismiss = vi.fn();
    const { webClient } = renderRail({
      prompt: 'self',
      promptKind: ServerInfo_Prompt_Kind.UNLESS_PAY,
      promptText: 'Pay 1, or opponent draws a card?',
      extra: (
        <>
          <ServerPromptDialog />
          <ManaChoiceDialog
            choice={{ cardId: '10', cardName: 'Hallowed Fountain', options: ['W', 'U'], amount: 1 }}
            remainingCount={1}
            onChoose={onChoose}
            onDismiss={onDismiss}
            onDismissAll={vi.fn()}
          />
        </>
      ),
    });

    // The mana choice is the front pop-up: the prompt it may be paying for waits as a chip.
    expect(screen.getByTestId('server-prompt-unless-pay')).not.toBeVisible();
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(1);
    expect(screen.queryByTestId('action-rail-answering')).not.toBeInTheDocument();
    const mana = screen.getByTestId('mana-choice-dialog');
    expect(within(screen.getByTestId('action-rail')).queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('decision-dock')).queryByTestId('mana-choice-dialog')).not.toBeInTheDocument();
    expect(mana.parentElement).toHaveClass('fixed', 'inset-0', 'items-center', 'justify-center');
    expect(screen.queryByTestId('action-rail-waiting')).not.toBeInTheDocument();

    fireEvent.click(within(mana).getByRole('button', { name: 'Blue' }));
    expect(onChoose).toHaveBeenCalledWith('U');

    fireEvent.keyDown(window, { key: 'w' });
    expect(onChoose).toHaveBeenCalledWith('W');

    // Escape minimises the front pop-up; it neither skips the pick nor answers the prompt.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(webClient.request.game.promptResponse).not.toHaveBeenCalled();
    expect(screen.getByTestId('mana-choice-dialog')).not.toBeVisible();
    // Nothing is in front of the prompt now, so it is back, and the mana choice waits on its chip.
    expect(screen.getByTestId('server-prompt-unless-pay')).toBeVisible();
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Pay 1' }));
    expect(webClient.request.game.promptResponse).toHaveBeenCalledWith(1, { promptId: 7, option: [0] });
  });

  it('keeps TapAbilityChoiceDialog visible and answerable when opened while a server prompt is open', () => {
    const onChoose = vi.fn();
    renderRail({
      prompt: 'self',
      promptKind: ServerInfo_Prompt_Kind.UNLESS_PAY,
      promptText: 'Pay 1, or opponent draws a card?',
      extra: (
        <>
          <ServerPromptDialog />
          <TapAbilityChoiceDialog
            choice={{
              cardId: 42,
              cardName: 'Test Keeper',
              abilities: [{
                index: 0,
                text: 'Add {G}.',
                cost: 'T',
                isManaAbility: false,
                isCycling: false,
                zone: 'table',
                abilityKey: '',
                automated: true,
                reason: '',
              }],
            }}
            remainingCount={1}
            onChoose={onChoose}
            onDismiss={vi.fn()}
            onDismissAll={vi.fn()}
          />
        </>
      ),
    });

    const dock = screen.getByTestId('decision-dock');
    expect(within(dock).getByTestId('tap-ability-choice-dialog')).toBeInTheDocument();
    fireEvent.click(within(dock).getByText('Add {G}.'));
    expect(onChoose).toHaveBeenCalledWith(0);
  });

  it('shows a multi-target pick with Done disabled below the minimum and Clear disabled at zero', () => {
    renderRail({ pending: arrowPick(1) });
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    expect(screen.getByTestId('target-pick-done')).toBeDisabled();
    expect(screen.getByTestId('target-pick-clear')).toBeEnabled();
    expect(screen.getByTestId('target-pick-progress')).toHaveTextContent('ActionRail.targetProgress');
    cleanup();
    renderRail({ pending: arrowPick(0) });
    expect(screen.getByTestId('target-pick-clear')).toBeDisabled();
  });

  it('enables Done at the minimum, finishes on Done, clears on Clear, and cancels on Skip', () => {
    const { picker } = renderRail({ pending: arrowPick(2) });
    const done = screen.getByTestId('target-pick-done');
    expect(done).toBeEnabled();
    fireEvent.click(done);
    expect(picker.finish).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('target-pick-clear'));
    expect(picker.clearPicked).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('target-pick-skip'));
    expect(picker.cancel).toHaveBeenCalledTimes(1);
  });

  it('shows a single-target pick with prompt text and Skip only', () => {
    const { picker } = renderRail({ pending: arrowPick(0, 1, 1, 'Choose target creature') });
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    expect(screen.getByTestId('target-pick-prompt')).toHaveTextContent('ActionRail.targetPrompt');
    expect(screen.queryByTestId('target-pick-done')).not.toBeInTheDocument();
    expect(screen.queryByTestId('target-pick-clear')).not.toBeInTheDocument();
    expect(screen.queryByTestId('target-pick-progress')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('target-pick-skip'));
    expect(picker.cancel).toHaveBeenCalledTimes(1);
  });

  it('falls back to i18n prompt when promptText is empty on a single-target pick', () => {
    renderRail({ pending: arrowPick(0, 1, 1) });
    expect(screen.getByTestId('target-pick-prompt')).toHaveTextContent('ActionRail.targetSingle');
  });

  it('shows optional targets (min 0) with up-to progress, Done, Clear, and Skip', () => {
    renderRail({ pending: arrowPick(0, 0, 3, 'Choose up to 3 creatures') });
    expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();
    expect(screen.getByTestId('target-pick-prompt')).toHaveTextContent('ActionRail.targetPrompt');
    expect(screen.getByTestId('target-pick-progress')).toHaveTextContent('ActionRail.targetProgressUpTo');
    expect(screen.getByTestId('target-pick-done')).toBeEnabled();
    expect(screen.getByTestId('target-pick-clear')).toBeDisabled();
    expect(screen.getByTestId('target-pick-skip')).toBeEnabled();
  });

  it('shows no target bar when read-only', () => {
    renderRail({ pending: arrowPick(1), readOnly: true });
    expect(screen.queryByTestId('target-pick-bar')).not.toBeInTheDocument();
  });

  describe('Multi-slot target stepping', () => {
    const makeSlot = (promptText: string, min = 1, max = 1, cardKeys: string[] = []): ValidTargets => ({
      cardKeys: new Set(cardKeys),
      unknownCardKeys: new Set(),
      playerKeys: new Set(),
      wardCostsByCardKey: new Map(),
      minTargets: min,
      maxTargets: max,
      promptText,
      targetZones: [],
      allowDuplicateTargets: false,
      targetUnique: false,
    });

    it('renders Step label with Next (disabled below min), Clear, and Skip on slot 0', () => {
      const slot0 = makeSlot('First', 1, 2);
      const slot1 = makeSlot('Second', 1, 1);
      const { picker } = renderRail({
        pending: {
          kind: 'arrow',
          source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Charm' },
          min: 1,
          max: 2,
          picked: 0,
          targets: slot0,
          slots: [slot0, slot1],
          slotIndex: 0,
          slotPickedKeys: [new Set(), new Set()],
        },
      });
      expect(screen.getByTestId('target-pick-prompt')).toHaveTextContent('ActionRail.targetStep');
      expect(screen.queryByTestId('target-pick-back')).not.toBeInTheDocument();
      expect(screen.queryByTestId('target-pick-done')).not.toBeInTheDocument();
      expect(screen.getByTestId('target-pick-next')).toBeDisabled();
      expect(screen.getByTestId('target-pick-clear')).toBeDisabled();
      fireEvent.click(screen.getByTestId('target-pick-skip'));
      expect(picker.cancel).toHaveBeenCalledTimes(1);
    });

    it('enables Back, Next on a middle slot, and invokes backSlot/nextSlot/clearPicked', () => {
      const slot0 = makeSlot('First', 1, 1);
      const slot1 = makeSlot('Second', 1, 2);
      const slot2 = makeSlot('Third', 1, 1);
      const { picker } = renderRail({
        pending: {
          kind: 'arrow',
          source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Charm' },
          min: 1,
          max: 2,
          picked: 1,
          targets: slot1,
          slots: [slot0, slot1, slot2],
          slotIndex: 1,
          slotPickedKeys: [new Set(['2-table-1']), new Set(['2-table-2']), new Set()],
        },
      });
      const back = screen.getByTestId('target-pick-back');
      const next = screen.getByTestId('target-pick-next');
      const clear = screen.getByTestId('target-pick-clear');
      expect(back).toBeEnabled();
      expect(next).toBeEnabled();
      expect(clear).toBeEnabled();
      expect(screen.queryByTestId('target-pick-done')).not.toBeInTheDocument();

      fireEvent.click(back);
      expect(picker.backSlot).toHaveBeenCalledTimes(1);
      fireEvent.click(next);
      expect(picker.nextSlot).toHaveBeenCalledTimes(1);
      fireEvent.click(clear);
      expect(picker.clearPicked).toHaveBeenCalledTimes(1);
    });

    it('renders Back, Done, and enabled Clear on the last slot even when picked is 0', () => {
      const slot0 = makeSlot('First', 1, 1);
      const slot1 = makeSlot('Second', 1, 1);
      const { picker } = renderRail({
        pending: {
          kind: 'arrow',
          source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Charm' },
          min: 1,
          max: 1,
          picked: 0,
          targets: slot1,
          slots: [slot0, slot1],
          slotIndex: 1,
          slotPickedKeys: [new Set(['2-table-1']), new Set()],
        },
      });
      expect(screen.getByTestId('target-pick-back')).toBeEnabled();
      expect(screen.queryByTestId('target-pick-next')).not.toBeInTheDocument();
      expect(screen.getByTestId('target-pick-done')).toBeDisabled();
      expect(screen.getByTestId('target-pick-clear')).toBeEnabled();
      fireEvent.click(screen.getByTestId('target-pick-back'));
      expect(picker.backSlot).toHaveBeenCalledTimes(1);
    });
  });

  describe('Off-board target picker strip', () => {
    const seats = [
      {
        playerId: 1,
        name: 'Alice',
        table: [makeCard({ id: 101, name: 'Grizzly Bears' })],
        grave: [makeCard({ id: 10, name: 'Snapcaster Mage' })],
        exile: [makeCard({ id: 11, name: 'Eternal Scourge' })],
      },
      { playerId: 2, name: 'Bob' },
    ];

    const pickWithTargets = (
      cardId: number,
      cardKeys: string[],
      min = 1,
      max = 1,
    ): PendingTarget => ({
      kind: 'arrow',
      source: { playerId: 1, zone: ZoneName.STACK, cardId, name: 'Spell' },
      min,
      max,
      picked: 0,
      targets: {
        cardKeys: new Set(cardKeys),
        unknownCardKeys: new Set(),
        playerKeys: new Set(),
        wardCostsByCardKey: new Map(),
        minTargets: min,
        maxTargets: max,
        promptText: '',
        targetZones: [],
        allowDuplicateTargets: false,
      },
    });

    it('auto-opens when only graveyard targets exist and toggles closed/open', () => {
      renderRail({
        seats,
        pending: pickWithTargets(50, [makeCardKey(1, ZoneName.GRAVE, 10)]),
      });
      const toggle = screen.getByTestId('target-pick-offboard-toggle');
      expect(toggle).toHaveTextContent('ActionRail.offBoardGraveyard');
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('offboard-target-strip-close'));
      expect(screen.queryByTestId('offboard-target-strip')).not.toBeInTheDocument();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(toggle);
      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
    });

    it('starts collapsed when on-board targets also exist and shows Graveyard / Exile label', () => {
      renderRail({
        seats,
        pending: pickWithTargets(50, [
          makeCardKey(1, ZoneName.TABLE, 101),
          makeCardKey(1, ZoneName.GRAVE, 10),
          makeCardKey(1, ZoneName.EXILE, 11),
        ]),
      });
      const toggle = screen.getByTestId('target-pick-offboard-toggle');
      expect(toggle).toHaveTextContent('ActionRail.offBoardBoth');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByTestId('offboard-target-strip')).not.toBeInTheDocument();

      fireEvent.click(toggle);
      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
    });

    it('shows exile-only label when only exile targets exist', () => {
      renderRail({
        seats,
        pending: pickWithTargets(50, [makeCardKey(1, ZoneName.EXILE, 11)]),
      });
      expect(screen.getByTestId('target-pick-offboard-toggle')).toHaveTextContent('ActionRail.offBoardExile');
      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
    });

    it('resets open/collapsed state to autoOpen when a new pick source starts', () => {
      const preloadedState = buildSeatGameState({ localPlayerId: 1, seats });
      const firstPicker = pickerStub(pickWithTargets(50, [makeCardKey(1, ZoneName.GRAVE, 10)]));
      const { rerender } = renderWithProviders(
        <GameIdProvider value={1}>
          <GameReadOnlyProvider value={false}>
            <PendingTargetProvider value={firstPicker}>
              <DecisionDockProvider>
                <ActionRail />
              </DecisionDockProvider>
            </PendingTargetProvider>
          </GameReadOnlyProvider>
        </GameIdProvider>,
        { preloadedState, webClient: createMockWebClient() },
      );

      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('offboard-target-strip-close'));
      expect(screen.queryByTestId('offboard-target-strip')).not.toBeInTheDocument();

      const secondPicker = pickerStub(pickWithTargets(51, [makeCardKey(1, ZoneName.GRAVE, 10)]));
      rerender(
        <GameIdProvider value={1}>
          <GameReadOnlyProvider value={false}>
            <PendingTargetProvider value={secondPicker}>
              <DecisionDockProvider>
                <ActionRail />
              </DecisionDockProvider>
            </PendingTargetProvider>
          </GameReadOnlyProvider>
        </GameIdProvider>,
      );

      expect(screen.getByTestId('offboard-target-strip')).toBeInTheDocument();
    });

    it('renders the pop-up outside the rail; View board minimises it to a chip and the chip restores it', () => {
      renderRail({ seats, pending: pickWithTargets(50, [makeCardKey(1, ZoneName.GRAVE, 10)]) });
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('data-testid', 'offboard-target-strip');
      expect(screen.getByTestId('action-rail')).not.toContainElement(dialog);
      expect(dialog).toHaveTextContent('OffBoardTargetStrip.title');

      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(dialog.parentElement).toHaveStyle({ display: 'none' });
      const chip = screen.getByTestId('popup-minimised-chip');
      expect(chip).toHaveTextContent('OffBoardTargetStrip.chip');
      // The pick is still active: the rail's bar and toggle remain.
      expect(screen.getByTestId('target-pick-bar')).toBeInTheDocument();

      fireEvent.click(chip);
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(dialog.parentElement).not.toHaveStyle({ display: 'none' });
    });

    it('opens the pop-up again when the same source is aimed anew after minimising', () => {
      const preloadedState = buildSeatGameState({ localPlayerId: 1, seats });
      const tree = (picker: ReturnType<typeof pickerStub>) => (
        <GameIdProvider value={1}>
          <GameReadOnlyProvider value={false}>
            <PendingTargetProvider value={picker}>
              <DecisionDockProvider>
                <ActionRail />
              </DecisionDockProvider>
            </PendingTargetProvider>
          </GameReadOnlyProvider>
        </GameIdProvider>
      );
      const aim = () => pickerStub(pickWithTargets(50, [makeCardKey(1, ZoneName.GRAVE, 10)]));
      const { rerender } = renderWithProviders(tree(aim()), { preloadedState, webClient: createMockWebClient() });
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();

      rerender(tree(aim()));
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
      expect(screen.getByTestId('offboard-target-strip')).toBeVisible();
    });

    it('removes the pop-up and its chip when the pick ends', () => {
      const preloadedState = buildSeatGameState({ localPlayerId: 1, seats });
      const tree = (picker: ReturnType<typeof pickerStub>) => (
        <GameIdProvider value={1}>
          <GameReadOnlyProvider value={false}>
            <PendingTargetProvider value={picker}>
              <DecisionDockProvider>
                <ActionRail />
              </DecisionDockProvider>
            </PendingTargetProvider>
          </GameReadOnlyProvider>
        </GameIdProvider>
      );
      const { rerender } = renderWithProviders(
        tree(pickerStub(pickWithTargets(50, [makeCardKey(1, ZoneName.GRAVE, 10)]))),
        { preloadedState, webClient: createMockWebClient() },
      );
      fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
      expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();

      rerender(tree(pickerStub(null)));
      expect(screen.queryByTestId('offboard-target-strip')).not.toBeInTheDocument();
      expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
    });
  });
});
