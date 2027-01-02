import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CardPreviewProvider, createCardPreviewStore } from '../CardPreviewContext';
import { SELECTION_BAR_CLEARANCE_PX } from '../BigCardPreview/previewLayout';
import { GameViewportProvider, type GameViewportContextValue } from '../GameViewportContext';
import { PlayerSeatProvider } from './PlayerSeatContext';
import MobileSelectionActionBar from './MobileSelectionActionBar';

const MOBILE_VIEWPORT: GameViewportContextValue = {
  viewport: 'mobile',
  isMobile: true,
  isTablet: false,
  isCompact: true,
  isCoarsePointer: true,
  dockDrawerOpen: false,
  setDockDrawerOpen: vi.fn(),
  toggleDockDrawer: vi.fn(),
};

const DESKTOP_VIEWPORT: GameViewportContextValue = {
  viewport: 'desktop',
  isMobile: false,
  isTablet: false,
  isCompact: false,
  isCoarsePointer: false,
  dockDrawerOpen: false,
  setDockDrawerOpen: vi.fn(),
  toggleDockDrawer: vi.fn(),
};

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
}

const JSDOM_SIZE = { width: window.innerWidth, height: window.innerHeight };

function renderBar({
  viewport = MOBILE_VIEWPORT,
  zone = 'hand' as 'hand' | 'battlefield',
  tapped = false,
  ownerPlayerId = 1,
} = {}) {
  const play = vi.fn();
  const toggleTapped = vi.fn();
  const setSelection = vi.fn();
  const openSeatCardMenu = vi.fn();
  const onParentPointerDown = vi.fn();
  const store = createCardPreviewStore();
  const resolvedViewport: GameViewportContextValue = {
    ...viewport,
    setDockDrawerOpen: vi.fn(),
    toggleDockDrawer: vi.fn(),
    ...(viewport.openDock ? { openDock: viewport.openDock } : {}),
  };

  const seat = {
    isSelf: true,
    menuOwnerId: 1,
    cardMetaByName: new Map(),
    tokenArtFor: () => undefined,
    handDisplayList: [{ id: '10', name: 'Sol Ring', scryfallId: 'abc' }],
    battlefieldDisplayList: [{ id: '20', name: 'Forest', scryfallId: 'def', tapped, pt: '2/2', annotation: 'Token', ownerPlayerId }],
    stackDisplayList: [],
    selection: { zone, ids: new Set([zone === 'hand' ? '10' : ownerPlayerId === 1 ? '20' : `${ownerPlayerId}:20`]) },
    setSelection,
    openSeatCardMenu,
    handOps: { forSelection: () => ({ play, move: vi.fn() }) },
    cardOps: { forSelection: () => ({ toggleTapped }) },
  } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];

  const rendered = render(
    <CardPreviewProvider store={store}>
      <GameViewportProvider value={resolvedViewport}>
        <PlayerSeatProvider value={seat}>
          <div onPointerDown={onParentPointerDown}>
            <MobileSelectionActionBar />
          </div>
        </PlayerSeatProvider>
      </GameViewportProvider>
    </CardPreviewProvider>,
  );

  return {
    play,
    toggleTapped,
    setSelection,
    openSeatCardMenu,
    onParentPointerDown,
    store,
    viewport: resolvedViewport,
    unmount: rendered.unmount,
  };
}

describe('MobileSelectionActionBar', () => {
  afterEach(() => setWindowSize(JSDOM_SIZE.width, JSDOM_SIZE.height));

  it('stays hidden on fine-pointer desktop viewports', () => {
    renderBar({ viewport: DESKTOP_VIEWPORT });
    expect(screen.queryByTestId('mobile-selection-bar')).not.toBeInTheDocument();
  });

  it('shows Play, Face down, Inspect, and Actions for selected hand cards on mobile', () => {
    const { play, setSelection, openSeatCardMenu } = renderBar({ zone: 'hand' });

    expect(screen.getByTestId('mobile-selection-bar')).toHaveTextContent('Sol Ring');
    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.play' }));
    expect(play).toHaveBeenCalledWith(false);
    expect(setSelection).toHaveBeenCalledWith(null);

    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.more' }));
    expect(openSeatCardMenu).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hand', cardId: '10' }));
  });

  it('shows Tap / Untap for selected battlefield cards on mobile', () => {
    const { toggleTapped } = renderBar({ zone: 'battlefield', tapped: false });

    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.tap' }));
    expect(toggleTapped).toHaveBeenCalledOnce();
  });

  it('offers no Tap button for an opponent\'s attached card, but still its menu', () => {
    const { openSeatCardMenu } = renderBar({ zone: 'battlefield', ownerPlayerId: 2 });

    expect(screen.queryByRole('button', { name: 'MobileSelectionActionBar.tap' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.more' }));
    expect(openSeatCardMenu).toHaveBeenCalledWith(expect.objectContaining({ kind: 'battlefield', cardId: '2:20' }));
  });

  it('opens the dock drawer with the card preview on Inspect without deselecting the card (#381)', () => {
    setWindowSize(375, 812);
    const { setSelection, onParentPointerDown, store, viewport } = renderBar({ zone: 'battlefield' });
    const inspectBtn = screen.getByRole('button', { name: 'MobileSelectionActionBar.inspect' });

    fireEvent.pointerDown(inspectBtn, { button: 0, pointerType: 'touch' });
    fireEvent.click(inspectBtn);

    expect(onParentPointerDown).not.toHaveBeenCalled();
    expect(setSelection).not.toHaveBeenCalled();
    expect(viewport.setDockDrawerOpen).toHaveBeenCalledWith(true);
    expect(store.getPreviewCard()).toMatchObject({ name: 'Forest', scryfallId: 'def', pt: '2/2', annotation: 'Token' });
    expect(store.getCardInfoRequest()?.card).toMatchObject({ name: 'Forest', scryfallId: 'def' });
  });

  it('calls openDock when available (including coarse-pointer desktop with collapsed dock)', () => {
    setWindowSize(375, 812);
    const openDock = vi.fn();
    renderBar({
      zone: 'hand',
      viewport: { ...DESKTOP_VIEWPORT, isCoarsePointer: true, openDock },
    });

    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.inspect' }));
    expect(openDock).toHaveBeenCalledOnce();
  });

  it('keeps clear of the docked sidebar on a coarse-pointer desktop viewport (#732)', () => {
    renderBar({
      viewport: { ...DESKTOP_VIEWPORT, isCoarsePointer: true, dockInsetPx: 296 },
    });

    expect(screen.getByTestId('mobile-selection-bar').style.right).toBe('304px');
  });

  it('keeps inset-x-2 on compact viewports, where the dock is a drawer (#732)', () => {
    renderBar({ viewport: { ...MOBILE_VIEWPORT, dockInsetPx: 0 } });

    expect(screen.getByTestId('mobile-selection-bar').style.right).toBe('');
  });

  it('renders without an inline right when the provider omits dockInsetPx (#732)', () => {
    renderBar({ viewport: MOBILE_VIEWPORT });

    expect(screen.getByTestId('mobile-selection-bar').style.right).toBe('');
  });

  it('reserves the bottom space the bar takes so card pop-outs stay clear of Play on iPad (#3097)', () => {
    setWindowSize(820, 1180);
    const { store } = renderBar({ zone: 'hand' });

    expect(screen.getByRole('button', { name: 'MobileSelectionActionBar.play' })).toBeInTheDocument();
    expect(store.getBottomOverlayInset()).toBe(SELECTION_BAR_CLEARANCE_PX);
  });

  it('releases the reserved bottom space when the selection bar closes (#3097)', () => {
    const { store, unmount } = renderBar({ zone: 'hand' });
    expect(store.getBottomOverlayInset()).toBe(SELECTION_BAR_CLEARANCE_PX);

    unmount();
    expect(store.getBottomOverlayInset()).toBe(0);
  });

  it('reserves no bottom space while no card is selected (#3097)', () => {
    const { store } = renderBar({ viewport: DESKTOP_VIEWPORT });

    expect(screen.queryByTestId('mobile-selection-bar')).not.toBeInTheDocument();
    expect(store.getBottomOverlayInset()).toBe(0);
  });

  it('keeps the inset when selection moves from another seat to mine (#3097)', () => {
    setWindowSize(820, 1180);
    const store = createCardPreviewStore();
    const viewport: GameViewportContextValue = {
      ...MOBILE_VIEWPORT,
      setDockDrawerOpen: vi.fn(),
      toggleDockDrawer: vi.fn(),
    };
    const seat = (ownerPlayerId: number, selected: boolean) => ({
      isSelf: ownerPlayerId === 1,
      menuOwnerId: ownerPlayerId,
      cardMetaByName: new Map(),
      tokenArtFor: () => undefined,
      handDisplayList: [{ id: '10', name: 'Sol Ring', scryfallId: 'abc' }],
      battlefieldDisplayList: [],
      stackDisplayList: [],
      selection: selected ? { zone: 'hand' as const, ids: new Set(['10']) } : null,
      setSelection: vi.fn(),
      openSeatCardMenu: vi.fn(),
      handOps: { forSelection: () => ({ play: vi.fn(), move: vi.fn() }) },
      cardOps: { forSelection: () => ({ toggleTapped: vi.fn() }) },
    }) as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];
    const tree = (selectedSeat: number) => (
      <CardPreviewProvider store={store}>
        <GameViewportProvider value={viewport}>
          <PlayerSeatProvider value={seat(1, selectedSeat === 1)}>
            <MobileSelectionActionBar />
          </PlayerSeatProvider>
          <PlayerSeatProvider value={seat(2, selectedSeat === 2)}>
            <MobileSelectionActionBar />
          </PlayerSeatProvider>
        </GameViewportProvider>
      </CardPreviewProvider>
    );
    const { rerender } = render(tree(2));
    expect(store.getBottomOverlayInset()).toBe(SELECTION_BAR_CLEARANCE_PX);

    rerender(tree(1));
    expect(store.getBottomOverlayInset()).toBe(SELECTION_BAR_CLEARANCE_PX);
  });

  it.each([
    ['unfolded foldable', 890, 626],
    ['foldable upright', 626, 790],
    ['iPad portrait', 820, 1180],
  ])('floats the card and its text over the board on Inspect where they fit (%s), leaving the panel shut', (_, w, h) => {
    setWindowSize(w, h);
    const openDock = vi.fn();
    const { store, viewport } = renderBar({ zone: 'battlefield', viewport: { ...MOBILE_VIEWPORT, openDock } });

    fireEvent.click(screen.getByRole('button', { name: 'MobileSelectionActionBar.inspect' }));

    expect(store.getBigPreviewCard()).toMatchObject({ name: 'Forest', scryfallId: 'def', pt: '2/2' });
    expect(openDock).not.toHaveBeenCalled();
    expect(viewport.setDockDrawerOpen).not.toHaveBeenCalled();
  });
});
