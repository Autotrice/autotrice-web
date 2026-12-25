import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import type { TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZoneName } from '@autotrice/sockatrice';

import { createMockWebClient } from '../../../../../../__test-utils__';
import { renderWithProviders, testI18n } from '../../../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../../../__test-utils__/seatFixtures';
import SagaSacrificeBanner from '../../../TurnBar/SagaSacrificeBanner';
import sagaText from '../../../TurnBar/SagaSacrificeBanner.i18n.json';
import { GameIdProvider } from '../../GameIdContext';
import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import { createManaRadialSource, UNDO_MANA_OPTION_ID } from '../lands';
import type { LandRadialMana } from '../lands/useLandRadialMana';
import type { RadialOption, RadialStep } from '../radialMenu.types';
import { RadialGestureProvider } from './RadialGestureContext';
import requiredText from './RequiredDecisionPopOuts.i18n.json';
import { RADIAL_LOADING_ID, type RadialCardRef, type RadialSource } from './radialSources';
import { useRadialGestures, type RadialGestures } from './useRadialGestures';

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };
const CENTER = { x: 500, y: 350 };
const LAND_ID = 4;
const added: HTMLElement[] = [];

function cardElement(cardId: number, zone: string = ZoneName.TABLE): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-card-id', String(cardId));
  el.setAttribute('data-card-owner', '1');
  el.setAttribute('data-card-zone', zone);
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
const ids = (options: readonly RadialOption[] | undefined) => options?.map((o) => o.id);

afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  fireEvent.pointerDown(window);
  vi.useRealTimers();
});

/** A card with the abilities of a source that answers late, next to whatever primary source the test registers. */
function setup(primary: RadialSource) {
  const pending: Array<(options: RadialOption[] | null) => void> = [];
  const abilityCommit = vi.fn();
  const abilities: RadialSource = {
    options: () => null,
    onCommit: () => undefined,
    deferred: {
      applies: (card) => card.cardId === LAND_ID,
      loadingLabel: 'Loading',
      load: () => new Promise<RadialOption[] | null>((resolve) => pending.push(resolve)),
      onCommit: abilityCommit,
    },
  };
  const hook = renderHook(() => useRadialGestures({ enabled: true, moreLabel: 'More' }));
  act(() => {
    hook.result.current.registry.register(primary);
    hook.result.current.registry.register(abilities);
  });
  const land = cardElement(LAND_ID);
  const click = () => act(() => {
    hook.result.current.claimCardClick({ target: land, clientX: CENTER.x, clientY: CENTER.y });
  });
  const answer = async (options: RadialOption[] | null, index = 0) => {
    await act(async () => {
      pending[index](options);
      await Promise.resolve();
    });
  };
  const session = () => hook.result.current.controller.session;
  const controller = () => hook.result.current.controller;
  const pick = (index: number) => act(() => {
    controller().highlight(index);
    controller().commit();
  });
  return { ...hook, click, answer, session, controller, pick, abilityCommit };
}

describe('Undo and abilities on the same land', () => {
  const t = ((key: string) => key) as unknown as TFunction;
  const land = { id: String(LAND_ID), name: 'Sol Ring', tapped: true } as unknown as BattlefieldCardViewModel;

  function undoSource(undoServerMana: () => void) {
    // No mana to add (the land is tapped): Undo is the only thing the mana source offers.
    const landRadialMana: LandRadialMana = { provider: () => null, step: () => null, sole: () => null, onCommit: () => undefined };
    return createManaRadialSource({
      cardFor: (ref: RadialCardRef) => (ref.cardId === LAND_ID ? land : undefined),
      landRadialMana,
      lastServerMana: { cardId: String(LAND_ID), cardName: 'Sol Ring' },
      undoServerMana,
      canUndo: true,
      t,
    });
  }

  it('opens a pop-out on a click instead of undoing, and shows Undo with the loaded ability chips', async () => {
    const undo = vi.fn();
    const { click, answer, session } = setup(undoSource(undo));

    click();
    expect(undo).not.toHaveBeenCalled();
    expect(ids(session()?.options)).toEqual([UNDO_MANA_OPTION_ID, RADIAL_LOADING_ID]);

    await answer([chip('a'), chip('b')]);
    expect(ids(session()?.options)).toEqual([UNDO_MANA_OPTION_ID, 'a', 'b']);
    expect(undo).not.toHaveBeenCalled();
  });

  it('runs Undo from its chip and the ability from its own, each on its own source', async () => {
    const undo = vi.fn();
    const { click, answer, pick, abilityCommit, session } = setup(undoSource(undo));

    click();
    await answer([chip('a')]);
    pick(1);
    expect(abilityCommit).toHaveBeenCalledTimes(1);
    expect(undo).not.toHaveBeenCalled();
    expect(session()).toBeNull();

    click();
    await answer([chip('a')], 1);
    pick(0);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(abilityCommit).toHaveBeenCalledTimes(1);
  });
});

describe('Back from a mana step on a card with ability chips', () => {
  const second: RadialStep = { caption: 'Second', options: [mana('W1'), mana('W2')] };

  function manaSource(): RadialSource {
    return {
      options: (card) => (card.cardId === LAND_ID ? { caption: 'First', options: [mana('W'), mana('U')] } : null),
      onCommit: (_card, option) => (option.id === 'W' ? second : undefined),
    };
  }

  it('returns to a first step that still has the chips that had loaded', async () => {
    const { click, answer, pick, controller, session } = setup(manaSource());

    click();
    await answer([chip('a'), chip('b')]);
    pick(0);
    expect(ids(session()?.options)).toEqual(['W1', 'W2']);

    act(() => controller().back());
    expect(ids(session()?.options)).toEqual(['W', 'U', 'a', 'b']);
    expect(session()?.caption).toBe('First');
  });

  it('keeps the chips that arrive while the follow-up step is showing, for when Back returns', async () => {
    const { click, answer, pick, controller, session } = setup(manaSource());

    click();
    expect(ids(session()?.options)).toEqual(['W', 'U', RADIAL_LOADING_ID]);
    pick(0);
    expect(ids(session()?.options)).toEqual(['W1', 'W2']);

    await answer([chip('a')]);
    // The second step is not disturbed by the late answer.
    expect(ids(session()?.options)).toEqual(['W1', 'W2']);

    act(() => controller().back());
    expect(ids(session()?.options)).toEqual(['W', 'U', 'a']);
  });
});

describe('a required saga sacrifice while abilities are loading', () => {
  const SAGA = { cardId: 7, cardName: 'The Bath Song', chapters: 3 };

  it('does not cancel the loading pop-out, lets the late answer land, and asks once it closes', async () => {
    testI18n.addResourceBundle('en-US', 'translation', { ...sagaText, ...requiredText }, true, true);
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
      automateCardEffects: true,
    });
    const game = preloadedState.games.games[1];
    game.sagaSacrifices = [SAGA];
    const bridge = { current: null as RadialGestures | null };
    renderWithProviders(
      <MotionConfig reducedMotion="always">
        <GameIdProvider value={1}>
          <RadialGestureProvider enabled blocked={false} bridge={bridge}>
            <SagaSacrificeBanner inline />
          </RadialGestureProvider>
        </GameIdProvider>
      </MotionConfig>,
      { preloadedState, webClient: createMockWebClient() },
    );

    let resolveLoad: (options: RadialOption[] | null) => void = () => undefined;
    const onCommit = vi.fn();
    act(() => {
      bridge.current!.registry.register({
        options: () => null,
        onCommit: () => undefined,
        deferred: {
          applies: (card) => card.cardId === 3,
          loadingLabel: 'Loading',
          load: () => new Promise<RadialOption[] | null>((resolve) => {
            resolveLoad = resolve;
          }),
          onCommit,
        },
      });
    });
    const permanent = cardElement(3);
    act(() => {
      bridge.current!.claimCardClick({ target: permanent, clientX: CENTER.x, clientY: CENTER.y });
    });
    expect(screen.getByRole('menuitem', { name: 'Loading' })).toBeInTheDocument();

    // The Saga's decision arrives, with its card on screen, while the chip still loads.
    cardElement(7);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.getByTestId('saga-sacrifice')).toBeInTheDocument();

    await act(async () => {
      resolveLoad([chip('a')]);
      await Promise.resolve();
    });
    expect(screen.getByRole('menuitem', { name: 'Ability a' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Loading' })).not.toBeInTheDocument();

    act(() => bridge.current!.controller.cancel());
    await waitFor(() => expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Sacrifice The Bath Song?'));
    vi.unstubAllGlobals();
  });
});
