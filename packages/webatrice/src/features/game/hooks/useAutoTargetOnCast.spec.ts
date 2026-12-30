import { act, fireEvent } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import type { Response_ValidTargets } from '@autotrice/sockatrice/generated';
import { games } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { PREFERENCE_DEFAULTS } from '@app/types';

import { usePreferences } from '../../../hooks/useSettings';
import { renderSeatHook } from '../__test-utils__/seatFixtures';
import { useAutoTargetOnCast } from './useAutoTargetOnCast';
import { usePendingTarget } from './usePendingTarget';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => hoisted.pushToast,
}));

vi.mock('../../../hooks/useSettings');

vi.mock('../../../services/dexie/DexieDTOs/CardDTO', () => ({
  CardDTO: { get: vi.fn(async () => ({ tablerow: { value: '1' } })) },
}));

type Callbacks = { onResponse: (r: Response_ValidTargets) => void; onError: () => void };

const response = (
  status: number,
  legalCards: object[] = [],
  legalPlayerIds: number[] = [],
  extra: {
    minTargets?: number;
    maxTargets?: number;
    unknownCards?: object[];
    promptText?: string;
    targetZones?: string[];
    allowDuplicateTargets?: boolean;
    targetSlots?: object[];
  } = {},
) => ({ status, legalCards, unknownCards: [], legalPlayerIds, ...extra }) as unknown as Response_ValidTargets;
const OK_CARD = response(0, [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }]);

const added: HTMLElement[] = [];
function addElement(attrs: Record<string, string>): HTMLElement {
  const el = document.createElement('div');
  added.push(el);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  document.body.appendChild(el);
  return el;
}

function setup({ readOnly = false, stack = [] as ReturnType<typeof makeCard>[] } = {}) {
  const utils = renderSeatHook(() => {
    const pendingTarget = usePendingTarget(1);
    useAutoTargetOnCast({ gameId: 1, pendingTarget, dragActive: false, readOnly });
    return pendingTarget;
  }, {
    localPlayerId: 1,
    seats: [
      { playerId: 1, hand: [makeCard({ id: 30, name: 'Bolt' }), makeCard({ id: 31, name: 'Shock' })], stack },
      { playerId: 2, hand: [makeCard({ id: 40, name: 'Opp' })] },
    ],
  });
  const calls: Callbacks[] = [];
  vi.mocked(utils.game.queryValidTargets).mockImplementation(((
    _g: number, _p: unknown, onResponse: Callbacks['onResponse'], onError: Callbacks['onError'],
  ) => {
    calls.push({ onResponse, onError });
  }) as never);
  const cast = (fromCardId: number, toCardId: number, name: string, playerId = 1) =>
    act(() => {
      utils.store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: playerId,
        fromZone: ZoneName.HAND,
        fromCardId,
        toPlayerId: playerId,
        toZone: ZoneName.STACK,
        card: makeCard({ id: toCardId, name }),
      }));
    });
  const answer = (index: number, resp: Response_ValidTargets) => act(() => calls[index].onResponse(resp));
  return { ...utils, calls, cast, answer, picker: () => utils.result() };
}

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  vi.mocked(usePreferences).mockReturnValue(PREFERENCE_DEFAULTS);
});

describe('useAutoTargetOnCast', () => {
  it('starts an arrow from the new stack card when the server lists legal cards', () => {
    const { cast, answer, picker, game } = setup();
    cast(30, 50, 'Bolt');
    expect(vi.mocked(game.queryValidTargets).mock.calls[0].slice(0, 2)).toEqual([1, { cardId: 50, zone: ZoneName.STACK }]);

    answer(0, OK_CARD);

    expect(picker().pending).toMatchObject({
      kind: 'arrow',
      source: { playerId: 1, zone: ZoneName.STACK, cardId: 50, name: 'Bolt' },
      min: 1,
      max: 1,
      picked: 0,
    });
  });

  it('starts the pick with the server target counts', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }], [], { minTargets: 2, maxTargets: 3 }));
    expect(picker().pending).toMatchObject({ kind: 'arrow', min: 2, max: 3, picked: 0 });
  });

  it('does not start a pick that takes no targets', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }], [], { minTargets: 0, maxTargets: 0 }));
    expect(picker().pending).toBeNull();
  });

  it('also starts when only players are legal', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [], [2]));
    expect(picker().pending?.source.cardId).toBe(50);
  });

  it('starts targeting when only unknown cards are present and accepts them', () => {
    const { cast, answer, picker, game } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [], [], { unknownCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 25 }] }));
    const pending = picker().pending;
    expect(pending).toMatchObject({
      kind: 'arrow',
      source: { cardId: 50 },
    });
    expect(pending?.kind === 'arrow' && pending.targets?.unknownCardKeys.has('2-table-25')).toBe(true);
    const unknownEl = addElement({ 'data-card-id': '25', 'data-card-owner': '2', 'data-card-zone': ZoneName.TABLE });
    fireEvent.click(unknownEl);
    expect(game.createArrow).toHaveBeenCalledTimes(1);
  });

  it('attaches the ValidTargets snapshot to the pending arrow pick', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20, wardCosts: ['{2}'] }], [], {
      promptText: 'Choose target creature',
      targetZones: [ZoneName.TABLE],
      allowDuplicateTargets: true,
    }));
    const pending = picker().pending;
    expect(pending?.kind).toBe('arrow');
    if (pending?.kind === 'arrow') {
      expect(pending.targets?.promptText).toBe('Choose target creature');
      expect(pending.targets?.targetZones).toEqual([ZoneName.TABLE]);
      expect(pending.targets?.allowDuplicateTargets).toBe(true);
      expect(pending.targets?.wardCostsByCardKey.get('2-table-20')).toEqual(['{2}']);
    }
  });

  it('shows an advisory info toast when STATUS_OK has minTargets > 0 and no legal or unknown targets', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [], [], { minTargets: 1, maxTargets: 1 }));
    expect(picker().pending).toBeNull();
    expect(hoisted.pushToast).toHaveBeenCalledWith('AutoTargetOnCast.noLegalTargets', {
      severity: 'info',
      sessionScoped: true,
    });
  });

  it('does not show the no-legal-targets toast when minTargets is 0', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, response(0, [], [], { minTargets: 0, maxTargets: 2 }));
    expect(picker().pending).toBeNull();
    expect(hoisted.pushToast).not.toHaveBeenCalled();
  });

  describe('multi-slot targetSlots', () => {
    it('starts on slot 0 when slot 0 is empty (min 0) and slot 1 has legal targets', () => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Modal Charm');
      answer(0, response(0, [], [], {
        targetSlots: [
          {
            legalCards: [],
            unknownCards: [],
            legalPlayerIds: [],
            minTargets: 0,
            maxTargets: 1,
            promptText: 'Optional first target',
          },
          {
            legalCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }],
            unknownCards: [],
            legalPlayerIds: [],
            minTargets: 1,
            maxTargets: 1,
            promptText: 'Required second target',
          },
        ],
      }));
      const pending = picker().pending;
      expect(pending?.kind).toBe('arrow');
      if (pending?.kind === 'arrow') {
        expect(pending.slotIndex).toBe(0);
        expect(pending.slots).toHaveLength(2);
        expect(pending.targets?.promptText).toBe('Optional first target');
      }
      expect(hoisted.pushToast).not.toHaveBeenCalled();
    });

    it('emits noLegalTargets toast when no slot has targets and at least one requires a target', () => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Modal Charm');
      answer(0, response(0, [], [], {
        targetSlots: [
          { legalCards: [], unknownCards: [], legalPlayerIds: [], minTargets: 0, maxTargets: 1 },
          { legalCards: [], unknownCards: [], legalPlayerIds: [], minTargets: 1, maxTargets: 1 },
        ],
      }));
      expect(picker().pending).toBeNull();
      expect(hoisted.pushToast).toHaveBeenCalledWith('AutoTargetOnCast.noLegalTargets', {
        severity: 'info',
        sessionScoped: true,
      });
    });

    it('does not start a pick when every slot has maxTargets 0', () => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Modal Charm');
      answer(0, response(0, [], [], {
        targetSlots: [
          { legalCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }], minTargets: 0, maxTargets: 0 },
          { legalCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 21 }], minTargets: 0, maxTargets: 0 },
        ],
      }));
      expect(picker().pending).toBeNull();
    });

    it('steps from slot 0 to slot 1 enforcing each active slot legal set', () => {
      const { cast, answer, picker, game } = setup();
      cast(30, 50, 'Two-Step');
      answer(0, response(0, [], [], {
        targetSlots: [
          {
            legalCards: [{ playerId: 2, zone: ZoneName.TABLE, cardId: 20 }],
            minTargets: 1,
            maxTargets: 1,
            promptText: 'Slot A',
          },
          {
            legalCards: [{ playerId: 1, zone: ZoneName.GRAVE, cardId: 33 }],
            minTargets: 1,
            maxTargets: 1,
            promptText: 'Slot B',
          },
        ],
      }));
      const slotA = addElement({ 'data-card-id': '20', 'data-card-owner': '2', 'data-card-zone': ZoneName.TABLE });
      const slotB = addElement({ 'data-card-id': '33', 'data-card-owner': '1', 'data-card-zone': ZoneName.GRAVE });

      // Clicking slot B while on slot A does nothing.
      fireEvent.click(slotB);
      expect(game.createArrow).not.toHaveBeenCalled();

      // Clicking slot A advances to slot B.
      fireEvent.click(slotA);
      expect(picker().pending).toMatchObject({ kind: 'arrow', slotIndex: 1 });

      // Clicking slot B finishes.
      fireEvent.click(slotB);
      expect(picker().pending).toBeNull();
      expect(game.createArrow).toHaveBeenCalledTimes(2);
    });
  });

  it.each([
    ['NO_SCRIPT', response(1)],
    ['NO_TARGETS', response(2)],
    ['UNSUPPORTED', response(3)],
    ['OK with nothing legal', response(0)],
  ])('does not pick on %s', (_name, resp) => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, resp);
    expect(picker().pending).toBeNull();
  });

  it('does not pick when the query fails', () => {
    const { cast, calls, picker } = setup();
    cast(30, 50, 'Bolt');
    act(() => calls[0].onError());
    expect(picker().pending).toBeNull();
  });

  it('sends no query with the setting off', () => {
    vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, autoTargetOnCast: false });
    const { cast, calls, picker } = setup();
    cast(30, 50, 'Bolt');
    expect(calls).toHaveLength(0);
    expect(picker().pending).toBeNull();
  });

  it('sends no query when read-only', () => {
    const { cast, calls } = setup({ readOnly: true });
    cast(30, 50, 'Bolt');
    expect(calls).toHaveLength(0);
  });

  it('ignores a card already on the stack at mount', () => {
    const { calls, picker } = setup({ stack: [makeCard({ id: 60, name: 'Old' })] });
    expect(calls).toHaveLength(0);
    expect(picker().pending).toBeNull();
  });

  it('ignores a card appearing on another player\'s stack', () => {
    const { cast, calls } = setup();
    cast(40, 70, 'Theirs', 2);
    expect(calls).toHaveLength(0);
  });

  it('lets only the latest query act', () => {
    const { cast, answer, picker, calls } = setup();
    act(() => {
      cast(30, 50, 'Bolt');
      cast(31, 51, 'Shock');
    });
    expect(calls).toHaveLength(2);

    answer(0, OK_CARD);
    expect(picker().pending).toBeNull();

    answer(1, OK_CARD);
    expect(picker().pending?.source.cardId).toBe(51);
  });

  it('drops an answer for a card that left the stack', () => {
    const { cast, answer, picker, store } = setup();
    cast(30, 50, 'Bolt');
    act(() => {
      store.dispatch(games.Actions.cardMovedBetweenZones({
        gameId: 1,
        fromPlayerId: 1,
        fromZone: ZoneName.STACK,
        fromCardId: 50,
        toPlayerId: 1,
        toZone: ZoneName.GRAVE,
        card: makeCard({ id: 50, name: 'Bolt' }),
      }));
    });
    answer(0, OK_CARD);
    expect(picker().pending).toBeNull();
  });

  it('does not pick while a server prompt is pending', () => {
    const { cast, answer, picker, store } = setup();
    cast(30, 50, 'Bolt');
    act(() => {
      store.dispatch(games.Actions.serverPromptReceived({
        gameId: 1, prompt: { promptId: 1 } as never, timeReceived: 0,
      }));
    });
    answer(0, OK_CARD);
    expect(picker().pending).toBeNull();
  });

  it('does not pick while a modal dialog is open', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    addElement({ class: 'MuiDialog-root', role: 'dialog' });
    answer(0, OK_CARD);
    expect(picker().pending).toBeNull();
  });

  it('does not replace a pick that is already active', () => {
    const { cast, answer, picker } = setup();
    act(() => picker().startArrow({ playerId: 1, zone: ZoneName.TABLE, cardId: 10, name: 'Manual' }));
    cast(30, 50, 'Bolt');
    answer(0, OK_CARD);
    expect(picker().pending?.source.cardId).toBe(10);
  });

  it('does not pick while a pointer button is held', () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    fireEvent.pointerDown(document.body);
    answer(0, OK_CARD);
    expect(picker().pending).toBeNull();
    fireEvent.pointerUp(document.body);
  });

  it('sends the arrow on the next click on a card, and Escape cancels', () => {
    const { cast, answer, picker, game } = setup();
    cast(30, 50, 'Bolt');
    answer(0, OK_CARD);
    const target = addElement({ 'data-card-id': '20', 'data-card-owner': '2', 'data-card-zone': ZoneName.TABLE });

    fireEvent.click(target);

    expect(game.createArrow).toHaveBeenCalledWith(1, expect.objectContaining({
      startPlayerId: 1, startZone: ZoneName.STACK, startCardId: 50, targetPlayerId: 2, targetCardId: 20,
    }));
    expect(picker().pending).toBeNull();

    cast(31, 51, 'Shock');
    answer(1, OK_CARD);
    expect(picker().pending?.source.cardId).toBe(51);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker().pending).toBeNull();
  });

  it('leaves a click on anything but a listed target alone and keeps the pick', () => {
    const { cast, answer, picker, game } = setup();
    cast(30, 50, 'Bolt');
    answer(0, OK_CARD);
    const land = addElement({ 'data-card-id': '21', 'data-card-owner': '1', 'data-card-zone': ZoneName.TABLE });
    const onLandClick = vi.fn();
    land.addEventListener('click', onLandClick);

    fireEvent.click(land);
    fireEvent.click(document.body);

    expect(onLandClick).toHaveBeenCalledTimes(1);
    expect(game.createArrow).not.toHaveBeenCalled();
    expect(picker().pending?.source.cardId).toBe(50);
    expect(picker().pickArrowAt(land)).toBe(false);
    expect(picker().pending?.source.cardId).toBe(50);

    fireEvent.click(addElement({ 'data-card-id': '20', 'data-card-owner': '2', 'data-card-zone': ZoneName.TABLE }));
    expect(game.createArrow).toHaveBeenCalledTimes(1);
    expect(picker().pending).toBeNull();
  });

  it('watches only <body>\'s own children for a dialog while its pick is up, not the whole page (#851)', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const querySelector = vi.spyOn(document, 'querySelector');
    try {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Bolt');
      answer(0, OK_CARD);
      expect(picker().pending).not.toBeNull();
      const bodyWatches = observe.mock.calls.filter(([node]) => node === document.body);
      expect(bodyWatches.length).toBeGreaterThan(0);
      expect(bodyWatches.every(([, options]) => !options?.subtree)).toBe(true);

      // A change deep in the page (a hover, a chat row) runs no document-wide dialog query.
      const row = addElement({});
      querySelector.mockClear();
      await act(async () => {
        row.appendChild(document.createElement('span'));
        await Promise.resolve();
      });
      expect(querySelector.mock.calls.filter(([selector]) => String(selector).includes('MuiDialog'))).toEqual([]);
      expect(picker().pending).not.toBeNull();
    } finally {
      observe.mockRestore();
      querySelector.mockRestore();
    }
  });

  it('cancels its own pick when a modal dialog opens or the card leaves, but not a manual one', async () => {
    const { cast, answer, picker } = setup();
    cast(30, 50, 'Bolt');
    answer(0, OK_CARD);
    expect(picker().pending).not.toBeNull();
    await act(async () => {
      addElement({ class: 'MuiDialog-root', role: 'dialog' });
      await Promise.resolve();
    });
    expect(picker().pending).toBeNull();

    added.splice(0).forEach((el) => el.remove());
    act(() => picker().startArrow({ playerId: 1, zone: ZoneName.TABLE, cardId: 10, name: 'Manual' }));
    await act(async () => {
      addElement({ class: 'MuiDialog-root', role: 'dialog' });
      await Promise.resolve();
    });
    expect(picker().pending?.source.cardId).toBe(10);
  });

  describe('simultaneous trigger offers', () => {
    const triggerCard = (id: number, name: string) =>
      makeCard({ id, name, destroyOnZoneChange: true, annotation: 'Trigger: deal 1 damage to any target.' });
    const insertTrigger = (store: ReturnType<typeof setup>['store'], id: number, name: string) => {
      store.dispatch(games.Actions.cardInsertedIntoZone({
        gameId: 1, playerId: 1, zoneName: ZoneName.STACK, card: triggerCard(id, name),
      }));
    };

    it('waits for trigger ordering instead of starting targeting when several triggers arrive together', () => {
      const { store, calls, picker } = setup();
      act(() => {
        insertTrigger(store, 70, 'First Trigger');
        insertTrigger(store, 71, 'Second Trigger');
      });
      expect(calls).toHaveLength(0);
      expect(picker().pending).toBeNull();
    });

    it('still starts targeting for a single trigger offer', () => {
      const { store, calls, answer, picker } = setup();
      act(() => insertTrigger(store, 70, 'Only Trigger'));
      expect(calls).toHaveLength(1);
      answer(0, OK_CARD);
      expect(picker().pending).toMatchObject({ kind: 'arrow', source: { cardId: 70 } });
    });

    it('starts targeting for the last deferred trigger once the others leave the stack', () => {
      const { store, calls, answer, picker } = setup();
      act(() => {
        insertTrigger(store, 70, 'First Trigger');
        insertTrigger(store, 71, 'Second Trigger');
      });
      expect(calls).toHaveLength(0);
      act(() => {
        store.dispatch(games.Actions.cardRemovedFromZone({
          gameId: 1, playerId: 1, zoneName: ZoneName.STACK, cardId: 71,
        }));
      });
      expect(calls).toHaveLength(1);
      answer(0, OK_CARD);
      expect(picker().pending).toMatchObject({ kind: 'arrow', source: { cardId: 70 } });
    });
  });

  describe('failure reporting', () => {
    const ERROR_TOAST = { severity: 'error', sessionScoped: true };

    it('reports one failure per cast card when the query fails', () => {
      const { cast, calls } = setup();
      cast(30, 50, 'Bolt');
      act(() => calls[0].onError());
      cast(31, 51, 'Shock');
      act(() => calls[1].onError());
      expect(hoisted.pushToast).toHaveBeenCalledTimes(2);
      expect(hoisted.pushToast).toHaveBeenCalledWith('ValidTargetsFailure.queryFailed', ERROR_TOAST);
    });

    it('reports a repeated failure for the same card only once', () => {
      const { cast, calls } = setup();
      cast(30, 50, 'Bolt');
      act(() => {
        calls[0].onError();
        calls[0].onError();
      });
      expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['NO_SCRIPT', 1],
      ['UNSUPPORTED', 3],
    ])('reports a %s answer once and starts no picker', (_name, status) => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Bolt');
      answer(0, response(status));
      answer(0, response(status));
      expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
      expect(picker().pending).toBeNull();
    });

    it('reports nothing and starts no picker for a spell with no targets (NO_TARGETS)', () => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Grizzly Bears');
      answer(0, response(2));
      cast(31, 51, 'Sol Ring');
      answer(1, response(2));
      expect(hoisted.pushToast).not.toHaveBeenCalled();
      expect(picker().pending).toBeNull();
    });

    it('starts the picker without a failure toast on an OK answer', () => {
      const { cast, answer, picker } = setup();
      cast(30, 50, 'Bolt');
      answer(0, OK_CARD);
      expect(picker().pending).not.toBeNull();
      expect(hoisted.pushToast).not.toHaveBeenCalled();
    });

    it('reports nothing for a superseded query or after unmount', () => {
      const { cast, calls, unmount } = setup();
      act(() => {
        cast(30, 50, 'Bolt');
        cast(31, 51, 'Shock');
      });
      act(() => calls[0].onError());
      expect(hoisted.pushToast).not.toHaveBeenCalled();
      unmount();
      act(() => calls[1].onError());
      expect(hoisted.pushToast).not.toHaveBeenCalled();
    });

    it('shows no failure toast in read-only replay', () => {
      const { cast } = setup({ readOnly: true });
      cast(30, 50, 'Bolt');
      expect(hoisted.pushToast).not.toHaveBeenCalled();
    });
  });
});
