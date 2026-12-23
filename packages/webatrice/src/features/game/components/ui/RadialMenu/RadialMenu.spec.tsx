import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ESCAPE_SELECTION, registerEscape } from '../../../hooks/escapeStack';
import RadialMenu from './RadialMenu';
import { DEFAULT_RADIAL_SIZING, RADIAL_BACK_RADIUS, RADIAL_CHIP_WIDTH, layoutArcMenu, rectCenter } from './radialGeometry';
import type { RadialCommitResult, RadialMenuController, RadialOption, RadialStep } from './radialMenu.types';
import { useRadialMenu, type UseRadialMenuOptions } from './useRadialMenu';

interface TestCard {
  id: string;
  colors: string[];
  /** Ability texts, offered as chips after the colours. */
  abilities?: string[];
}

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };

function optionsFor(card: TestCard): RadialOption[] | null {
  if (card.colors.length === 0 && !card.abilities?.length) {
    return null;
  }
  return [
    ...card.colors.map((color) => ({
      id: color,
      label: `Add ${color}`,
      icon: <span>{color}</span>,
      ...(color === 'X' ? { disabled: true, disabledReason: 'Not now' } : {}),
    })),
    ...(card.abilities ?? []).map((text, index) => ({ id: `ability-${index}`, label: text, icon: null, chip: true })),
  ];
}

let controller: RadialMenuController<TestCard>;

function Harness(props: Partial<UseRadialMenuOptions<TestCard>>) {
  controller = useRadialMenu<TestCard>({ provider: optionsFor, onCommit: () => {}, moreLabel: 'More', ...props });
  return (
    <MotionConfig reducedMotion="always">
      <button type="button">outside</button>
      <RadialMenu controller={controller} label="Tap for mana" />
    </MotionConfig>
  );
}

const LAND: TestCard = { id: 'land', colors: ['W', 'U', 'B'] };
const WINDOW = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
const layout = layoutArcMenu(ANCHOR, [false, false, false], WINDOW, DEFAULT_RADIAL_SIZING);

function setup(props: Partial<UseRadialMenuOptions<TestCard>> = {}) {
  const onCommit = vi.fn();
  const onCancel = vi.fn();
  const utils = render(<Harness onCommit={onCommit} onCancel={onCancel} {...props} />);
  return { ...utils, onCommit, onCancel };
}

function open(card: TestCard = LAND, options?: Parameters<RadialMenuController<TestCard>['open']>[2]) {
  let opened = false;
  act(() => {
    opened = controller.open(card, ANCHOR, options);
  });
  return opened;
}

async function expectClosed() {
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RadialMenu', () => {
  it('renders nothing until opened', () => {
    setup();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens with one labelled option per entry, focused for the keyboard', () => {
    setup();
    expect(open()).toBe(true);
    const menu = screen.getByRole('menu', { name: 'Tap for mana' });
    expect(screen.getAllByRole('menuitem').map((orb) => orb.getAttribute('aria-label')))
      .toEqual(['Add W', 'Add U', 'Add B']);
    expect(menu).toHaveFocus();
    expect(menu).toHaveClass('fixed');
  });

  it('does not open when the provider has nothing', () => {
    setup();
    expect(open({ id: 'plain', colors: [] })).toBe(false);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('highlights the option nearest the pointer', () => {
    setup();
    open();
    act(() => controller.move(layout.options[1]));
    const orbs = screen.getAllByRole('menuitem');
    expect(orbs[1]).toHaveAttribute('data-highlighted', 'true');
    expect(orbs[0]).not.toHaveAttribute('data-highlighted');
    expect(screen.getByRole('menu')).toHaveAttribute('aria-activedescendant', orbs[1].id);
  });

  it('picks nothing until the pointer leaves the press point, even with an orb right there', () => {
    const { onCommit, onCancel } = setup();
    open(LAND, { pointer: layout.options[2] });
    act(() => controller.move(layout.options[2]));
    expect(screen.getAllByRole('menuitem')[2]).not.toHaveAttribute('data-highlighted');
    act(() => controller.commit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);

    open(LAND, { pointer: layout.options[2] });
    act(() => controller.move(rectCenter(ANCHOR)));
    act(() => controller.move(layout.options[2]));
    expect(screen.getAllByRole('menuitem')[2]).toHaveAttribute('data-highlighted', 'true');
  });

  it('commits the highlighted option on release and closes', async () => {
    const { onCommit, onCancel } = setup();
    open();
    act(() => controller.move(layout.options[0]));
    act(() => controller.commit());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(LAND, expect.objectContaining({ id: 'W' }));
    expect(onCancel).not.toHaveBeenCalled();
    await expectClosed();
  });

  it('treats a release in the dead zone as a cancel', async () => {
    const { onCommit, onCancel } = setup();
    open();
    act(() => controller.move(rectCenter(ANCHOR)));
    act(() => controller.commit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledWith(LAND);
    await expectClosed();
  });

  it('treats a release on a disabled orb as a cancel, after showing why it is disabled', async () => {
    const { onCommit, onCancel } = setup();
    open({ id: 'odd', colors: ['G', 'X'] });
    const twoOrbs = layoutArcMenu(ANCHOR, [false, false], WINDOW);
    act(() => controller.move(twoOrbs.options[1]));
    const disabled = screen.getByRole('menuitem', { name: 'Add X (Not now)' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).toHaveAttribute('data-highlighted', 'true');
    expect(screen.getByRole('menu')).toHaveTextContent('Not now');
    act(() => controller.commit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('cancels on Escape before lower Escape layers run', async () => {
    const lower = vi.fn(() => true);
    const unregister = registerEscape(ESCAPE_SELECTION, lower);
    const { onCancel } = setup();
    open();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(lower).not.toHaveBeenCalled();
    await expectClosed();
    unregister();
  });

  it('cancels on Escape pressed inside the menu', async () => {
    const { onCancel } = setup();
    open();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('cancels when the window loses focus', async () => {
    const { onCancel } = setup();
    open();
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('cancels when the gesture loses pointer capture, but not after a commit', async () => {
    const { onCancel, onCommit } = setup();
    const capture = document.createElement('div');
    open(LAND, { captureElement: capture });
    act(() => {
      capture.dispatchEvent(new Event('lostpointercapture'));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();

    open(LAND, { captureElement: capture });
    act(() => controller.move(layout.options[0]));
    act(() => controller.commit());
    act(() => {
      capture.dispatchEvent(new Event('lostpointercapture'));
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('cancels when the card leaves the battlefield', async () => {
    let present = true;
    const { onCancel, rerender, onCommit } = setup({ isCardPresent: () => present });
    open();
    present = false;
    rerender(<Harness onCommit={onCommit} onCancel={onCancel} isCardPresent={() => present} />);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('cancels a menu still open when another opens, and hides the closing one', async () => {
    const { onCancel } = setup();
    open();
    open({ id: 'other', colors: ['R', 'G'] });
    expect(onCancel).toHaveBeenCalledWith(LAND);
    // The closing ring may still be animating out, but it is hidden from assistive tech.
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(screen.getAllByRole('menuitem').map((orb) => orb.getAttribute('aria-label')))
      .toEqual(['Add R', 'Add G']);
    await waitFor(() => expect(screen.getAllByTestId('radial-menu')).toHaveLength(1));
  });

  it('gives focus back to the original element after a menu replaced another', async () => {
    setup();
    const outside = screen.getByRole('button', { name: 'outside' });
    outside.focus();
    open();
    open({ id: 'other', colors: ['R', 'G'] });
    expect(screen.getByRole('menu')).toHaveFocus();
    act(() => controller.cancel());
    await expectClosed();
    expect(outside).toHaveFocus();
  });

  it('leaves focus alone when opened with takeFocus false, and Escape still cancels', async () => {
    const { onCancel } = setup();
    const outside = screen.getByRole('button', { name: 'outside' });
    outside.focus();
    open(LAND, { takeFocus: false });
    expect(outside).toHaveFocus();
    fireEvent.keyDown(outside, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
    expect(outside).toHaveFocus();
  });

  it('cancels on Tab and lets focus move on', async () => {
    const { onCancel } = setup();
    open();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('stays open when the press moves focus back to the card', () => {
    const { onCancel } = setup();
    open();
    act(() => screen.getByRole('button', { name: 'outside' }).focus());
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('gives focus back when a menu opens in the same tick another one commits', async () => {
    setup();
    const outside = screen.getByRole('button', { name: 'outside' });
    outside.focus();
    open();
    act(() => controller.move(layout.options[0]));
    act(() => {
      controller.commit();
      controller.open({ id: 'other', colors: ['R', 'G'] }, ANCHOR);
    });
    act(() => controller.cancel());
    await expectClosed();
    expect(outside).toHaveFocus();
  });

  it('steps with the arrow keys and commits with Enter', () => {
    const { onCommit } = setup();
    open();
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    expect(screen.getAllByRole('menuitem')[0]).toHaveAttribute('data-highlighted', 'true');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    expect(screen.getAllByRole('menuitem')[0]).toHaveAttribute('data-highlighted', 'true');
    fireEvent.keyDown(menu, { key: 'ArrowLeft' });
    expect(screen.getAllByRole('menuitem')[2]).toHaveAttribute('data-highlighted', 'true');
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledWith(LAND, expect.objectContaining({ id: 'B' }));
  });

  it('cancels on Enter with nothing highlighted', () => {
    const { onCommit, onCancel } = setup();
    open();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('commits an orb that is clicked', () => {
    const { onCommit } = setup();
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add U' }));
    expect(onCommit).toHaveBeenCalledWith(LAND, expect.objectContaining({ id: 'U' }));
  });

  it('ignores move, commit and cancel while closed', () => {
    const { onCommit, onCancel } = setup();
    act(() => {
      controller.move({ x: 0, y: 0 });
      controller.highlight(1);
      controller.step(1);
      controller.commit();
      controller.cancel();
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('gives focus back to where it was when the menu closes', async () => {
    setup();
    const outside = screen.getByRole('button', { name: 'outside' });
    outside.focus();
    open();
    expect(screen.getByRole('menu')).toHaveFocus();
    act(() => controller.cancel());
    await expectClosed();
    expect(outside).toHaveFocus();
  });
});

describe('RadialMenu pop-out', () => {
  const abilities = (count: number) => Array.from({ length: count }, (_, i) => `Ability ${i + 1}`);
  const chipTexts = () => screen.getAllByRole('menuitem').filter((item) => item.hasAttribute('data-chip')).map((item) => item.textContent);

  it('dims the board and keeps a highlight ring on the card', () => {
    setup();
    open();
    const dim = screen.getByTestId('radial-menu-dim');
    expect(dim).toHaveClass('ring-accent');
    expect(dim.style.left).toBe(`${ANCHOR.left - 2}px`);
    expect(dim.style.top).toBe(`${ANCHOR.top - 2}px`);
    expect(dim.style.boxShadow).toContain('rgba');
  });

  it('puts round options on an arc above the card, and below it when there is no room', () => {
    const { rerender } = setup();
    open();
    expect(screen.getByRole('menu')).toHaveAttribute('data-arc', 'above');
    const above = screen.getAllByRole('menuitem').map((item) => Number.parseFloat(item.style.top));
    expect(Math.max(...above)).toBeLessThan(ANCHOR.top);

    act(() => controller.cancel());
    rerender(<Harness getBounds={() => ({ left: 0, top: 280, width: 1000, height: 480 })} />);
    open();
    expect(screen.getByRole('menu')).toHaveAttribute('data-arc', 'below');
    const below = screen.getAllByRole('menuitem').map((item) => Number.parseFloat(item.style.top));
    expect(Math.min(...below)).toBeGreaterThan(ANCHOR.top + ANCHOR.height);
  });

  it('shows chips as text in a column to the right of the card, and to the left when there is no room', () => {
    const { rerender } = setup();
    open({ id: 'creature', colors: [], abilities: abilities(3) });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'right');
    expect(chipTexts()).toEqual(abilities(3));
    for (const chip of screen.getAllByRole('menuitem')) {
      expect(Number.parseFloat(chip.style.left)).toBeGreaterThan(ANCHOR.left + ANCHOR.width);
    }

    act(() => controller.cancel());
    rerender(<Harness getBounds={() => ({ left: 0, top: 0, width: 800, height: 800 })} />);
    open({ id: 'creature', colors: [], abilities: abilities(3) });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'left');
    for (const chip of screen.getAllByRole('menuitem')) {
      expect(chip.style.right).toContain('calc(100%');
    }
  });

  it('keeps the pop-out inside the play area handed to it rather than the window', () => {
    // The play area ends at x=600, so a chip column right of the card (450..550) cannot fit there.
    setup({ getBounds: () => ({ left: 0, top: 0, width: 600, height: 800 }) });
    open({ id: 'creature', colors: ['W'], abilities: abilities(2) });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'left');
    for (const chip of screen.getAllByRole('menuitem').filter((item) => item.hasAttribute('data-chip'))) {
      expect(Number.parseFloat(chip.style.top)).toBeGreaterThanOrEqual(0);
    }
  });

  it('falls back to the window when the play area is unavailable', () => {
    setup({ getBounds: () => null });
    open({ id: 'creature', colors: [], abilities: abilities(2) });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'right');
  });

  it('keeps a chip to one line at rest and shows all of it when highlighted, never abbreviating', () => {
    const long = 'Whenever a creature enters under your control, you may pay {2}. If you do, draw a card and lose 1 life.';
    setup();
    open({ id: 'creature', colors: [], abilities: [long, 'Short'] });
    const text = () => screen.getAllByTestId('radial-menu-chip-text')[0];
    expect(text()).toHaveTextContent(long);
    expect(text().style.webkitLineClamp).toBe('1');
    expect(screen.getAllByRole('menuitem')[0].style.maxWidth).toBe(`${RADIAL_CHIP_WIDTH}px`);
    act(() => controller.highlight(0));
    expect(text()).toHaveTextContent(long);
    expect(text().style.webkitLineClamp).toBe('');
  });

  it('highlights an option on hover and commits it on click', () => {
    const { onCommit } = setup();
    open();
    const item = screen.getByRole('menuitem', { name: 'Add B' });
    fireEvent.pointerEnter(item);
    expect(item).toHaveAttribute('data-highlighted', 'true');
    fireEvent.click(item);
    expect(onCommit).toHaveBeenCalledWith(LAND, expect.objectContaining({ id: 'B' }));
  });

  it('shows up to six chips at once, with no "More" chip', () => {
    setup();
    open({ id: 'creature', colors: [], abilities: abilities(6) });
    expect(chipTexts()).toEqual(abilities(6));
  });

  it('shows five chips and a "More" chip past six, and pages through them without sending anything', () => {
    const { onCommit, onCancel } = setup();
    open({ id: 'creature', colors: [], abilities: abilities(12) });
    expect(chipTexts()).toEqual([...abilities(5), 'More']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'More' }));
    expect(chipTexts()).toEqual([...abilities(10).slice(5), 'More']);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'More' }));
    expect(chipTexts()).toEqual(['Ability 11', 'Ability 12', 'More']);

    // The last page's "More" returns to the first.
    fireEvent.click(screen.getByRole('menuitem', { name: 'More' }));
    expect(chipTexts()).toEqual([...abilities(5), 'More']);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('keeps round options when the chips page, and still commits a chip from a later page', () => {
    const { onCommit } = setup();
    open({ id: 'creature', colors: ['W', 'U'], abilities: abilities(8) });
    fireEvent.click(screen.getByRole('menuitem', { name: 'More' }));
    expect(screen.getAllByRole('menuitem').filter((item) => !item.hasAttribute('data-chip'))).toHaveLength(2);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ability 7' }));
    expect(onCommit).toHaveBeenCalledWith(expect.objectContaining({ id: 'creature' }), expect.objectContaining({ id: 'ability-6' }));
  });

  it('pages with the keyboard: Enter on "More" turns the page and the highlight stays on it', () => {
    setup();
    open({ id: 'creature', colors: [], abilities: abilities(9) });
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowLeft' });
    expect(screen.getByRole('menuitem', { name: 'More' })).toHaveAttribute('data-highlighted', 'true');
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(chipTexts()).toEqual([...abilities(9).slice(5), 'More']);
    expect(screen.getByRole('menuitem', { name: 'More' })).toHaveAttribute('data-highlighted', 'true');
  });

  it('cancels from the keyboard without sending anything, whichever option was highlighted', async () => {
    const { onCommit, onCancel } = setup();
    open();
    act(() => controller.highlight(1));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    await expectClosed();
  });

  it('lays the pop-out out again against the play area when the window resizes', () => {
    let bounds = { left: 0, top: 0, width: 1000, height: 800 };
    setup({ getBounds: () => bounds });
    open({ id: 'creature', colors: [], abilities: abilities(2) });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'right');
    bounds = { left: 0, top: 0, width: 600, height: 800 };
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByRole('menu')).toHaveAttribute('data-chips', 'left');
  });
});

describe('RadialMenu follow-up steps', () => {
  it('keeps the caption extras through a re-layout and through Back', () => {
    const FIRST: RadialStep = {
      caption: 'Pick',
      captionExtra: <span data-testid="extra">slots</span>,
      options: [{ id: 'W', label: 'Add W', icon: <span>W</span> }],
    };
    const NEXT: RadialStep = { caption: 'Next', options: [{ id: 'X', label: 'Add X', icon: <span>X</span> }] };
    let bounds = { left: 0, top: 0, width: 1000, height: 800 };
    setup({ getBounds: () => bounds, onCommit: () => NEXT, provider: () => FIRST });
    open();
    expect(screen.getByTestId('extra')).toBeInTheDocument();
    bounds = { left: 0, top: 0, width: 900, height: 800 };
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByTestId('extra')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add W' }));
    expect(screen.queryByTestId('extra')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('radial-menu-back'));
    expect(screen.getByTestId('extra')).toBeInTheDocument();
  });

  const SECOND: RadialStep = {
    caption: 'Fire-Lit Thicket · mana 2 of 2',
    options: [
      { id: 'second-R', label: 'Second R', icon: <span>R</span> },
      { id: 'second-G', label: 'Second G', icon: <span>G</span> },
    ],
  };
  const names = () => screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'));
  const back = () => screen.queryByTestId('radial-menu-back');
  const click = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));

  /** W asks a second mana; every other pick (and the second mana) is the last answer and is "sent". */
  function stepped(props: Partial<UseRadialMenuOptions<TestCard>> = {}) {
    const send = vi.fn();
    const onCommit = vi.fn((_card: TestCard, option: RadialOption): RadialCommitResult => {
      if (option.id === 'W') {
        return SECOND;
      }
      send(option.id);
      return undefined;
    });
    return { ...setup({ onCommit, ...props }), send, onCommit };
  }

  it('swaps the options for the next step on the same card and sends nothing yet', () => {
    const { send, onCommit } = stepped();
    open();
    const dim = screen.getByTestId('radial-menu-dim');
    click('Add W');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    expect(names()).toEqual(['Second R', 'Second G']);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    // The same pop-out, on the same card: the dim and ring did not remount.
    expect(screen.getByTestId('radial-menu-dim')).toBe(dim);
    expect(controller.session?.openId).toBe(1);
  });

  it('shows what is being asked above the options from the second step on, and sends the last answer once', () => {
    const { send } = stepped();
    open();
    expect(screen.queryByTestId('radial-menu-step-caption')).not.toBeInTheDocument();
    click('Add W');
    expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Fire-Lit Thicket · mana 2 of 2');
    click('Second G');
    expect(send).toHaveBeenCalledExactlyOnceWith('second-G');
  });

  it('closes after the last step', async () => {
    stepped();
    open();
    click('Add W');
    click('Second R');
    await expectClosed();
  });

  it('shows a Back button from step two on, and not on the first step', () => {
    stepped();
    open();
    expect(back()).not.toBeInTheDocument();
    click('Add W');
    expect(back()).toBeInTheDocument();
    expect(back()).toHaveAccessibleName('Back');
  });

  it('goes back one step with the Back button, sending nothing, and the first step has no Back again', () => {
    const { send } = stepped();
    open();
    click('Add W');
    fireEvent.click(back()!);
    expect(names()).toEqual(['Add W', 'Add U', 'Add B']);
    expect(back()).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    // The pop-out is still open: pick something else and it goes through.
    click('Add U');
    expect(send).toHaveBeenCalledExactlyOnceWith('U');
  });

  it('goes back one step with Backspace, and ignores Backspace on the first step', () => {
    const { send } = stepped();
    open();
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    click('Add W');
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(names()).toEqual(['Add W', 'Add U', 'Add B']);
    expect(send).not.toHaveBeenCalled();
  });

  it('leaves Backspace alone in a text field', () => {
    stepped();
    open();
    click('Add W');
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(names()).toEqual(['Second R', 'Second G']);
    input.remove();
  });

  it('goes back one step at a time through three steps', () => {
    const third: RadialStep = { caption: 'Third', options: [{ id: 'third', label: 'Third', icon: null }] };
    const onCommit = vi.fn((_card: TestCard, option: RadialOption): RadialCommitResult => {
      if (option.id === 'W') {
        return { ...SECOND, options: [{ id: 'second-R', label: 'Second R', icon: null }] };
      }
      return option.id === 'second-R' ? third : undefined;
    });
    setup({ onCommit });
    open();
    click('Add W');
    click('Second R');
    expect(names()).toEqual(['Third']);
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(names()).toEqual(['Second R']);
    expect(screen.getByTestId('radial-menu-step-caption')).toHaveTextContent('Fire-Lit Thicket · mana 2 of 2');
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(names()).toEqual(['Add W', 'Add U', 'Add B']);
  });

  it('cancels everything on Escape mid-way and sends nothing', async () => {
    const { send, onCancel } = stepped();
    open();
    click('Add W');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await expectClosed();
    expect(onCancel).toHaveBeenCalledExactlyOnceWith(LAND);
    expect(send).not.toHaveBeenCalled();
  });

  it('cancels from the global Escape layer mid-way too', async () => {
    const { send, onCancel } = stepped();
    open();
    click('Add W');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await expectClosed();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });

  it('cancels mid-way when the card leaves the battlefield', async () => {
    let present = true;
    const { send, onCancel } = stepped({ isCardPresent: () => present });
    open();
    click('Add W');
    present = false;
    act(() => controller.highlight(0));
    await expectClosed();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });

  it('can open straight on a step, with nothing to go back to', () => {
    const { send } = stepped();
    act(() => {
      controller.open(LAND, ANCHOR, { initial: SECOND });
    });
    expect(names()).toEqual(['Second R', 'Second G']);
    expect(screen.getByTestId('radial-menu-step-caption')).toBeInTheDocument();
    expect(back()).not.toBeInTheDocument();
    click('Second R');
    expect(send).toHaveBeenCalledExactlyOnceWith('second-R');
  });

  it('commits steps from the keyboard: Enter on the highlighted option, and Back on Backspace', () => {
    const { send } = stepped();
    open();
    act(() => controller.highlight(0));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Enter' });
    expect(names()).toEqual(['Second R', 'Second G']);
    expect(controller.session?.highlighted).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Enter' });
    expect(send).toHaveBeenCalledExactlyOnceWith('second-R');
  });

  it('keeps a long step to six chips with More, and Back still restores the step before', () => {
    const many: RadialStep = {
      caption: 'Sacrifice for mana',
      options: Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, label: `Creature ${i + 1}`, icon: null, chip: true })),
    };
    const send = vi.fn();
    const onCommit = vi.fn((_card: TestCard, option: RadialOption): RadialCommitResult => {
      if (option.id === 'W') {
        return many;
      }
      send(option.id);
      return undefined;
    });
    setup({ onCommit });
    open();
    click('Add W');
    expect(names()).toEqual(['Creature 1', 'Creature 2', 'Creature 3', 'Creature 4', 'Creature 5', 'More']);
    click('More');
    expect(names()).toEqual(['Creature 6', 'Creature 7', 'Creature 8', 'More']);
    expect(send).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(names()).toEqual(['Add W', 'Add U', 'Add B']);
  });

  describe('Back button placement', () => {
    const styleOf = (el: HTMLElement) => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) });

    it('sits beside the card, level with its centre, on the side the chips do not use', () => {
      stepped();
      open({ id: 'creature', colors: ['W'], abilities: ['Ability'] });
      click('Add W');
      // Second-step options are round, so the chips are gone and Back takes the left.
      const button = back()!;
      expect(button).toHaveAttribute('data-side', 'left');
      const { left, top } = styleOf(button);
      expect(top + RADIAL_BACK_RADIUS).toBe(rectCenter(ANCHOR).y);
      expect(left + 2 * RADIAL_BACK_RADIUS).toBeLessThan(ANCHOR.left);
    });

    it('keeps to the opposite side from the chip column of a chip step', () => {
      const chipStep: RadialStep = { options: [{ id: 'a', label: 'Do a thing', icon: null, chip: true }] };
      setup({ onCommit: (_card, option) => (option.id === 'W' ? chipStep : undefined) });
      open();
      click('Add W');
      expect(screen.getByTestId('radial-menu')).toHaveAttribute('data-chips', 'right');
      expect(back()).toHaveAttribute('data-side', 'left');
    });

    it('stays inside a short play area, where a window or the hand tray would hide a button below it', () => {
      const bounds = { left: 0, top: 200, width: 1000, height: 140 };
      stepped({ getBounds: () => bounds });
      open();
      click('Add W');
      const { top } = styleOf(back()!);
      expect(top + 2 * RADIAL_BACK_RADIUS).toBeLessThanOrEqual(bounds.top + bounds.height);
      expect(top).toBeGreaterThanOrEqual(bounds.top);
    });

    it('flips to the right when the left has no room', () => {
      stepped({ getBounds: () => ({ left: 440, top: 0, width: 1000, height: 800 }) });
      open();
      click('Add W');
      expect(back()).toHaveAttribute('data-side', 'right');
    });
  });
});
