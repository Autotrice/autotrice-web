import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ESCAPE_SELECTION, registerEscape } from '../../../hooks/escapeStack';
import RadialMenu from './RadialMenu';
import { DEFAULT_RADIAL_SIZING, layoutRadialMenu } from './radialGeometry';
import type { RadialMenuController, RadialOption } from './radialMenu.types';
import { useRadialMenu, type UseRadialMenuOptions } from './useRadialMenu';

interface TestCard {
  id: string;
  colors: string[];
}

const ANCHOR = { left: 450, top: 300, width: 100, height: 100 };

function optionsFor(card: TestCard): RadialOption[] | null {
  if (card.colors.length === 0) {
    return null;
  }
  return card.colors.map((color) => ({
    id: color,
    label: `Add ${color}`,
    icon: <span>{color}</span>,
    ...(color === 'X' ? { disabled: true, disabledReason: 'Not now' } : {}),
  }));
}

let controller: RadialMenuController<TestCard>;

function Harness(props: Partial<UseRadialMenuOptions<TestCard>>) {
  controller = useRadialMenu<TestCard>({ provider: optionsFor, onCommit: () => {}, ...props });
  return (
    <MotionConfig reducedMotion="always">
      <button type="button">outside</button>
      <RadialMenu controller={controller} label="Tap for mana" />
    </MotionConfig>
  );
}

const LAND: TestCard = { id: 'land', colors: ['W', 'U', 'B'] };
const layout = layoutRadialMenu(ANCHOR, 3, { width: window.innerWidth, height: window.innerHeight }, DEFAULT_RADIAL_SIZING);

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

  it('opens with one labelled orb per option and a link to each, focused for the keyboard', () => {
    setup();
    expect(open()).toBe(true);
    const menu = screen.getByRole('menu', { name: 'Tap for mana' });
    expect(screen.getAllByRole('menuitem').map((orb) => orb.getAttribute('aria-label')))
      .toEqual(['Add W', 'Add U', 'Add B']);
    expect(screen.getAllByTestId('radial-menu-link')).toHaveLength(3);
    expect(menu).toHaveFocus();
    expect(menu.style.position).toBe('fixed');
  });

  it('does not open when the provider has nothing', () => {
    setup();
    expect(open({ id: 'plain', colors: [] })).toBe(false);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('highlights the orb nearest the pointer and brightens its link', () => {
    setup();
    open();
    act(() => controller.move(layout.orbs[1]));
    const orbs = screen.getAllByRole('menuitem');
    expect(orbs[1]).toHaveAttribute('data-highlighted', 'true');
    expect(orbs[0]).not.toHaveAttribute('data-highlighted');
    const links = screen.getAllByTestId('radial-menu-link');
    expect(links[1]).toHaveAttribute('data-active', 'true');
    expect(links[1]).toHaveAttribute('stroke-opacity', '1');
    expect(screen.getByRole('menu')).toHaveAttribute('aria-activedescendant', orbs[1].id);
  });

  it('picks nothing until the pointer leaves the press point, even with an orb right there', () => {
    const { onCommit, onCancel } = setup();
    open(LAND, { pointer: layout.orbs[2] });
    act(() => controller.move(layout.orbs[2]));
    expect(screen.getAllByRole('menuitem')[2]).not.toHaveAttribute('data-highlighted');
    act(() => controller.commit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);

    open(LAND, { pointer: layout.orbs[2] });
    act(() => controller.move(layout.center));
    act(() => controller.move(layout.orbs[2]));
    expect(screen.getAllByRole('menuitem')[2]).toHaveAttribute('data-highlighted', 'true');
  });

  it('commits the highlighted option on release and closes', async () => {
    const { onCommit, onCancel } = setup();
    open();
    act(() => controller.move(layout.orbs[0]));
    act(() => controller.commit());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(LAND, expect.objectContaining({ id: 'W' }));
    expect(onCancel).not.toHaveBeenCalled();
    await expectClosed();
  });

  it('treats a release in the dead zone as a cancel', async () => {
    const { onCommit, onCancel } = setup();
    open();
    act(() => controller.move(layout.center));
    act(() => controller.commit());
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledWith(LAND);
    await expectClosed();
  });

  it('treats a release on a disabled orb as a cancel, after showing why it is disabled', async () => {
    const { onCommit, onCancel } = setup();
    open({ id: 'odd', colors: ['G', 'X'] });
    const twoOrbs = layoutRadialMenu(ANCHOR, 2, { width: window.innerWidth, height: window.innerHeight });
    act(() => controller.move(twoOrbs.orbs[1]));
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
    act(() => controller.move(layout.orbs[0]));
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
    act(() => controller.move(layout.orbs[0]));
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
