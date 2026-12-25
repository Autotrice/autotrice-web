import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen } from '@testing-library/react';
import { games, Phase } from '@autotrice/data';
import {
  Command_ConfirmCombat_Step,
  Response_CombatDamagePlan_Issue_Severity as Severity,
  Response_CombatDamagePlanSchema,
  ServerInfo_CombatSchema,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import CombatBar from './CombatBar';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderBar(options: {
  automateCardEffects?: boolean;
  activePlayerId?: number;
  phase?: number;
  combat?: Parameters<typeof create<typeof ServerInfo_CombatSchema>>[1];
} = {}) {
  const { automateCardEffects = true, activePlayerId = 1, phase = Phase.DeclareAttackers, combat } = options;
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = automateCardEffects;
  game.activePlayerId = activePlayerId;
  game.activePhase = phase;
  if (combat) {
    game.combat = create(ServerInfo_CombatSchema, combat);
  }
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}><CombatBar /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

const ATTACK = { attack: [{ attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1 }] };

describe('CombatBar', () => {
  it('renders nothing without automated card effects or outside the declare step with no combat', () => {
    const a = renderBar({ automateCardEffects: false });
    expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();
    a.unmount();
    renderBar({ phase: Phase.FirstMain });
    expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();
  });

  it('sizes to its content up to a rem cap, keeping the header row outside the scrolling detail', () => {
    renderBar({ combat: ATTACK });
    const bar = screen.getByTestId('combat-bar');
    expect(bar).toHaveClass('w-max', 'flex-col', 'overflow-x-hidden', 'overflow-y-auto');
    expect(bar.className).toContain('max-h-[min(12rem,35vh)]');
    expect(screen.getByTestId('combat-bar-detail')).toHaveClass('overflow-y-auto');
    expect(bar.firstElementChild).toContainElement(screen.getByTestId('combat-confirm'));
  });

  it('confirms the attackers for the active player', () => {
    const { game } = renderBar({ combat: ATTACK });
    expect(screen.getByTestId('combat-attacker-count')).toHaveTextContent('1 attacker');
    fireEvent.click(screen.getByTestId('combat-confirm'));
    expect(game.confirmCombat).toHaveBeenCalledWith(1, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm: false });
  });

  it('disables confirm with no attackers declared', () => {
    renderBar();
    expect(screen.getByTestId('combat-confirm')).toBeDisabled();
  });

  it('offers to undo the confirmation once confirmed', () => {
    const { game } = renderBar({ combat: { ...ATTACK, attackersConfirmed: true } });
    expect(screen.getByTestId('combat-confirm')).toHaveTextContent('Undo confirm');
    fireEvent.click(screen.getByTestId('combat-confirm'));
    expect(game.confirmCombat).toHaveBeenCalledWith(1, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm: true });
  });

  it('shows the status but no confirm button to a player who is not active', () => {
    renderBar({ activePlayerId: 2, combat: ATTACK });
    expect(screen.getByTestId('combat-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('combat-confirm')).not.toBeInTheDocument();
  });

  it('lists each thing the server did not check', () => {
    renderBar({ combat: { ...ATTACK, issue: [
      { playerId: 1, cardId: 3, reason: 'Shadow not checked: Bat' },
      { playerId: 1, cardId: 4, reason: 'Fear not checked: Rat' },
    ] } });
    const list = screen.getByTestId('combat-issues');
    expect(list.querySelectorAll('li')).toHaveLength(2);
    expect(list).toHaveTextContent('Fear not checked: Rat');
  });

  describe('blocks', () => {
    const ON_ME = {
      attackersConfirmed: true,
      attack: [{ attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1, blocker: [{ playerId: 1, cardId: 7 }] }],
    };
    const blockStep = (combat: typeof ON_ME & { blockersConfirmed?: boolean }) =>
      renderBar({ activePlayerId: 2, phase: Phase.DeclareBlockers, combat });

    it('an attacked player confirms the blocks', () => {
      const { game } = blockStep(ON_ME);
      expect(screen.getByTestId('combat-blocker-count')).toHaveTextContent('1 blocker');
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      expect(game.confirmCombat).toHaveBeenCalledWith(
        1,
        { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: false, force: false },
        { onSuccess: expect.any(Function) },
      );
    });

    it('drops the attackers confirmed text once the blocks show, to keep the header short', () => {
      const { unmount } = blockStep(ON_ME);
      expect(screen.getByTestId('combat-bar')).not.toHaveTextContent('Attackers confirmed');
      unmount();
      renderBar({ combat: { ...ATTACK, attackersConfirmed: true } });
      expect(screen.getByTestId('combat-bar')).toHaveTextContent('Attackers confirmed');
    });

    it('shows the damage summary and the help icon in the header row, not the detail area', () => {
      blockStep(ON_ME);
      const header = screen.getByTestId('combat-bar').firstElementChild!;
      expect(header).toContainElement(screen.getByTestId('block-taking'));
      expect(header).toContainElement(screen.getByTestId('block-hint'));
      expect(screen.getByTestId('combat-bar-detail')).not.toContainElement(screen.getByTestId('block-taking'));
      expect(screen.getByTestId('block-taking')).toHaveTextContent('Taking');
    });

    it('offers to undo confirmed blocks', () => {
      const { game } = blockStep({ ...ON_ME, blockersConfirmed: true });
      expect(screen.getByTestId('combat-confirm-blocks')).toHaveTextContent('Undo confirm');
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      expect(game.confirmCombat).toHaveBeenCalledWith(1, { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: true, force: false });
    });

    describe('with two defenders', () => {
      const TWO_DEFENDERS = {
        attackersConfirmed: true,
        attack: [
          { attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1 },
          { attackerPlayerId: 2, attackerCardId: 4, defenderPlayerId: 3, defenderCardId: -1 },
        ],
      };
      const twoDefenders = (blockersConfirmedPlayerId: number[]) =>
        renderBar({ activePlayerId: 2, phase: Phase.DeclareBlockers, combat: { ...TWO_DEFENDERS, blockersConfirmedPlayerId } });

      it('the local defender confirms even after the other defender has', () => {
        const { game } = twoDefenders([3]);
        expect(screen.getByTestId('combat-blocks-progress')).toHaveTextContent('1 of 2 defenders confirmed');
        expect(screen.getByTestId('combat-confirm-blocks')).toHaveTextContent('Confirm blocks');
        fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
        expect(game.confirmCombat).toHaveBeenCalledWith(
          1,
          { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: false, force: false },
          { onSuccess: expect.any(Function) },
        );
      });

      it('the local defender can undo their own confirmation while the other is still deciding', () => {
        const { game } = twoDefenders([1]);
        expect(screen.getByTestId('combat-blocks-progress')).toHaveTextContent('1 of 2 defenders confirmed');
        expect(screen.queryByText('Blocks confirmed')).not.toBeInTheDocument();
        expect(screen.getByTestId('combat-confirm-blocks')).toHaveTextContent('Undo confirm');
        fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
        expect(game.confirmCombat).toHaveBeenCalledWith(1, { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: true, force: false });
      });
    });

    it('a player who is not attacked gets no confirm blocks button', () => {
      renderBar({ activePlayerId: 2, phase: Phase.DeclareBlockers, combat: {
        attackersConfirmed: true,
        attack: [{ attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 3, defenderCardId: -1 }],
      } });
      expect(screen.queryByTestId('combat-confirm-blocks')).not.toBeInTheDocument();
    });

    it('shows a refusal with "Declare anyway", which resends the command with force', () => {
      const { game, store } = blockStep(ON_ME);
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      act(() => {
        store.dispatch(games.Actions.combatRefused({
          gameId: 1, playerId: 1, cardName: '', reason: 'Serra Angel has menace and needs at least two blockers',
        }));
      });
      expect(screen.getByTestId('combat-refusal')).toHaveTextContent('menace');
      fireEvent.click(screen.getByTestId('combat-force'));
      expect(game.confirmCombat).toHaveBeenLastCalledWith(1, { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm: false, force: true });
      expect(screen.queryByTestId('combat-refusal')).not.toBeInTheDocument();
    });

    it('dismissing a refusal drops the retry', () => {
      const { store } = blockStep(ON_ME);
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      act(() => {
        store.dispatch(games.Actions.combatRefused({ gameId: 1, playerId: 1, cardName: 'Wall', reason: 'Wall is tapped' }));
      });
      expect(screen.getByTestId('combat-refusal')).toHaveTextContent('Wall refused: Wall is tapped');
      fireEvent.click(screen.getByTestId('combat-refusal-dismiss'));
      expect(screen.queryByTestId('combat-refusal')).not.toBeInTheDocument();
      act(() => {
        store.dispatch(games.Actions.combatRefused({ gameId: 1, playerId: 1, cardName: 'Wall', reason: 'Wall is tapped' }));
      });
      expect(screen.queryByTestId('combat-force')).not.toBeInTheDocument();
    });

    it('does not offer to force a refusal from an earlier combat step', () => {
      const { store } = blockStep(ON_ME);
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      act(() => {
        store.dispatch(games.Actions.combatChanged({
          gameId: 1,
          combat: create(ServerInfo_CombatSchema, { ...ON_ME, damageStep: 1 }),
        }));
      });
      act(() => {
        store.dispatch(games.Actions.combatRefused({ gameId: 1, playerId: 1, cardName: '', reason: 'The step has passed' }));
      });
      expect(screen.getByTestId('combat-refusal')).toBeInTheDocument();
      expect(screen.queryByTestId('combat-force')).not.toBeInTheDocument();
    });

    it('does not offer to force once the server has accepted the blocks confirmation', () => {
      const { game, store } = blockStep(ON_ME);
      fireEvent.click(screen.getByTestId('combat-confirm-blocks'));
      // The server answers RespOk, which drops the retry, then reports the local blocks confirmed.
      const [, , options] = vi.mocked(game.confirmCombat).mock.lastCall!;
      act(() => {
        options?.onSuccess?.();
        store.dispatch(games.Actions.combatChanged({
          gameId: 1,
          combat: create(ServerInfo_CombatSchema, { ...ON_ME, blockersConfirmedPlayerId: [1] }),
        }));
      });
      act(() => {
        store.dispatch(games.Actions.combatRefused({ gameId: 1, playerId: 1, cardName: '', reason: 'Blocks are locked' }));
      });
      expect(screen.getByTestId('combat-refusal')).toBeInTheDocument();
      expect(screen.queryByTestId('combat-force')).not.toBeInTheDocument();
    });
  });

  describe('dealing combat damage', () => {
    const DAMAGE = { ...ATTACK, attackersConfirmed: true, blockersConfirmed: true };
    const damageStep = (opts: { activePlayerId?: number; combat?: typeof DAMAGE & { damageStep?: number } } = {}) =>
      renderBar({ activePlayerId: opts.activePlayerId ?? 1, phase: Phase.CombatDamage, combat: opts.combat ?? DAMAGE });
    const plan = (init: Parameters<typeof create<typeof Response_CombatDamagePlanSchema>>[1]) =>
      create(Response_CombatDamagePlanSchema, init);

    it('is offered only to the active player', () => {
      damageStep({ activePlayerId: 2 });
      expect(screen.queryByTestId('combat-damage-preview')).not.toBeInTheDocument();
    });

    it('requests a preview first and renders totals and issues', () => {
      const { game } = damageStep();
      fireEvent.click(screen.getByTestId('combat-damage-preview'));
      expect(game.dealCombatDamage).toHaveBeenCalledWith(1, { preview: true }, expect.objectContaining({ onPlan: expect.any(Function) }));
      const handlers = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
      act(() => handlers.onPlan!(plan({
        step: 2, canDeal: true,
        total: [{ playerId: 2, lifeDelta: -5, poisonDelta: 1, commanderDamage: [{ sourcePlayerId: 1, sourceCardId: 3, amount: 5 }] }],
        issue: [
          { severity: Severity.MANUAL, playerId: 1, cardId: 3, reason: 'Ward trigger' },
          { severity: Severity.INFO, playerId: 1, cardId: 4, reason: 'Lifelink applied' },
        ],
      })));
      const total = screen.getByTestId('combat-damage-total-2');
      expect(total).toHaveTextContent('Bob: -5 life, 1 poison, 5 commander damage from Alice');
      const issues = screen.getByTestId('combat-damage-issues');
      expect(issues).toHaveTextContent('Handle by hand: Ward trigger');
      expect(issues).toHaveTextContent('Lifelink applied');
      expect(screen.getByTestId('combat-damage-confirm')).toBeEnabled();
    });

    it('explains a refused plan and disables the confirm button', () => {
      const { game } = damageStep();
      fireEvent.click(screen.getByTestId('combat-damage-preview'));
      const handlers = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
      act(() => handlers.onPlan!(plan({
        step: 2, canDeal: false,
        issue: [{ severity: Severity.REFUSED, playerId: 1, cardId: 3, reason: 'Trample needs a split' }],
      })));
      expect(screen.getByTestId('combat-damage-cannot-deal')).toBeInTheDocument();
      expect(screen.getByTestId('combat-damage-issues')).toHaveTextContent('Not dealt automatically: Trample needs a split');
      expect(screen.getByTestId('combat-damage-confirm')).toBeDisabled();
    });

    describe('dividing an attacker\'s damage (#1165)', () => {
      const BLOCKED = {
        attack: [{
          attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1, blocked: true,
          blocker: [{ playerId: 2, cardId: 10 }, { playerId: 2, cardId: 11 }],
        }],
        attackersConfirmed: true,
        blockersConfirmed: true,
      };
      const DEFAULT_PLAN = {
        step: 2, canDeal: true,
        assignment: [
          { sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId: 10, amount: 2, lethal: true },
          { sourcePlayerId: 1, sourceCardId: 3, targetPlayerId: 2, targetCardId: 11, amount: 3, lethal: true },
          { sourcePlayerId: 2, sourceCardId: 10, targetPlayerId: 1, targetCardId: 3, amount: 1 },
        ],
      };
      const preview = () => {
        const { game } = renderBar({ phase: Phase.CombatDamage, combat: BLOCKED });
        fireEvent.click(screen.getByTestId('combat-damage-preview'));
        const handlers = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
        act(() => handlers.onPlan!(plan(DEFAULT_PLAN)));
        return game;
      };
      const amount = (target: number) => screen.getByTestId(`combat-damage-amount-3-${target}`);

      it('offers an amount per blocker, starting from the server\'s division', () => {
        preview();
        expect(screen.getByTestId('combat-damage-division-3')).toHaveTextContent('divide 5 damage');
        expect(amount(10)).toHaveValue(2);
        expect(amount(11)).toHaveValue(3);
        expect(screen.getByTestId('combat-damage-update')).toBeDisabled();
        expect(screen.getByTestId('combat-damage-confirm')).toBeEnabled();
      });

      it('sends the chosen division for a new preview and then deals it', () => {
        const game = preview();
        fireEvent.change(amount(10), { target: { value: '4' } });
        fireEvent.change(amount(11), { target: { value: '1' } });
        expect(screen.getByTestId('combat-damage-confirm')).toBeDisabled();
        expect(screen.getByTestId('combat-damage-stale')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('combat-damage-update'));
        const [, params, handlers] = vi.mocked(game.dealCombatDamage).mock.calls[1];
        expect(params.preview).toBe(true);
        const sent = (params.assignments ?? []).map((a) => [a.sourceCardId, a.targetCardId, a.amount]);
        expect(sent).toEqual([[10, 3, 1], [3, 10, 4], [3, 11, 1]]);

        act(() => handlers!.onPlan!(plan({ step: 2, canDeal: true })));
        expect(screen.getByTestId('combat-damage-confirm')).toBeEnabled();
        fireEvent.click(screen.getByTestId('combat-damage-confirm'));
        const [, dealt] = vi.mocked(game.dealCombatDamage).mock.calls[2];
        expect(dealt.preview).toBe(false);
        expect((dealt.assignments ?? []).map((a) => [a.sourceCardId, a.targetCardId, a.amount]))
          .toEqual([[10, 3, 1], [3, 10, 4], [3, 11, 1]]);
      });

      it('will not update a division that does not add up', () => {
        preview();
        fireEvent.change(amount(10), { target: { value: '4' } });
        expect(screen.getByTestId('combat-damage-division-problem-3')).toHaveTextContent('7 of 5 damage assigned');
        expect(screen.getByTestId('combat-damage-update')).toBeDisabled();
      });
    });

    it('confirming sends the deal without preview and then offers undo', () => {
      const { game, store } = damageStep();
      fireEvent.click(screen.getByTestId('combat-damage-preview'));
      const handlers = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
      act(() => handlers.onPlan!(plan({ step: 2, canDeal: true })));
      fireEvent.click(screen.getByTestId('combat-damage-confirm'));
      expect(game.dealCombatDamage).toHaveBeenLastCalledWith(1, { preview: false }, expect.any(Object));
      // The server's snapshot reports the step as dealt; undo is then offered and sends the undo.
      act(() => {
        store.dispatch(games.Actions.combatChanged({
          gameId: 1, combat: create(ServerInfo_CombatSchema, { ...DAMAGE, damageStep: 2 }),
        }));
      });
      expect(screen.queryByTestId('combat-damage-preview')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('combat-damage-undo'));
      expect(game.undoResolve).toHaveBeenCalledWith(1);
    });
  });

  describe('collapse', () => {
    const ON_ME = {
      attackersConfirmed: true,
      attack: [{ attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1, blocker: [{ playerId: 1, cardId: 7 }] }],
    };

    it('collapses during declare attackers to a compact summary and expands back', () => {
      renderBar({ combat: ATTACK });
      const bar = screen.getByTestId('combat-bar');
      expect(bar).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-bar-detail')).toBeVisible();
      const collapseButton = screen.getByTestId('combat-collapse-toggle');
      expect(collapseButton).toHaveAttribute('aria-expanded', 'true');

      fireEvent.click(collapseButton);
      expect(bar).toHaveAttribute('data-collapsed', 'true');
      expect(screen.getByTestId('combat-bar-detail')).not.toBeVisible();
      expect(screen.getByTestId('combat-confirm')).not.toBeVisible();
      const expandButton = screen.getByTestId('combat-collapse-toggle');
      expect(expandButton).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByTestId('combat-collapsed-summary')).toHaveTextContent('1 attacker');

      fireEvent.click(expandButton);
      expect(bar).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-bar-detail')).toBeVisible();
      expect(screen.getByTestId('combat-confirm')).toBeVisible();
      expect(screen.queryByTestId('combat-collapsed-summary')).not.toBeInTheDocument();
    });

    it('collapses during declare blockers showing the blocker count and expands back', () => {
      renderBar({ activePlayerId: 2, phase: Phase.DeclareBlockers, combat: ON_ME });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');
      expect(screen.getByTestId('block-panel')).not.toBeVisible();
      expect(screen.getByTestId('combat-collapsed-summary')).toHaveTextContent('1 blocker');

      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('block-panel')).toBeVisible();
    });

    it('auto-expands when the combat phase changes', () => {
      const { store } = renderBar({ combat: ATTACK });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');

      act(() => {
        store.dispatch(games.Actions.activePhaseSet({ gameId: 1, phase: Phase.DeclareBlockers }));
      });
      expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-bar-detail')).toBeVisible();
    });

    it('auto-expands when a new server refusal arrives', () => {
      const { store } = renderBar({ activePlayerId: 2, phase: Phase.DeclareBlockers, combat: ON_ME });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');

      act(() => {
        store.dispatch(games.Actions.combatRefused({
          gameId: 1, playerId: 1, cardName: '', reason: 'Serra Angel has menace',
        }));
      });
      expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-refusal')).toBeVisible();
      expect(screen.getByTestId('combat-refusal')).toHaveTextContent('menace');
    });

    it('updates the collapsed summary live without auto-expanding when counts change', () => {
      const { store } = renderBar({ combat: ATTACK });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-collapsed-summary')).toHaveTextContent('1 attacker');

      act(() => {
        store.dispatch(games.Actions.combatChanged({
          gameId: 1,
          combat: create(ServerInfo_CombatSchema, {
            attack: [
              { attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1 },
              { attackerPlayerId: 1, attackerCardId: 4, defenderPlayerId: 2, defenderCardId: -1 },
            ],
          }),
        }));
      });
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');
      expect(screen.getByTestId('combat-collapsed-summary')).toHaveTextContent('2 attackers');
    });

    it('resets to expanded after hiding and re-entering combat', () => {
      const { store } = renderBar({ combat: ATTACK });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');

      act(() => {
        store.dispatch(games.Actions.combatChanged({
          gameId: 1,
          combat: create(ServerInfo_CombatSchema, { attack: [] }),
        }));
        store.dispatch(games.Actions.activePhaseSet({ gameId: 1, phase: Phase.SecondMain }));
      });
      expect(screen.queryByTestId('combat-bar')).not.toBeInTheDocument();

      act(() => {
        store.dispatch(games.Actions.activePhaseSet({ gameId: 1, phase: Phase.DeclareAttackers }));
        store.dispatch(games.Actions.combatChanged({
          gameId: 1,
          combat: create(ServerInfo_CombatSchema, ATTACK),
        }));
      });
      expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-bar-detail')).toBeVisible();
    });

    it('preserves combat damage preview state across collapse and expand', () => {
      const { game } = renderBar({
        activePlayerId: 1,
        phase: Phase.CombatDamage,
        combat: { ...ATTACK, attackersConfirmed: true, blockersConfirmed: true },
      });
      fireEvent.click(screen.getByTestId('combat-damage-preview'));
      const handlers = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
      act(() => handlers.onPlan!(create(Response_CombatDamagePlanSchema, {
        step: 2,
        canDeal: true,
        total: [{ playerId: 2, lifeDelta: -5, poisonDelta: 0, commanderDamage: [] }],
      })));
      expect(screen.getByTestId('combat-damage-total-2')).toBeVisible();

      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-damage-total-2')).not.toBeVisible();

      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-damage-total-2')).toBeVisible();
      expect(screen.getByTestId('combat-damage-confirm')).toBeEnabled();
    });

    it('opens the bar and shows the error when a damage deal fails while collapsed', () => {
      const { game } = renderBar({
        phase: Phase.CombatDamage,
        combat: { ...ATTACK, attackersConfirmed: true, blockersConfirmed: true },
      });
      fireEvent.click(screen.getByTestId('combat-damage-preview'));
      const preview = vi.mocked(game.dealCombatDamage).mock.calls[0][2]!;
      act(() => preview.onPlan!(create(Response_CombatDamagePlanSchema, { step: 2, canDeal: true })));
      fireEvent.click(screen.getByTestId('combat-damage-confirm'));
      const deal = vi.mocked(game.dealCombatDamage).mock.calls[1][2]!;
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-bar')).toHaveAttribute('data-collapsed', 'true');

      act(() => deal.onError!(1));
      expect(screen.getByTestId('combat-bar')).not.toHaveAttribute('data-collapsed');
      expect(screen.getByTestId('combat-damage-failed')).toBeVisible();
    });

    it('includes the count in the collapsed button\'s accessible name', () => {
      renderBar({ combat: ATTACK });
      fireEvent.click(screen.getByTestId('combat-collapse-toggle'));
      expect(screen.getByTestId('combat-collapse-toggle')).toHaveAccessibleName('Expand combat bar, 1 attacker');
    });

    it('keeps keyboard focus on the toggle button across collapse and expand', () => {
      renderBar({ combat: ATTACK });
      const collapseButton = screen.getByTestId('combat-collapse-toggle');
      collapseButton.focus();
      expect(collapseButton).toHaveFocus();

      fireEvent.click(collapseButton);
      const expandButton = screen.getByTestId('combat-collapse-toggle');
      expect(expandButton).toHaveFocus();

      fireEvent.click(expandButton);
      expect(screen.getByTestId('combat-collapse-toggle')).toHaveFocus();
    });
  });
});
