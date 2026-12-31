import { ZoneName } from '@autotrice/sockatrice';
import { renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import i18n from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';

import { games, type GamesState } from '@autotrice/data';
import {
  makeCard,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeZoneEntry,
} from '@autotrice/data/testing';
import { CardAttribute } from '@autotrice/sockatrice/generated';

import { allActionIds, defaults, ShortcutScope } from '@app/feature-widgets/shortcuts';
import { makeReduxWebClientHookWrapper } from '../../../__test-utils__/makeHookWrapper';
import gameText from '../Game.i18n.json';
import shortcutsText from './useGameShortcuts.i18n.json';

// The hook reads the real catalogs through the global i18next instance
// (no provider here), so assertions can check the rendered sentence.
void i18n.use(ICU).use(initReactI18next).init({
  lng: 'en-US',
  resources: { 'en-US': { translation: { ...gameText, ...shortcutsText } } },
  interpolation: { escapeValue: false },
});

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => hoisted.pushToast,
}));

interface ShortcutRegistration {
  handler: (event?: KeyboardEvent) => void;
  enabled: boolean;
  scope: unknown;
  preventDefault?: boolean;
}

const registrations = new Map<string, ShortcutRegistration>();

vi.mock('@app/feature-widgets/shortcuts', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@app/feature-widgets/shortcuts')
  >();
  return {
    ...actual,
    useShortcut: (
      actionId: string,
      handler: () => void,
      options: { scope: unknown; enabled?: boolean; preventDefault?: boolean },
    ) => {
      registrations.set(actionId, {
        handler,
        enabled: options.enabled ?? true,
        scope: options.scope,
        preventDefault: options.preventDefault ?? true,
      });
    },
    useShortcutGroup: (
      actionIds: readonly string[],
      handler: (actionId: string, event: KeyboardEvent, index: number) => void,
      options: { scope: unknown; enabled?: boolean },
    ) => {
      for (const [index, actionId] of actionIds.entries()) {
        registrations.set(actionId, {
          handler: (event?: KeyboardEvent) => handler(actionId, event ?? new KeyboardEvent('keydown'), index),
          enabled: options.enabled ?? true,
          scope: options.scope,
        });
      }
    },
  };
});

import {
  SEAT_SHORTCUT_ACTIONS,
  createSeatShortcutRegistry,
  type SeatShortcutRegistry,
} from '../components/ui/SeatShortcutsContext';
import { useGameShortcuts } from './useGameShortcuts';
import { getHandSizeHoldRestoreRequests } from './handSizeHoldStore';

interface SetupOpts {
  started?: boolean;
  spectator?: boolean;
  judge?: boolean;
  activePlayerId?: number;
  conceded?: boolean;
  activePhase?: number;
  tableCards?: ReturnType<typeof makeCard>[];
  deckCount?: number;
  handCount?: number;
  /** Ping of a second seat (player 8); -1 when that player dropped. Absent: no such seat. */
  opponentPing?: number;
  /** The server holds the local player's turn at cleanup for a hand over the limit. */
  handSizeHold?: boolean;
  /** Another player controls the local player's turn (CR 722). */
  turnControllerId?: number;
  seatShortcuts?: SeatShortcutRegistry;
}

function setup(opts: SetupOpts = {}) {
  registrations.clear();
  const {
    started = true,
    spectator = false,
    judge = false,
    activePlayerId = 7,
    conceded = false,
    activePhase = 2,
    tableCards = [],
    deckCount = 40,
    handCount = 0,
    opponentPing,
    handSizeHold = false,
    turnControllerId,
    seatShortcuts = createSeatShortcutRegistry(),
  } = opts;

  const localPlayerId = 7;
  const game = makeGameEntry({
    localPlayerId,
    started,
    spectator,
    judge,
    activePlayerId,
    activePhase,
    players: {
      [localPlayerId]: makePlayerEntry({
        properties: makePlayerProperties({ playerId: localPlayerId, conceded }),
        zones: {
          [ZoneName.TABLE]: makeZoneEntry({
            name: ZoneName.TABLE,
            cards: tableCards,
            cardCount: tableCards.length,
          }),
          [ZoneName.HAND]: makeZoneEntry({ name: ZoneName.HAND, cardCount: handCount }),
          [ZoneName.DECK]: makeZoneEntry({ name: ZoneName.DECK, cardCount: deckCount }),
        },
      }),
    },
  });
  if (opponentPing !== undefined) {
    game.players[8] = makePlayerEntry({ properties: makePlayerProperties({ playerId: 8, pingSeconds: opponentPing }) });
  }
  if (turnControllerId !== undefined) {
    game.players[localPlayerId].properties.turnControllerId = turnControllerId;
  }
  if (handSizeHold) {
    game.handSizeAlert = { playerId: localPlayerId, count: 9, limit: 7, timeReceived: 1000 };
  }
  const gamesState: GamesState = {
    games: { 1: { ...game, info: { ...game.info, gameId: 1, rulesCapabilities: 2n } } },
    pings: opponentPing === undefined ? {} : { 1: { [localPlayerId]: 0, 8: opponentPing } },
  };

  const { Wrapper, webClient } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: gamesState },
  });

  const onRequestConcede = vi.fn();
  const onRequestChooseMulligan = vi.fn();
  const onRequestDrawMultiple = vi.fn();
  const onRequestUndoDraw = vi.fn();
  const onRequestRollDie = vi.fn();
  const onRequestLeave = vi.fn();
  const onRequestViewSideboard = vi.fn();
  const onRequestSortHandByType = vi.fn();
  const onRequestViewLibrary = vi.fn();
  const onRequestViewGraveyard = vi.fn();
  const onRequestPlayTop = vi.fn();
  const onRequestMoveTopToGrave = vi.fn();
  const onRequestMoveTopNToGrave = vi.fn();
  const onCloseRecentZoneView = vi.fn(() => false);
  const onRotateView = vi.fn();
  renderHook(() => useGameShortcuts({
    gameId: 1,
    seatShortcuts,
    onRotateView,
    onRequestConcede,
    onRequestChooseMulligan,
    onRequestDrawMultiple,
    onRequestUndoDraw,
    onRequestRollDie,
    onRequestLeave,
    onRequestViewSideboard,
    onRequestSortHandByType,
    onRequestViewLibrary,
    onRequestViewGraveyard,
    onRequestPlayTop,
    onRequestMoveTopToGrave,
    onRequestMoveTopNToGrave,
    onCloseRecentZoneView,
  }), {
    wrapper: Wrapper,
  });

  return {
    webClient,
    onRotateView,
    onRequestConcede,
    onRequestChooseMulligan,
    onRequestDrawMultiple,
    onRequestUndoDraw,
    onRequestRollDie,
    onRequestLeave,
    onRequestViewSideboard,
    onRequestSortHandByType,
    onRequestViewLibrary,
    onRequestViewGraveyard,
    onRequestPlayTop,
    onRequestMoveTopToGrave,
    onRequestMoveTopNToGrave,
    onCloseRecentZoneView,
  };
}

function fire(actionId: string) {
  const reg = registrations.get(actionId);
  if (!reg) {
    throw new Error(`No registration for ${actionId}`);
  }
  reg.handler();
}

describe('useGameShortcuts', () => {
  it('exposes the GAME-scope shortcut registrations expected by the provider', () => {
    setup();

    expect(registrations.has('game.untapAll')).toBe(true);
    expect(registrations.has('game.drawCard')).toBe(true);
    expect(registrations.has('game.endTurn')).toBe(true);
    expect(registrations.has('game.concede')).toBe(true);
    expect(registrations.has('game.shuffleLibrary')).toBe(true);
    expect(registrations.has('game.nextPhase')).toBe(true);
    expect(registrations.has('game.prevPhase')).toBe(true);
    expect(registrations.has('game.nextPhaseAction')).toBe(true);
    expect(registrations.has('game.reverseTurn')).toBe(true);
  });

  it('registers a handler for every game shortcut in the catalogue', () => {
    setup();
    const elsewhere = new Set([
      'game.moveCardDialog',
      'chat.focus',
      'game.hideRevealedCard',
    ]);
    const unhandled = allActionIds.filter(
      (id) => defaults[id].scope === ShortcutScope.GAME && !elsewhere.has(id) && !registrations.has(id),
    );
    expect(unhandled).toEqual([]);
  });

  it('leaves Escape unprevented for the escape stack unless a zone view was closed (#624)', () => {
    setup();

    // The provider would preventDefault every match by default; the escape stack skips prevented
    // events, so close-recent-view must opt out and prevent only when it closed something.
    expect(registrations.get('game.closeRecentView')?.preventDefault).toBe(false);
  });

  it('sends a single bulk setCardAttr with cardId -1 for untap-all', () => {
    const tableCards = [
      makeCard({ id: 1, tapped: true }),
      makeCard({ id: 2, tapped: false }),
      makeCard({ id: 3, tapped: true }),
    ];
    const { webClient } = setup({ tableCards });

    fire('game.untapAll');

    expect(webClient.request.game.setCardAttr).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.setCardAttr).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        zone: ZoneName.TABLE,
        cardId: -1,
        attribute: CardAttribute.AttrTapped,
        attrValue: '0',
      }),
    );
  });

  it('draws one card and ends the turn for an active participant', () => {
    const { webClient } = setup();

    fire('game.drawCard');
    fire('game.endTurn');

    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 1 }, expect.anything());
    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('does not send nextTurn again while the local player is held at cleanup, and restores the dialog', () => {
    const before = getHandSizeHoldRestoreRequests(1);
    const { webClient } = setup({ handSizeHold: true });

    fire('game.endTurn');
    fire('game.endTurn');

    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(getHandSizeHoldRestoreRequests(1)).toBe(before + 2);
  });

  it('still sends the draw and warns when the library is empty', () => {
    const { webClient } = setup({ deckCount: 0 });

    fire('game.drawCard');

    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 1 }, expect.anything());
    vi.mocked(webClient.request.game.drawCards).mock.calls[0][2]!.onSuccess!();
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('Library is empty', { severity: 'warning' });
  });

  it('toasts the draw with an undo action that undoes it', () => {
    const { webClient } = setup({ deckCount: 3 });

    fire('game.drawCard');

    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 1 }, expect.anything());
    vi.mocked(webClient.request.game.drawCards).mock.calls[0][2]!.onSuccess!();
    const [message, toastOptions] = hoisted.pushToast.mock.calls.at(-1)!;
    expect(message).toBe('Drew 1 card');
    expect(toastOptions).toMatchObject({ severity: 'info' });
    expect(toastOptions?.action?.label).toBe('Undo draw');
    toastOptions!.action!.onSelect();
    expect(webClient.request.game.undoDraw).toHaveBeenCalledWith(1, expect.objectContaining({
      onError: expect.any(Function),
    }));
    hoisted.pushToast.mockClear();
    vi.mocked(webClient.request.game.undoDraw).mock.calls[0][1]!.onError!(99, {} as never);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('Couldn\'t undo your last draw.', {
      severity: 'error',
      sessionScoped: true,
    });
  });

  it('toasts a refused draw', () => {
    const { webClient } = setup();

    fire('game.drawCard');

    vi.mocked(webClient.request.game.drawCards).mock.calls[0][2]!.onError!(8, {} as never);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('GameCommandFailure.notAllowed', {
      severity: 'error',
      sessionScoped: true,
    });
  });

  it('toasts the shuffle', () => {
    const { webClient } = setup();

    fire('game.shuffleLibrary');

    expect(webClient.request.game.shuffle).toHaveBeenCalledTimes(1);
    vi.mocked(webClient.request.game.shuffle).mock.calls[0][2]!.onSuccess!();
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('Shuffled your library', { severity: 'info' });
  });

  it('toasts a refused shuffle', () => {
    const { webClient } = setup();

    fire('game.shuffleLibrary');

    expect(webClient.request.game.shuffle).toHaveBeenCalledTimes(1);
    vi.mocked(webClient.request.game.shuffle).mock.calls[0][2]!.onError!(8, {} as never);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('GameCommandFailure.notAllowed', {
      severity: 'error',
      sessionScoped: true,
    });
  });

  it('invokes onRequestConcede instead of dispatching a server command', () => {
    const { webClient, onRequestConcede } = setup();

    fire('game.concede');

    expect(onRequestConcede).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.concede).not.toHaveBeenCalled();
  });

  it('advances the active phase modulo PHASE_COUNT (10 wraps to 0)', () => {
    const { webClient } = setup({ activePhase: 10 });

    fire('game.nextPhase');

    expect(webClient.request.game.setActivePhase).toHaveBeenCalledWith(
      1,
      { phase: 0 },
      expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('sets a phase directly from its phase shortcut, for the active player only', () => {
    const { webClient } = setup({ activePhase: 2 });
    fire('game.setPhase0');
    fire('game.setPhase9');
    expect(vi.mocked(webClient.request.game.setActivePhase).mock.calls.map(([, params]) => params)).toEqual([
      { phase: 0 },
      { phase: 9 },
    ]);

    const offTurn = setup({ activePlayerId: 8 });
    fire('game.setPhase4');
    expect(offTurn.webClient.request.game.setActivePhase).not.toHaveBeenCalled();
  });

  it('off turn, draws but passes no turn, unless the active player dropped (#877)', () => {
    const offTurn = setup({ activePlayerId: 8, opponentPing: 2 });
    fire('game.endTurn');
    fire('game.drawCard');
    fire('game.drawMultipleCards');
    fire('game.undoDraw');
    expect(offTurn.webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(offTurn.webClient.request.game.drawCards).toHaveBeenCalledTimes(1);
    expect(offTurn.onRequestDrawMultiple).toHaveBeenCalledTimes(1);
    expect(offTurn.onRequestUndoDraw).toHaveBeenCalledTimes(1);

    const dropped = setup({ activePlayerId: 8, opponentPing: -1 });
    fire('game.endTurn');
    expect(dropped.webClient.request.game.nextTurn).toHaveBeenCalledTimes(1);
  });

  it('steps back one phase, wrapping Untap to End', () => {
    const { webClient } = setup({ activePhase: 0 });

    fire('game.prevPhase');

    expect(webClient.request.game.setActivePhase).toHaveBeenCalledWith(1, { phase: 10 }, expect.anything());
  });

  it('runs next phase with action: Upkeep sets Draw, then draws one', () => {
    const { webClient } = setup({ activePhase: 1 });
    // The server accepts and stays on Draw (the draw waits for that answer).
    vi.mocked(webClient.request.game.setActivePhase).mockImplementationOnce((_g, _p, options) => options?.onSuccess?.());

    fire('game.nextPhaseAction');

    expect(webClient.request.game.setActivePhase).toHaveBeenCalledWith(1, { phase: 2 }, expect.anything());
    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 1 });
  });

  it('reverses the turn order for a participant, and not once they have conceded', () => {
    const active = setup();
    fire('game.reverseTurn');
    expect(active.webClient.request.game.reverseTurn).toHaveBeenCalledWith(1);

    const conceded = setup({ conceded: true });
    fire('game.reverseTurn');
    expect(conceded.webClient.request.game.reverseTurn).not.toHaveBeenCalled();
  });

  it('rotates the view clockwise (-1) and counterclockwise (+1), spectators included, sending nothing', () => {
    const { webClient, onRotateView } = setup({ spectator: true, activePlayerId: 99 });

    expect(registrations.get('game.rotateViewCW')?.enabled).toBe(true);
    fire('game.rotateViewCW');
    fire('game.rotateViewCCW');

    expect(onRotateView.mock.calls).toEqual([[-1], [1]]);
    expect(Object.values(webClient.request.game).some((fn) => vi.mocked(fn).mock.calls.length > 0)).toBe(false);
  });

  it('does not draw or pass turn when the local player has conceded', () => {
    const { webClient } = setup({ conceded: true });

    fire('game.drawCard');
    fire('game.endTurn');

    expect(webClient.request.game.drawCards).not.toHaveBeenCalled();
    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
  });

  it('opens the validated mulligan prompt for the current hand size instead of mulliganing directly', () => {
    const { webClient, onRequestChooseMulligan } = setup({ handCount: 7 });

    fire('game.mulliganSameSize');

    expect(onRequestChooseMulligan).toHaveBeenCalledExactlyOnceWith(7);
    expect(webClient.request.game.mulligan).not.toHaveBeenCalled();
  });

  it('floors mulligan minus one at 1 so a one-card hand never asks for 0', () => {
    const { onRequestChooseMulligan } = setup({ handCount: 1 });

    fire('game.mulliganMinusOne');

    expect(onRequestChooseMulligan).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('does not open the mulligan prompt for a spectator or a conceded player', () => {
    const spectator = setup({ spectator: true, activePlayerId: 99, handCount: 7 });
    fire('game.mulliganSameSize');
    fire('game.mulliganMinusOne');
    expect(spectator.onRequestChooseMulligan).not.toHaveBeenCalled();

    const conceded = setup({ conceded: true, handCount: 7 });
    fire('game.mulliganSameSize');
    fire('game.mulliganMinusOne');
    expect(conceded.onRequestChooseMulligan).not.toHaveBeenCalled();
  });

  it('locks out spectators from every action-bound shortcut', () => {
    const { webClient, onRequestConcede } = setup({ spectator: true, activePlayerId: 99 });

    fire('game.untapAll');
    fire('game.drawCard');
    fire('game.endTurn');
    fire('game.concede');
    fire('game.shuffleLibrary');
    fire('game.nextPhase');
    fire('game.nextPhaseAction');
    fire('game.reverseTurn');

    expect(webClient.request.game.reverseTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.setCardAttr).not.toHaveBeenCalled();
    expect(webClient.request.game.drawCards).not.toHaveBeenCalled();
    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.shuffle).not.toHaveBeenCalled();
    expect(webClient.request.game.setActivePhase).not.toHaveBeenCalled();
    expect(onRequestConcede).not.toHaveBeenCalled();
  });

  it('disables every game action while another player controls the turn, but not conceding', () => {
    const { onRequestConcede } = setup({ turnControllerId: 8 });

    for (const actionId of ['game.untapAll', 'game.drawCard', 'game.endTurn', 'game.shuffleLibrary', 'game.nextPhase',
      'game.mulliganSameSize', 'game.viewSideboard', 'game.rollDice']) {
      expect(registrations.get(actionId), actionId).toMatchObject({ enabled: false });
    }
    fire('game.concede');
    expect(onRequestConcede).toHaveBeenCalled();
  });

  describe('seat-scoped shortcuts', () => {
    it('registers every seat action once, for the live game', () => {
      setup();
      for (const actionId of SEAT_SHORTCUT_ACTIONS) {
        expect(registrations.get(actionId)).toMatchObject({ enabled: true });
      }
      expect(SEAT_SHORTCUT_ACTIONS).toEqual(expect.arrayContaining([
        'game.mulligan',
        'game.setLife',
        'game.removeLocalArrows',
      ]));
    });

    it('runs the published seat operation and consumes the key', () => {
      const seatShortcuts = createSeatShortcutRegistry();
      const removeLocalArrows = vi.fn();
      seatShortcuts.publish(() => ({ 'game.removeLocalArrows': removeLocalArrows }));
      setup({ seatShortcuts });

      const event = new KeyboardEvent('keydown', { cancelable: true });
      registrations.get('game.removeLocalArrows')!.handler(event);

      expect(removeLocalArrows).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it('leaves the key to the browser when no seat handles it (spectators)', () => {
      setup({ spectator: true });

      const event = new KeyboardEvent('keydown', { cancelable: true });
      registrations.get('game.removeLocalArrows')!.handler(event);

      expect(event.defaultPrevented).toBe(false);
    });
  });
});
