import { act, fireEvent, renderHook } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZoneName } from '@autotrice/sockatrice';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { RadialCardRef, RadialSource } from '../activation/radialSources';
import { useRadialGestures } from '../activation/useRadialGestures';
import { createManaRadialSource, UNDO_MANA_OPTION_ID } from './manaRadialSource';
import type { LandRadialMana } from './useLandRadialMana';

const ALTAR_ID = 4;
const added: HTMLElement[] = [];
const t = ((key: string) => key) as unknown as TFunction;
// A mana source that does not tap: the card is still untapped after its mana was made.
const altar = { id: String(ALTAR_ID), name: 'Ashnod\'s Altar', tapped: false } as unknown as BattlefieldCardViewModel;

function cardElement(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(ALTAR_ID));
  el.setAttribute('data-card-owner', '1');
  el.setAttribute('data-card-zone', ZoneName.TABLE);
  el.getBoundingClientRect = () => ({
    left: 450, top: 300, width: 100, height: 100, x: 450, y: 300, right: 550, bottom: 400, toJSON: () => ({}),
  });
  document.body.appendChild(el);
  added.push(el);
  return el;
}

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  fireEvent.pointerDown(window);
});

function setup(abilities?: { asksOnTap: boolean }) {
  const undo = vi.fn();
  const landRadialMana: LandRadialMana = { provider: () => null, step: () => null, sole: () => null, onCommit: () => undefined };
  const manaSource = createManaRadialSource({
    cardFor: (ref: RadialCardRef) => (ref.cardId === ALTAR_ID ? altar : undefined),
    landRadialMana,
    lastServerMana: { cardId: String(ALTAR_ID), cardName: altar.name },
    undoServerMana: undo,
    canUndo: true,
    t,
  });
  const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
  act(() => {
    hook.result.current.registry.register(manaSource);
    if (abilities) {
      const source: RadialSource = {
        options: () => null,
        onCommit: () => undefined,
        deferred: {
          applies: () => true,
          asksOnTap: () => abilities.asksOnTap,
          loadingLabel: 'Loading',
          load: () => new Promise(() => undefined),
          onCommit: () => undefined,
        },
      };
      hook.result.current.registry.register(source);
    }
  });
  const element = cardElement();
  const click = () => act(() => {
    hook.result.current.claimCardClick({ target: element, clientX: 500, clientY: 350 });
  });
  const requestTap = () => {
    let handled = false;
    act(() => {
      handled = hook.result.current.requestTap({ playerId: 1, zone: ZoneName.TABLE, cardId: ALTAR_ID }, vi.fn());
    });
    return handled;
  };
  const doubleClick = () => {
    let claimed = false;
    act(() => {
      claimed = hook.result.current.claimCardDoubleClick({ target: element });
    });
    return claimed;
  };
  const session = () => hook.result.current.controller.session;
  return { undo, click, requestTap, doubleClick, session };
}

describe('Undo on a mana source that does not tap', () => {
  it('shows Undo on a click without running it', () => {
    const { click, undo, session } = setup();
    click();
    expect(session()?.options.map((o) => o.id)).toEqual([UNDO_MANA_OPTION_ID]);
    expect(undo).not.toHaveBeenCalled();
  });

  it('leaves a request to tap the card as a plain tap', () => {
    const { requestTap, doubleClick, session } = setup();
    expect(requestTap()).toBe(false);
    expect(doubleClick()).toBe(false);
    expect(session()).toBeNull();
  });

  it('closes its own pop-out when the card is tapped another way', () => {
    const { click, requestTap, session } = setup({ asksOnTap: false });
    click();
    expect(requestTap()).toBe(false);
    expect(session()).toBeNull();
  });

  it('still asks when the card also has an ability that taps it', () => {
    const { requestTap, session } = setup({ asksOnTap: true });
    expect(requestTap()).toBe(true);
    expect(session()).not.toBeNull();
  });
});
