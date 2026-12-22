import { act, fireEvent, renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RadialOption } from '../radialMenu.types';
import { RADIAL_LOADING_ID, type DeferredRadialOptions, type RadialCardRef, type RadialSource } from './radialSources';
import { RADIAL_LOAD_TIMEOUT_MS, useRadialGestures } from './useRadialGestures';

// The saved mode (#711) is covered by useRadialGestures.mode.spec.ts; here every test
// uses the default, left-click.
vi.mock('@app/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@app/hooks')>();
  const { PREFERENCE_DEFAULTS } = await import('@app/types');
  return {
    ...actual,
    usePreference: (key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key],
  };
});

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };
const CENTER = { x: 500, y: 350 };
const added: HTMLElement[] = [];

function cardElement(cardId: number): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', '1');
  el.setAttribute('data-card-zone', ZoneName.TABLE);
  el.getBoundingClientRect = () => ({
    ...ANCHOR, x: ANCHOR.left, y: ANCHOR.top, right: ANCHOR.left + ANCHOR.width, bottom: ANCHOR.top + ANCHOR.height,
    toJSON: () => ({}),
  });
  document.body.appendChild(el);
  added.push(el);
  return el;
}

const chip = (id: string): RadialOption => ({ id, label: `Ability ${id}`, icon: null, chip: true });
const mana = (id: string): RadialOption => ({ id, label: `Add ${id}`, icon: id });

interface Pending {
  resolve: (options: RadialOption[] | null) => void;
}

function setup(primary: RadialOption[] | null = null, extra: Partial<DeferredRadialOptions> = {}) {
  const pending: Pending[] = [];
  const load = vi.fn(() => new Promise<RadialOption[] | null>((resolve) => pending.push({ resolve })));
  const deferredCommit = vi.fn();
  const primaryCommit = vi.fn();
  const deferred: DeferredRadialOptions = {
    applies: (card) => card.cardId === 1 || card.cardId === 2,
    loadingLabel: 'Loading',
    load,
    onCommit: deferredCommit,
    ...extra,
  };
  const source: RadialSource = {
    options: (card) => (card.cardId === 1 ? primary : null),
    onCommit: primaryCommit,
    deferred,
  };
  const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
  act(() => {
    hook.result.current.registry.register(source);
  });
  const click = (el: Element) => act(() => {
    hook.result.current.claimCardClick({ target: el, clientX: CENTER.x, clientY: CENTER.y });
  });
  const answer = async (index: number, options: RadialOption[] | null) => {
    await act(async () => {
      pending[index].resolve(options);
      await Promise.resolve();
    });
  };
  const session = () => hook.result.current.controller.session;
  return { ...hook, load, pending, answer, click, session, deferredCommit, primaryCommit };
}

afterEach(() => {
  vi.useRealTimers();
  added.splice(0).forEach((el) => el.remove());
  fireEvent.pointerDown(window);
});

describe('options that arrive after the pop-out opens', () => {
  it('opens at once on a disabled loading chip, asks once, then swaps in the answer', async () => {
    const { click, load, answer, session } = setup();
    expect(load).not.toHaveBeenCalled();
    click(cardElement(2));
    expect(session()?.options.map((o) => o.id)).toEqual([RADIAL_LOADING_ID]);
    expect(session()?.options[0]).toMatchObject({ label: 'Loading', chip: true, disabled: true });
    expect(load).toHaveBeenCalledTimes(1);
    await answer(0, [chip('a'), chip('b')]);
    expect(session()?.options.map((o) => o.id)).toEqual(['a', 'b']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for a double-click, which it leaves to tap the card', () => {
    const { result, load } = setup();
    const card = cardElement(2);
    expect(result.current.claimCardDoubleClick({ target: card })).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('closes when the answer holds no options, or the query fails', async () => {
    const first = setup();
    first.click(cardElement(2));
    await first.answer(0, null);
    expect(first.session()).toBeNull();
  });

  it('ignores an answer that arrives after the menu closed', async () => {
    const { click, answer, session, result } = setup();
    click(cardElement(2));
    act(() => result.current.controller.cancel());
    await answer(0, [chip('a')]);
    expect(session()).toBeNull();
  });

  it('ignores an answer for a card the menu has since moved off', async () => {
    const { click, answer, session, load } = setup();
    const a = cardElement(2);
    click(a);
    click(cardElement(1));
    expect(load).toHaveBeenCalledTimes(2);
    await answer(0, [chip('stale')]);
    expect(session()?.card.cardId).toBe(1);
    expect(session()?.options.map((o) => o.id)).toEqual([RADIAL_LOADING_ID]);
    await answer(1, [chip('fresh')]);
    expect(session()?.options.map((o) => o.id)).toEqual(['fresh']);
  });

  it('keeps a land\'s mana orbs while the abilities load, and shows both after', async () => {
    const { click, answer, session, load } = setup([mana('W'), mana('U')]);
    click(cardElement(1));
    expect(session()?.options.map((o) => o.id)).toEqual(['W', 'U', RADIAL_LOADING_ID]);
    await answer(0, [chip('a')]);
    expect(session()?.options.map((o) => o.id)).toEqual(['W', 'U', 'a']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the mana orbs when there are no abilities', async () => {
    const { click, answer, session } = setup([mana('W'), mana('U')]);
    click(cardElement(1));
    await answer(0, null);
    expect(session()?.options.map((o) => o.id)).toEqual(['W', 'U']);
  });

  it('still taps a single-mana land on one click, with no query', () => {
    const { click, load, session, primaryCommit } = setup([mana('G')]);
    click(cardElement(1));
    expect(primaryCommit).toHaveBeenCalledTimes(1);
    expect(session()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('sends a loaded option to the deferred source and a mana orb to the first', async () => {
    const { click, answer, session, result, deferredCommit, primaryCommit } = setup([mana('W'), mana('U')]);
    click(cardElement(1));
    await answer(0, [chip('a')]);
    act(() => {
      result.current.controller.highlight(2);
      result.current.controller.commit();
    });
    expect(deferredCommit).toHaveBeenCalledTimes(1);
    expect(deferredCommit.mock.calls[0][0]).toEqual<RadialCardRef>({ playerId: 1, zone: ZoneName.TABLE, cardId: 1 });
    expect(primaryCommit).not.toHaveBeenCalled();
    expect(session()).toBeNull();
    click(cardElement(1));
    await answer(1, null);
    act(() => {
      result.current.controller.highlight(0);
      result.current.controller.commit();
    });
    expect(primaryCommit).toHaveBeenCalledTimes(1);
  });

  it('pages more than six chips with More', async () => {
    const { click, answer, session } = setup();
    click(cardElement(2));
    await answer(0, ['1', '2', '3', '4', '5', '6', '7', '8'].map(chip));
    const ids = session()?.options.map((o) => o.id) ?? [];
    expect(ids).toEqual(['1', '2', '3', '4', '5', '__more']);
    expect(session()?.allOptions).toHaveLength(8);
  });
});

describe('a Tap/Untap lead option and the plain-click fallback', () => {
  const tapChip = chip('tap');
  const withTap = () => {
    const fallback = vi.fn();
    return { fallback, ...setup(null, { lead: () => [tapChip], fallback }) };
  };
  const disabled = (id: string): RadialOption => ({ ...chip(id), disabled: true });

  it('shows Tap at once, keeps it ahead of the loaded abilities, and sends it to the deferred source', async () => {
    const { click, answer, session, result, deferredCommit, fallback } = withTap();
    click(cardElement(2));
    expect(session()?.options.map((o) => o.id)).toEqual(['tap', RADIAL_LOADING_ID]);
    await answer(0, [chip('a')]);
    expect(session()?.options.map((o) => o.id)).toEqual(['tap', 'a']);
    act(() => {
      result.current.controller.highlight(0);
      result.current.controller.commit();
    });
    expect(deferredCommit).toHaveBeenCalledExactlyOnceWith({ playerId: 1, zone: ZoneName.TABLE, cardId: 2 }, tapChip);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('Tap can be picked before the answer arrives, and the late answer is ignored', async () => {
    const { click, answer, session, result, deferredCommit } = withTap();
    click(cardElement(2));
    act(() => {
      result.current.controller.highlight(0);
      result.current.controller.commit();
    });
    expect(deferredCommit).toHaveBeenCalledTimes(1);
    await answer(0, [chip('a')]);
    expect(session()).toBeNull();
  });

  it.each([
    ['no abilities', null],
    ['only abilities the server cannot run', [disabled('a'), disabled('b')]],
  ])('a click on a card with %s closes the pop-out and acts as a plain click', async (_name, options) => {
    const { click, answer, session, fallback, deferredCommit } = withTap();
    click(cardElement(2));
    await answer(0, options);
    expect(session()).toBeNull();
    expect(fallback).toHaveBeenCalledExactlyOnceWith({ playerId: 1, zone: ZoneName.TABLE, cardId: 2 });
    expect(deferredCommit).not.toHaveBeenCalled();
  });

  it('does not fall back when the card has its own options (mana orbs)', async () => {
    const fallback = vi.fn();
    const land = setup([mana('W'), mana('U')], { lead: () => [tapChip], fallback });
    land.click(cardElement(1));
    await land.answer(0, [disabled('a')]);
    expect(land.session()?.options.map((o) => o.id)).toEqual(['W', 'U', 'tap', 'a']);
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe('a double-click on a card that only may have abilities', () => {
  const press = (el: Element) => act(() => {
    fireEvent.pointerDown(el, { pointerType: 'mouse', button: 0 });
  });

  it.each(['before the second press', 'between the second click and the double-click', 'after the double-click'])(
    'is left to tap the card and leaves no pop-out, with the answer arriving %s',
    async (when) => {
      const fallback = vi.fn();
      const { result, click, answer, session, pending } = setup(null, { fallback });
      const el = cardElement(2);
      press(el);
      click(el);
      if (when === 'before the second press') {
        await answer(0, null);
      }
      const settled = fallback.mock.calls.length;
      press(el);
      click(el);
      if (when === 'between the second click and the double-click') {
        await answer(0, null);
      }
      let claimed = true;
      act(() => {
        claimed = result.current.claimCardDoubleClick({ target: el });
      });
      expect(claimed).toBe(false);
      expect(session()).toBeNull();
      for (let i = 0; i < pending.length; i++) {
        await answer(i, [chip('a')]);
      }
      expect(session()).toBeNull();
      // Nothing beyond what the first click's own answer did: a late answer never acts on top of the double-click.
      expect(fallback).toHaveBeenCalledTimes(settled);
    },
  );

  it('is claimed after the first click tapped the card for its only mana', () => {
    let options: RadialOption[] | null = [mana('G')];
    const onCommit = vi.fn(() => {
      options = null;
      return undefined;
    });
    const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
    act(() => {
      hook.result.current.registry.register({
        options: () => options,
        onCommit,
        deferred: { applies: () => true, loadingLabel: 'Loading', load: () => new Promise(() => {}), onCommit: vi.fn() },
      });
    });
    const el = cardElement(2);
    const clickCard = () => {
      press(el);
      act(() => {
        hook.result.current.claimCardClick({ target: el, clientX: CENTER.x, clientY: CENTER.y });
      });
    };
    clickCard();
    expect(onCommit).toHaveBeenCalledTimes(1);
    clickCard();
    expect(hook.result.current.claimCardDoubleClick({ target: el })).toBe(true);
    // A later double-click is the player's own.
    clickCard();
    clickCard();
    let claimed = true;
    act(() => {
      claimed = hook.result.current.claimCardDoubleClick({ target: el });
    });
    expect(claimed).toBe(false);
  });
});

describe('cards that do not apply', () => {
  it('are not claimed on a click or a press, and nothing is asked', () => {
    const { result, load, session } = setup();
    const plain = cardElement(3);
    expect(result.current.claimCardDoubleClick({ target: plain })).toBe(false);
    let claimed = true;
    act(() => {
      claimed = result.current.claimCardClick({ target: plain, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(claimed).toBe(false);
    expect(session()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});

describe('a query that never answers', () => {
  it('closes a pop-out that held only the loading chip', () => {
    vi.useFakeTimers();
    const { click, session } = setup();
    click(cardElement(2));
    expect(session()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(RADIAL_LOAD_TIMEOUT_MS + 10);
    });
    expect(session()).toBeNull();
  });

  it('drops the loading chip and keeps the mana orbs', () => {
    vi.useFakeTimers();
    const { click, session } = setup([mana('W'), mana('U')]);
    click(cardElement(1));
    act(() => {
      vi.advanceTimersByTime(RADIAL_LOAD_TIMEOUT_MS + 10);
    });
    expect(session()?.options.map((o) => o.id)).toEqual(['W', 'U']);
  });
});
