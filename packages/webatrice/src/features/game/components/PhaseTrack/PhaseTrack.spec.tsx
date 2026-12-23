import { vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Phase } from '@autotrice/data';
import { PREFERENCE_DEFAULTS } from '@app/types';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { LONG_PRESS_MS } from '../../hooks/useLongPress';
import { makeSettingsHook } from '../../../../hooks/__mocks__/useSettings';
import { usePreferences, useSettings } from '../../../../hooks/useSettings';
import PhaseTrack from './PhaseTrack';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => hoisted.pushToast,
}));
vi.mock('../../../../hooks/useSettings');

const update = vi.fn().mockResolvedValue(undefined);
function savedMask(phaseStopsMask: number | null) {
  vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, phaseStopsMask });
}
beforeEach(() => {
  update.mockClear();
  savedMask(null);
  vi.mocked(useSettings).mockReturnValue(makeSettingsHook({ update }));
});

function renderTrack({
  activePlayerId = 1,
  phaseStops,
  activePhase = Phase.Upkeep,
  extraPhases,
}: { activePlayerId?: number; phaseStops?: number; activePhase?: Phase; extraPhases?: number[] } = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    activePlayerId,
    seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
  });
  preloadedState.games!.games![1]!.activePhase = activePhase;
  if (phaseStops !== undefined) {
    preloadedState.games!.games![1]!.phaseStops = phaseStops;
  }
  if (extraPhases !== undefined) {
    preloadedState.games!.games![1]!.extraPhases = extraPhases;
  }
  const webClient = createMockWebClient();
  renderWithProviders(<PhaseTrack />, { preloadedState, webClient });
  return { game: webClient.request.game, track: screen.getByRole('navigation', { name: 'PhaseTrack.label' }) };
}

describe('PhaseTrack', () => {
  const phaseButtons = (track: HTMLElement) =>
    within(track)
      .getAllByRole('button')
      .filter((button) => button.dataset.phase !== undefined || button.dataset.phaseGroup !== undefined);
  const names = (buttons: HTMLElement[]) => buttons.map((button) => button.getAttribute('aria-label'));

  it('shows seven phase items outside combat, with Combat collapsed', () => {
    const { track } = renderTrack();
    expect(names(phaseButtons(track))).toEqual([
      'Untap',
      'Upkeep',
      'Draw',
      'Main 1',
      'PhaseTrack.combat',
      'Main 2',
      'End',
    ]);
    expect(within(track).getByText('Draw')).toBeInTheDocument();
    expect(within(track).getByRole('button', { current: 'step' })).toHaveAccessibleName('Upkeep');
    expect(track.querySelector('[data-phase-group="combat"]')).toHaveAttribute('aria-expanded', 'false');
    expect(within(track).queryByRole('button', { name: 'Attack' })).not.toBeInTheDocument();
  });

  it('shows all eleven steps in place, with no trigger, during combat', () => {
    const { track } = renderTrack({ activePhase: Phase.DeclareAttackers });
    expect(names(phaseButtons(track))).toEqual([
      'Untap',
      'Upkeep',
      'Draw',
      'Main 1',
      'Start Combat',
      'Attack',
      'Block',
      'Damage',
      'End Combat',
      'Main 2',
      'End',
    ]);
    expect(track.querySelector('[data-phase-group]')).toBeNull();
    expect(within(track).getByRole('button', { current: 'step' })).toHaveAccessibleName('Attack');
  });

  it('expands the combat steps on hover and collapses on unhover', async () => {
    const user = userEvent.setup();
    const { track } = renderTrack();
    const group = within(track).getByRole('group', { name: 'PhaseTrack.combat' });
    await user.hover(group);
    expect(track.querySelector('[data-phase-group="combat"]')).toHaveAttribute('aria-expanded', 'true');
    expect(names(within(group).getAllByRole('button').filter((b) => b.dataset.phase !== undefined))).toEqual([
      'Start Combat',
      'Attack',
      'Block',
      'Damage',
      'End Combat',
    ]);
    await user.unhover(group);
    expect(track.querySelector('[data-phase-group="combat"]')).toHaveAttribute('aria-expanded', 'false');
    expect(within(track).queryByRole('button', { name: 'Attack' })).not.toBeInTheDocument();
  });

  it('expands on keyboard focus, walks the steps, and collapses on leaving or Escape', async () => {
    const user = userEvent.setup();
    const { track } = renderTrack();
    const trigger = track.querySelector<HTMLElement>('[data-phase-group="combat"]')!;
    track.querySelector<HTMLElement>(`[data-stop-phase="${Phase.FirstMain}"]`)!.focus();
    await user.tab();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(within(track).getByRole('button', { name: 'Start Combat' })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(within(track).getByRole('button', { name: 'Attack' })).toHaveFocus();
    track.querySelector<HTMLElement>(`[data-stop-phase="${Phase.EndCombat}"]`)!.focus();
    await user.tab();
    expect(within(track).getByRole('button', { name: 'Main 2' })).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    trigger.focus();
    await user.tab();
    await user.tab();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(within(track).queryByRole('button', { name: 'Attack' })).not.toBeInTheDocument();
  });

  it('starts combat when the collapsed Combat button is clicked', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack();
    await user.click(track.querySelector('[data-phase-group="combat"]')!);
    expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.BeginCombat }, expect.anything());
  });

  it('keeps the collapsed Combat button inert for a player who may not change phases', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack({ activePlayerId: 2 });
    const trigger = track.querySelector<HTMLElement>('[data-phase-group="combat"]')!;
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    await user.click(trigger);
    expect(game.setActivePhase).not.toHaveBeenCalled();
  });

  it('flags a combat stop on the collapsed trigger and exposes the toggle on hover', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack({ phaseStops: 1 << Phase.DeclareBlockers });
    expect(track.querySelector('[data-stop-indicator]')).toBeInTheDocument();
    expect(track.querySelector('[data-stop-phase]')?.getAttribute('data-stop-phase')).not.toBe(
      String(Phase.DeclareBlockers),
    );
    await user.hover(within(track).getByRole('group', { name: 'PhaseTrack.combat' }));
    const block = track.querySelector(`[data-stop-phase="${Phase.DeclareBlockers}"]`)!;
    expect(block).toHaveAttribute('aria-pressed', 'true');
    // user-event omits relatedTarget on pointerout, so React reads a move onto a descendant as leaving the group.
    fireEvent.click(block);
    expect(game.setPhaseStops).toHaveBeenCalledWith(1, { phaseMask: 0 }, expect.anything());
  });

  it('hides non-current labels in compact mode but always shows the current one', () => {
    const { track } = renderTrack();
    const label = (name: string) => within(within(track).getByRole('button', { name })).getByText(name);
    expect(label('Upkeep')).not.toHaveClass('hidden');
    expect(label('Draw')).toHaveClass('hidden', 'coarse:[@media(min-width:1280px)]:inline');
  });

  it('uses the wider coarse viewport breakpoint for non-current combat phase labels', () => {
    const { track } = renderTrack({ activePhase: Phase.DeclareAttackers });
    const label = (name: string) => within(within(track).getByRole('button', { name })).getByText(name);
    expect(label('Attack')).not.toHaveClass('hidden');
    expect(label('Block')).toHaveClass('hidden', 'coarse:[@media(min-width:1536px)]:inline');
  });

  it('changes phase from the keyboard', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack();
    within(track).getByRole('button', { name: 'Main 1' }).focus();
    await user.keyboard('{Enter}');
    expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.FirstMain }, expect.anything());
  });

  it('untaps everything when the untap step is clicked', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack();
    await user.click(within(track).getByRole('button', { name: 'Untap' }));
    expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.Untap }, expect.anything());
    expect(game.setCardAttr).toHaveBeenCalledTimes(1);
  });

  it('keeps the buttons focusable but inert for a player who may not change phases', async () => {
    const user = userEvent.setup();
    const { game, track } = renderTrack({ activePlayerId: 2 });
    const main = within(track).getByRole('button', { name: 'Main 1' });
    expect(main).toHaveAttribute('aria-disabled', 'true');
    expect(main).not.toBeDisabled();
    expect(main).toHaveAttribute('title', 'PhaseTrack.activePlayerOnly');
    main.focus();
    await user.keyboard('{Enter}');
    await user.dblClick(within(track).getByRole('button', { name: 'Untap' }));
    expect(game.setActivePhase).not.toHaveBeenCalled();
    expect(game.setCardAttr).not.toHaveBeenCalled();
    expect(within(track).getByRole('button', { current: 'step' })).toHaveAccessibleName('Upkeep');
  });

  describe('phase stops', () => {
    it('reads each toggle from the players own state', () => {
      const { track } = renderTrack({ phaseStops: (1 << Phase.Draw) | (1 << Phase.EndCleanup) });
      const pressed = within(track)
        .getAllByRole('button', { name: /^PhaseTrack\.stopAt/ })
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((button) => button.dataset.stopPhase);
      expect(pressed).toEqual([String(Phase.Draw), String(Phase.EndCleanup)]);
    });

    it('sends the whole new mask when a stop is turned on, without changing phase', async () => {
      const user = userEvent.setup();
      const { game, track } = renderTrack({ phaseStops: 1 << Phase.Draw });
      await user.click(track.querySelector(`[data-stop-phase="${Phase.Upkeep}"]`)!);
      expect(game.setPhaseStops).toHaveBeenCalledWith(
        1,
        { phaseMask: (1 << Phase.Draw) | (1 << Phase.Upkeep) },
        expect.anything(),
      );
      expect(game.setActivePhase).not.toHaveBeenCalled();
      expect(track.querySelector(`[data-stop-phase="${Phase.Upkeep}"]`)).toHaveAttribute('aria-pressed', 'true');
    });

    it('turns a stop off and rolls the toggle back when the server refuses', async () => {
      const user = userEvent.setup();
      const { game, track } = renderTrack({ phaseStops: 1 << Phase.Draw });
      hoisted.pushToast.mockClear();
      const draw = track.querySelector(`[data-stop-phase="${Phase.Draw}"]`)!;
      await user.click(draw);
      expect(game.setPhaseStops).toHaveBeenCalledWith(1, { phaseMask: 0 }, expect.anything());
      expect(draw).toHaveAttribute('aria-pressed', 'false');
      await act(async () => {
        vi.mocked(game.setPhaseStops).mock.calls[0][2]?.onError?.(8, {} as never);
      });
      expect(track.querySelector(`[data-stop-phase="${Phase.Draw}"]`)).toHaveAttribute('aria-pressed', 'true');
      expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
      expect(hoisted.pushToast).toHaveBeenCalledWith(expect.any(String), { severity: 'error', sessionScoped: true });
    });

    it('saves the mask once the server accepts it, and not before', async () => {
      const user = userEvent.setup();
      const { game, track } = renderTrack({ phaseStops: 0 });
      await user.click(track.querySelector(`[data-stop-phase="${Phase.Draw}"]`)!);
      expect(update).not.toHaveBeenCalled();
      await act(async () => {
        vi.mocked(game.setPhaseStops).mock.calls[0][2]?.onSuccess?.();
      });
      expect(update).toHaveBeenCalledWith({ phaseStopsMask: 1 << Phase.Draw });
    });

    it('sends the saved mask when the game is joined and the server has none', async () => {
      savedMask(1 << Phase.Upkeep);
      const { game, track } = renderTrack({ phaseStops: 0 });
      expect(game.setPhaseStops).toHaveBeenCalledWith(1, { phaseMask: 1 << Phase.Upkeep }, expect.anything());
      expect(track.querySelector(`[data-stop-phase="${Phase.Upkeep}"]`)).toHaveAttribute('aria-pressed', 'true');
      expect(game.setPhaseStops).toHaveBeenCalledTimes(1);
    });

    it('does not resend a saved mask the server already has', async () => {
      savedMask(1 << Phase.Draw);
      const { game } = renderTrack({ phaseStops: 1 << Phase.Draw });
      expect(game.setPhaseStops).not.toHaveBeenCalled();
    });

    it('lets a player who is not the active player set stops', async () => {
      const user = userEvent.setup();
      const { game, track } = renderTrack({ activePlayerId: 2 });
      await user.click(track.querySelector(`[data-stop-phase="${Phase.EndCleanup}"]`)!);
      expect(game.setPhaseStops).toHaveBeenCalledWith(1, { phaseMask: 1 << Phase.EndCleanup }, expect.anything());
    });
  });

  describe('phase stop menu (press and hold)', () => {
    const touch = { pointerType: 'touch', isPrimary: true, pointerId: 3, button: 0, clientX: 20, clientY: 10 };
    const phaseButton = (track: HTMLElement, phase: Phase) =>
      track.querySelector<HTMLElement>(`[data-phase="${phase}"]`)!;
    const stopItems = () =>
      within(screen.getByRole('menu', { name: 'PhaseTrack.stopMenu' })).getAllByRole('menuitemcheckbox');

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('opens the stop toggle for a phase held with a finger, and the lift does not change phase', () => {
      const { game, track } = renderTrack({ activePhase: Phase.Untap });
      const upkeep = phaseButton(track, Phase.Upkeep);
      fireEvent.pointerDown(upkeep, touch);
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      expect(stopItems()).toHaveLength(1);
      expect(stopItems()[0]).toHaveAttribute('aria-checked', 'false');
      fireEvent.pointerUp(window, touch);
      fireEvent.click(upkeep);
      expect(game.setActivePhase).not.toHaveBeenCalled();
      fireEvent.click(stopItems()[0]);
      expect(game.setPhaseStops).toHaveBeenCalledWith(1, { phaseMask: 1 << Phase.Upkeep }, expect.anything());
    });

    it('lists every combat step when Combat is held, ticking the ones already set', () => {
      const { track } = renderTrack({ phaseStops: 1 << Phase.DeclareBlockers });
      fireEvent.pointerDown(track.querySelector<HTMLElement>('[data-phase-group="combat"]')!, touch);
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      expect(stopItems().map((item) => item.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false']);
    });

    it('treats a short tap as a tap, and a finger that slides away as a scroll', () => {
      const { game, track } = renderTrack({ activePhase: Phase.Untap });
      const upkeep = phaseButton(track, Phase.Upkeep);
      fireEvent.pointerDown(upkeep, touch);
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 100));
      fireEvent.pointerUp(window, touch);
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      fireEvent.click(upkeep);
      expect(game.setActivePhase).toHaveBeenCalledWith(1, { phase: Phase.Upkeep }, expect.anything());

      fireEvent.pointerDown(upkeep, touch);
      fireEvent.pointerMove(window, { ...touch, clientX: 40 });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('never starts a hold from a mouse press, but opens the menu on right-click', () => {
      const { track } = renderTrack();
      const draw = phaseButton(track, Phase.Draw);
      fireEvent.pointerDown(draw, { ...touch, pointerType: 'mouse' });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS * 2));
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      fireEvent.contextMenu(draw);
      expect(stopItems()).toHaveLength(1);
    });

    it('keeps invisible stop dots from taking taps on touch screens', () => {
      const { track } = renderTrack();
      expect(track.querySelector(`[data-stop-phase="${Phase.Upkeep}"]`)).toHaveClass('[@media(pointer:coarse)]:pointer-events-none');
    });
  });

  describe('extra phases indicator', () => {
    it('omits extra phase badges and summary indicator when extraPhases is empty', () => {
      const { track } = renderTrack({ extraPhases: [] });
      expect(screen.queryByTestId('extra-phases-indicator')).not.toBeInTheDocument();
      expect(track.querySelector('[data-phase-extra-combat]')).not.toBeInTheDocument();
    });

    it('shows combat/phase badges and total extra-phase indicator without altering accessible button labels', () => {
      const { track } = renderTrack({ extraPhases: [Phase.BeginCombat, Phase.BeginCombat] });
      const indicator = screen.getByTestId('extra-phases-indicator');
      expect(indicator).toHaveTextContent('PhaseTrack.extraPhasesChip');
      expect(track.querySelector('[data-phase-extra-combat]')).toHaveTextContent('+2');
      expect(track.querySelector(`[data-phase-extra="${Phase.BeginCombat}"]`)).toBeNull();
    });

    it('renders per-phase extra badge when expanded inside combat', () => {
      const { track } = renderTrack({
        activePhase: Phase.BeginCombat,
        extraPhases: [Phase.BeginCombat],
      });
      expect(screen.getByTestId('extra-phases-indicator')).toHaveTextContent('PhaseTrack.extraPhasesChip');
      expect(track.querySelector(`[data-phase-extra="${Phase.BeginCombat}"]`)).toHaveTextContent('+1');
    });
  });
});
