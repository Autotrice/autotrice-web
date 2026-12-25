import { fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';

import { PanelResizeHandle } from './PanelResizeHandle';

// #629: the corner grip resizes by pointer, so a finger on a tablet can resize a panel too.
describe('PanelResizeHandle', () => {
  function setup(props: { centred?: boolean; onResizeStart?: () => void } = {}) {
    const panelRef = createRef<HTMLDivElement>();
    const utils = render(
      <div ref={panelRef}>
        <PanelResizeHandle panelRef={panelRef} minSize={{ w: 300, h: 200 }} {...props} />
      </div>,
    );
    panelRef.current!.getBoundingClientRect = () => new DOMRect(100, 100, 500, 400);
    const handle = utils.container.querySelector<HTMLElement>('[data-panel-resize-handle]')!;
    return { panel: panelRef.current!, handle };
  }

  it('is a 44px target on a coarse pointer', () => {
    const { handle } = setup();
    expect(handle).toHaveClass('coarse:h-11', 'coarse:w-11', 'touch-none');
  });

  it('follows a touch drag from the corner, and stops when it is lifted', () => {
    const onResizeStart = vi.fn();
    const { panel, handle } = setup({ onResizeStart });
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 600, clientY: 500 });
    expect(onResizeStart).toHaveBeenCalledOnce();
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 650, clientY: 520 });
    expect(panel.style.width).toBe('550px');
    expect(panel.style.height).toBe('420px');
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 700, clientY: 600 });
    expect(panel.style.width).toBe('550px');
  });

  it('keeps between its minimum and the window less its margins', () => {
    const { panel, handle } = setup();
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 0, clientY: 0 });
    expect(panel.style.width).toBe('300px');
    expect(panel.style.height).toBe('200px');
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 50_000, clientY: 50_000 });
    expect(panel.style.width).toBe(`${window.innerWidth - 32}px`);
    expect(panel.style.height).toBe(`${window.innerHeight - 32}px`);
  });

  it('grows a centred panel by twice the move, so its corner stays under the pointer', () => {
    const { panel, handle } = setup({ centred: true });
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 620, clientY: 510 });
    expect(panel.style.width).toBe('540px');
    expect(panel.style.height).toBe('420px');
  });

  it('ignores a right button', () => {
    const { panel, handle } = setup();
    fireEvent.pointerDown(handle, { button: 2, pointerId: 1, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 700, clientY: 600 });
    expect(panel.style.width).toBe('');
  });
});
