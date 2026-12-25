import { act, fireEvent, renderHook } from '@testing-library/react';
import type React from 'react';

import {
  cardPanelWidth,
  clampPanelPosition,
  clampPanelSize,
  clampResizedSize,
  openingPanelSize,
  readCardWidthPx,
  readStoredPosition,
  readStoredSize,
  useFloatingPanelGeometry,
  useStoredPanelSize,
  type FloatingPanelGeometryOptions,
  type PanelSize,
} from './useFloatingPanelGeometry';

const KEY = 'webatrice.testPanel';
const MIN = { w: 400, h: 300 };

afterEach(() => {
  window.localStorage.clear();
});

describe('clampPanelSize', () => {
  it('keeps a size between the minimum and the viewport, the viewport winning', () => {
    expect(clampPanelSize({ w: 600, h: 500 }, MIN)).toEqual({ w: 600, h: 500 });
    expect(clampPanelSize({ w: 100, h: 100 }, MIN)).toEqual({ w: 400, h: 300 });
    expect(clampPanelSize({ w: 5000, h: 5000 }, MIN)).toEqual({ w: window.innerWidth, h: window.innerHeight });
    expect(clampPanelSize({ w: 100, h: 100 }, { w: 5000, h: 5000 })).toEqual({ w: window.innerWidth, h: window.innerHeight });
  });

  it('keeps a stored or resized size inside the window less 1rem a side (the modal layer\'s padding)', () => {
    const max = { w: window.innerWidth - 32, h: window.innerHeight - 32 };
    expect(clampResizedSize({ w: 5000, h: 5000 }, MIN)).toEqual(max);
    expect(clampResizedSize({ w: 100, h: 100 }, { w: 5000, h: 5000 })).toEqual(max);
  });
});

// #629: panels open at a size that suits the window, from a portrait tablet to a 2560px desktop.
describe('openingPanelSize', () => {
  const BASE = { w: 900, h: 520 };

  it('opens at the design size on a 1280–1440px desktop', () => {
    withViewport(1280, 800, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 900, h: 520 }));
    withViewport(1440, 900, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 900, h: 520 }));
  });

  it('grows on a wider window, up to 1.4×', () => {
    withViewport(2016, 1134, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 1260, h: 728 }));
    withViewport(2560, 1440, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 1260, h: 728 }));
  });

  it('stays inside 90% of a portrait tablet', () => {
    withViewport(768, 1024, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 691, h: 520 }));
  });

  it('never opens below its minimum unless the viewport is smaller still', () => {
    withViewport(420, 320, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 400, h: 300 }));
    withViewport(300, 200, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 300, h: 200 }));
  });

  it('grows with the root font size', () => {
    document.documentElement.style.fontSize = '20px';
    try {
      withViewport(1440, 900, () => expect(openingPanelSize(BASE, MIN)).toEqual({ w: 1125, h: 650 }));
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });
});

function withViewport(w: number, h: number, run: () => void) {
  const { innerWidth, innerHeight } = window;
  window.innerWidth = w;
  window.innerHeight = h;
  try {
    run();
  } finally {
    window.innerWidth = innerWidth;
    window.innerHeight = innerHeight;
  }
}

// #629: card panels (rules prompts, zone views, reveals) open wide enough for their cards in one row.
describe('cardPanelWidth', () => {
  const ROW = { cardWidthPx: 72, gapPx: 8, chromePx: 50, minW: 520 };

  it('fits a row of cards, from its minimum up to 1100px', () => {
    withViewport(1920, 1080, () => {
      expect(cardPanelWidth({ ...ROW, columns: 0 })).toBe(520);
      expect(cardPanelWidth({ ...ROW, columns: 3 })).toBe(520);
      expect(cardPanelWidth({ ...ROW, columns: 9 })).toBe(9 * 72 + 8 * 8 + 50);
      expect(cardPanelWidth({ ...ROW, columns: 60 })).toBe(1100);
    });
  });

  it('stops at 92% of a narrower window, a portrait or landscape tablet included', () => {
    withViewport(1024, 768, () => expect(cardPanelWidth({ ...ROW, columns: 60 })).toBe(942));
    withViewport(768, 1024, () => expect(cardPanelWidth({ ...ROW, columns: 60 })).toBe(706));
    withViewport(768, 1024, () => expect(cardPanelWidth({ ...ROW, columns: 0, minW: 900 })).toBe(706));
  });

  it('scales its minimum and cap with the root font size', () => {
    document.documentElement.style.fontSize = '20px';
    try {
      withViewport(1920, 1080, () => {
        expect(cardPanelWidth({ ...ROW, columns: 0 })).toBe(650);
        expect(cardPanelWidth({ ...ROW, columns: 60 })).toBe(1375);
      });
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });
});

describe('readCardWidthPx', () => {
  it('reads the inherited --card-width in px or rem, falling back to 72px', () => {
    const el = document.createElement('div');
    document.body.append(el);
    try {
      expect(readCardWidthPx(el)).toBe(72);
      el.style.setProperty('--card-width', '90px');
      expect(readCardWidthPx(el)).toBe(90);
      el.style.setProperty('--card-width', '9rem');
      expect(readCardWidthPx(el)).toBe(144);
    } finally {
      el.remove();
    }
  });
});

describe('clampPanelPosition', () => {
  it('keeps 60px of the header on screen', () => {
    const size = { w: 500, h: 400 };
    expect(clampPanelPosition({ x: 100, y: 100 }, size)).toEqual({ x: 100, y: 100 });
    expect(clampPanelPosition({ x: 5000, y: 5000 }, size)).toEqual({ x: window.innerWidth - 60, y: window.innerHeight - 60 });
    expect(clampPanelPosition({ x: -5000, y: -50 }, size)).toEqual({ x: 60 - 500, y: 0 });
  });
});

describe('stored geometry', () => {
  it('ignores a corrupt stored size: NaN, zero or negative; and clamps a huge one', () => {
    for (const raw of ['{"w":null,"h":400}', '{"w":"NaN","h":400}', '{"w":-500,"h":400}', '{"w":0,"h":0}']) {
      window.localStorage.setItem(`${KEY}.v2Size`, raw);
      expect(readStoredSize(KEY)).toBeNull();
    }
    window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 1e9, h: 1e9 }));
    expect(clampResizedSize(readStoredSize(KEY)!, MIN)).toEqual({ w: window.innerWidth - 32, h: window.innerHeight - 32 });
  });

  it('ignores and drops a stale unversioned size from before #629', () => {
    window.localStorage.setItem(`${KEY}Size`, JSON.stringify({ w: 1100, h: 1080 }));
    expect(readStoredSize(KEY)).toBeNull();
    expect(window.localStorage.getItem(`${KEY}Size`)).toBeNull();
  });

  it('reads a finite point and size, and nothing malformed', () => {
    window.localStorage.setItem(`${KEY}Position`, JSON.stringify({ x: 1, y: 2, extra: true }));
    window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 3, h: 'tall' }));
    expect(readStoredPosition(KEY)).toEqual({ x: 1, y: 2 });
    expect(readStoredSize(KEY)).toBeNull();
    window.localStorage.setItem(`${KEY}.v2Size`, '{not json');
    expect(readStoredSize(KEY)).toBeNull();
    expect(readStoredPosition('webatrice.nothing')).toBeNull();
  });
});

describe('useFloatingPanelGeometry', () => {
  function setup(options: Partial<FloatingPanelGeometryOptions> = {}, rect = new DOMRect(0, 0, 0, 0)) {
    const panel = document.createElement('div');
    panel.getBoundingClientRect = () => rect;
    return renderHook((props: Partial<FloatingPanelGeometryOptions>) => {
      const geometry = useFloatingPanelGeometry({ storageKey: KEY, minSize: MIN, initialSize: { w: 900, h: 480 }, ...props });
      geometry.panelRef.current = panel;
      return { ...geometry, panel };
    }, { initialProps: options });
  }

  it('opens at its initial size, centred', () => {
    const { result } = setup({}, new DOMRect(0, 0, 200, 100));
    expect(result.current.panel.style.width).toBe('900px');
    expect(result.current.panel.style.height).toBe('480px');
    expect(result.current.panelStyle).toMatchObject({
      position: 'absolute',
      left: (window.innerWidth - 200) / 2,
      top: (window.innerHeight - 100) / 2,
    });
    expect(result.current.panelStyle).toMatchObject({ minWidth: 'min(400px, 100vw)', minHeight: 'min(300px, 100vh)' });
    expect(result.current.panelStyle).toMatchObject({ maxWidth: '100vw', maxHeight: '100dvh' });
  });

  it('lets the viewport win over its minimum, in its CSS too', () => {
    const { innerWidth, innerHeight } = window;
    window.innerWidth = 300;
    window.innerHeight = 200;
    try {
      window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 100, h: 100 }));
      const { result } = setup();
      expect(result.current.panel.style.width).toBe('268px');
      expect(result.current.panel.style.height).toBe('168px');
      expect(result.current.panelStyle).toMatchObject({ minWidth: 'min(400px, 100vw)', minHeight: 'min(300px, 100vh)' });
    } finally {
      window.innerWidth = innerWidth;
      window.innerHeight = innerHeight;
    }
  });

  const press = (target: Element, button = 0) =>
    ({ button, target, clientX: 110, clientY: 105 }) as unknown as React.PointerEvent<HTMLElement>;

  it('lets the caller size it when no size is stored', () => {
    const initialSize = vi.fn((el: HTMLDivElement) => {
      el.style.height = '123px';
    });
    const { result } = setup({ initialSize });
    expect(initialSize).toHaveBeenCalledWith(result.current.panel);
    expect(result.current.panel.style.height).toBe('123px');
  });

  it('opens at its stored size and position, clamped', () => {
    window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 5000, h: 100 }));
    window.localStorage.setItem(`${KEY}Position`, JSON.stringify({ x: 5000, y: 20 }));
    const { result } = setup();
    expect(result.current.panel.style.width).toBe(`${window.innerWidth - 32}px`);
    expect(result.current.panel.style.height).toBe('300px');
    expect(result.current.panelStyle).toMatchObject({ left: window.innerWidth - 60, top: 20 });
  });

  it('moves by its header and stores where it was left', () => {
    vi.useFakeTimers();
    try {
      const { result } = setup({}, new DOMRect(100, 100, 400, 300));
      const header = document.createElement('div');
      act(() => {
        result.current.onHeaderPointerDown(press(header));
      });
      expect(result.current.dragging).toBe(true);
      act(() => {
        fireEvent.pointerMove(window, { clientX: 310, clientY: 205 });
        fireEvent.pointerUp(window);
      });
      expect(result.current.dragging).toBe(false);
      expect(result.current.panelStyle).toMatchObject({ left: 300, top: 200 });
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(readStoredPosition(KEY)).toEqual({ x: 300, y: 200 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts no move from a header button or another mouse button, and stores nothing on open', () => {
    vi.useFakeTimers();
    try {
      const { result } = setup({}, new DOMRect(100, 100, 400, 300));
      const button = document.createElement('button');
      act(() => {
        result.current.onHeaderPointerDown(press(button));
        result.current.onHeaderPointerDown(press(document.body, 2));
      });
      expect(result.current.dragging).toBe(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredPosition(KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('stored size', () => {
    let observe: (size: PanelSize) => void;
    let observeEntry: (entry: ResizeObserverEntry) => void;
    let disconnect: ReturnType<typeof vi.fn>;
    beforeEach(() => {
      disconnect = vi.fn();
      vi.stubGlobal('ResizeObserver', class {
        constructor(callback: ResizeObserverCallback) {
          observeEntry = (entry) => callback([entry], this as unknown as ResizeObserver);
          observe = ({ w, h }) => callback(
            [{ contentRect: new DOMRect(0, 0, w, h) } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
        }
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      });
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('does not store the size it opens at', () => {
      setup();
      act(() => {
        observe({ w: 900, h: 480 });
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredSize(KEY)).toBeNull();
    });

    // The native resize handle sets the panel's inline size.
    const resize = (panel: HTMLDivElement, size: PanelSize) => {
      panel.style.width = `${size.w}px`;
      panel.style.height = `${size.h}px`;
      observe(size);
    };

    it('stores a resize half a second after the last one', () => {
      const { result } = setup();
      const { panel } = result.current;
      act(() => {
        observe({ w: 900, h: 480 });
        resize(panel, { w: 700, h: 400 });
        vi.advanceTimersByTime(400);
        resize(panel, { w: 650, h: 380 });
        vi.advanceTimersByTime(499);
      });
      expect(readStoredSize(KEY)).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(readStoredSize(KEY)).toEqual({ w: 650, h: 380 });
    });

    it('stores the border-box size, so it reopens at exactly the size it was left at', () => {
      const { result } = setup();
      const { panel } = result.current;
      act(() => {
        panel.style.width = '702px';
        panel.style.height = '402px';
        observeEntry({
          contentRect: new DOMRect(0, 0, 700, 400),
          borderBoxSize: [{ inlineSize: 702, blockSize: 402 }],
        } as unknown as ResizeObserverEntry);
        vi.advanceTimersByTime(500);
      });
      expect(readStoredSize(KEY)).toEqual({ w: 702, h: 402 });
    });

    it('stores no change of content, font or window that leaves its inline size alone', () => {
      setup();
      act(() => {
        observe({ w: 900, h: 480 });
        observe({ w: 880, h: 470 });
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredSize(KEY)).toBeNull();
    });

    describe('fitting its content', () => {
      const fit = { initialSize: { fitWidth: () => 1000 } };

      it('opens at its fitted width with its height left to the content, up to 85vh, centred by its layer', () => {
        const { result } = setup(fit, new DOMRect(0, 0, 1000, 200));
        expect(result.current.panel.style.width).toBe('1000px');
        expect(result.current.panel.style.height).toBe('');
        expect(result.current.fitting).toBe(true);
        expect(result.current.panelStyle).toMatchObject({ maxWidth: '100vw', maxHeight: '85dvh' });
        expect(result.current.panelStyle.position).toBeUndefined();
      });

      it('keeps its fitted width between its minimum and the viewport', () => {
        withViewport(768, 1024, () => {
          expect(setup({ initialSize: { fitWidth: () => 5000 } }).result.current.panel.style.width).toBe('768px');
          expect(setup({ initialSize: { fitWidth: () => 10 } }).result.current.panel.style.width).toBe('400px');
        });
      });

      it('stores nothing as its content grows, and stops fitting once resized', () => {
        const { result } = setup(fit);
        act(() => {
          observe({ w: 1000, h: 200 });
          observe({ w: 1000, h: 600 });
          vi.advanceTimersByTime(1000);
        });
        expect(readStoredSize(KEY)).toBeNull();
        expect(result.current.fitting).toBe(true);
        act(() => {
          resize(result.current.panel, { w: 800, h: 700 });
          vi.advanceTimersByTime(500);
        });
        expect(readStoredSize(KEY)).toEqual({ w: 800, h: 700 });
        expect(result.current.fitting).toBe(false);
        expect(result.current.panelStyle).toMatchObject({ maxHeight: '100dvh' });
      });

      it('opens at a stored size, and a stored position, instead', () => {
        window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 700, h: 500 }));
        window.localStorage.setItem(`${KEY}Position`, JSON.stringify({ x: 100, y: 20 }));
        const { result } = setup(fit);
        expect(result.current.panel.style.width).toBe('700px');
        expect(result.current.panel.style.height).toBe('500px');
        expect(result.current.fitting).toBe(false);
        expect(result.current.panelStyle).toMatchObject({ position: 'absolute', left: 100, top: 20, maxHeight: '100dvh' });
      });
    });

    it('drops a pending write when it closes', () => {
      const { result, unmount } = setup();
      act(() => {
        observe({ w: 900, h: 480 });
        resize(result.current.panel, { w: 700, h: 400 });
      });
      unmount();
      expect(disconnect).toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredSize(KEY)).toBeNull();
    });
  });

  it('opens again when its open key changes', () => {
    const { result, rerender } = setup({ openKey: 1 });
    result.current.panel.style.width = '10px';
    rerender({ openKey: 1 });
    expect(result.current.panel.style.width).toBe('10px');
    rerender({ openKey: 2 });
    expect(result.current.panel.style.width).toBe('900px');
  });

  describe('opening again', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function drag(result: ReturnType<typeof setup>['result']) {
      act(() => {
        result.current.onHeaderPointerDown(press(document.createElement('div')));
      });
      act(() => {
        fireEvent.pointerMove(window, { clientX: 310, clientY: 205 });
        fireEvent.pointerUp(window);
      });
      expect(result.current.panelStyle).toMatchObject({ left: 300, top: 200 });
    }

    it('centres itself again and forgets the drag, storing nothing', () => {
      const { result, rerender } = setup({ openKey: 1 }, new DOMRect(100, 100, 400, 300));
      drag(result);
      rerender({ openKey: 2 });
      expect(result.current.panelStyle).toMatchObject({
        left: (window.innerWidth - 400) / 2,
        top: (window.innerHeight - 300) / 2,
      });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredPosition(KEY)).toBeNull();
    });

    it('goes back to its stored position, clamped', () => {
      const { result, rerender } = setup({ openKey: 1 }, new DOMRect(100, 100, 400, 300));
      drag(result);
      window.localStorage.setItem(`${KEY}Position`, JSON.stringify({ x: 5000, y: 20 }));
      rerender({ openKey: 2 });
      expect(result.current.panelStyle).toMatchObject({ left: window.innerWidth - 60, top: 20 });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(readStoredPosition(KEY)).toEqual({ x: 5000, y: 20 });
    });
  });
});

// #629: a user-resizable modal (the opening hand) stores and restores its size like the floating panels.
describe('useStoredPanelSize', () => {
  let observe: (size: PanelSize) => void;
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        observe = ({ w, h }) => callback(
          [{ contentRect: new DOMRect(0, 0, w, h) } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setup(active = true) {
    const panel = document.createElement('div');
    const ref = { current: panel };
    const hook = renderHook((on: boolean) => useStoredPanelSize(ref, { storageKey: KEY, minSize: MIN, active: on }), {
      initialProps: active,
    });
    return { panel, ...hook };
  }

  it('leaves its CSS size alone and stores nothing until the user resizes it', () => {
    const { panel } = setup();
    expect(panel.style.width).toBe('');
    act(() => {
      observe({ w: 700, h: 400 });
      vi.advanceTimersByTime(1000);
    });
    expect(readStoredSize(KEY)).toBeNull();
  });

  it('stores the size the user resizes it to, and lifts its CSS caps to the viewport', () => {
    const { panel } = setup();
    act(() => {
      panel.style.width = '900px';
      panel.style.height = '600px';
      observe({ w: 900, h: 600 });
      vi.advanceTimersByTime(500);
    });
    expect(readStoredSize(KEY)).toEqual({ w: 900, h: 600 });
    expect(panel.style.maxWidth).toBe('calc(100vw - 2rem)');
    expect(panel.style.maxHeight).toBe('calc(100dvh - 2rem)');
  });

  it('opens at its stored size, clamped to its minimum and the viewport', () => {
    window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 5000, h: 100 }));
    const { panel } = setup();
    expect(panel.style.width).toBe(`${window.innerWidth - 32}px`);
    expect(panel.style.height).toBe('300px');
    expect(panel.style.maxWidth).toBe('calc(100vw - 2rem)');
  });

  it('does nothing while inactive', () => {
    window.localStorage.setItem(`${KEY}.v2Size`, JSON.stringify({ w: 700, h: 500 }));
    const { panel, rerender } = setup(false);
    expect(panel.style.width).toBe('');
    rerender(true);
    expect(panel.style.width).toBe('700px');
  });
});
