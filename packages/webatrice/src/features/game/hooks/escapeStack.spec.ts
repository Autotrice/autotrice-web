import {
  ESCAPE_ARROW,
  ESCAPE_DRAG,
  ESCAPE_COMBAT,
  ESCAPE_OVERLAY,
  ESCAPE_SELECTION,
  ESCAPE_TARGETING,
  registerEscape,
  type EscapeOptions,
} from './escapeStack';

const unregisters: Array<() => void> = [];

function register(priority: number, handler: () => boolean, options?: EscapeOptions) {
  const unregister = registerEscape(priority, handler, options);
  unregisters.push(unregister);
  return unregister;
}

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

/** Mirrors MUI's markup: the root is role="presentation", the paper inside it is role="dialog". */
function mountDialog() {
  const root = document.createElement('div');
  root.className = 'MuiDialog-root MuiModal-root';
  root.setAttribute('role', 'presentation');
  const paper = document.createElement('div');
  paper.className = 'MuiDialog-paper';
  paper.setAttribute('role', 'dialog');
  root.appendChild(paper);
  document.body.appendChild(root);
  return root;
}

/**
 * A focused element inside an inner layer (menu, popover, useDialogFocus dialog) whose own keydown
 * handler closes it on Escape and marks the event handled, as those components do.
 */
function mountInnerLayer(onEscape: () => void) {
  const layer = document.createElement('div');
  const item = document.createElement('button');
  layer.appendChild(item);
  layer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
    }
  });
  document.body.appendChild(layer);
  return { layer, item };
}

function pressEscapeOn(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  unregisters.splice(0).forEach((unregister) => unregister());
  document.body.innerHTML = '';
});

describe('escapeStack', () => {
  it('runs only the highest-priority handler', () => {
    const selection = vi.fn(() => true);
    const targeting = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    register(ESCAPE_TARGETING, targeting);

    pressEscape();

    expect(targeting).toHaveBeenCalledTimes(1);
    expect(selection).not.toHaveBeenCalled();
  });

  it('runs the last registered handler when priorities tie', () => {
    const first = vi.fn(() => true);
    const second = vi.fn(() => true);
    register(ESCAPE_ARROW, first);
    register(ESCAPE_ARROW, second);

    pressEscape();

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('falls through to the next handler when the highest returns false', () => {
    const arrow = vi.fn(() => false);
    const selection = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    register(ESCAPE_ARROW, arrow);

    const event = pressEscape();

    expect(arrow).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(arrow.mock.invocationCallOrder[0]).toBeLessThan(selection.mock.invocationCallOrder[0]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('restores the previous handler when a registration is removed', () => {
    const selection = vi.fn(() => true);
    const combat = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    const unregisterCombat = register(ESCAPE_COMBAT, combat);

    unregisterCombat();
    pressEscape();

    expect(combat).not.toHaveBeenCalled();
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it('removes the shared listener once the stack is empty', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const handler = vi.fn(() => true);
    const unregister = register(ESCAPE_SELECTION, handler);
    unregister();

    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function));
    remove.mockRestore();

    pressEscape();
    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores Escape while a MUI dialog is mounted', () => {
    const handler = vi.fn(() => true);
    register(ESCAPE_TARGETING, handler);
    const dialog = mountDialog();

    const event = pressEscape();

    expect(handler).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    dialog.remove();
  });

  it('sets preventDefault only when a handler consumes the key', () => {
    register(ESCAPE_SELECTION, () => false);
    expect(pressEscape().defaultPrevented).toBe(false);

    register(ESCAPE_OVERLAY, () => true);
    expect(pressEscape().defaultPrevented).toBe(true);
  });

  it('listens on window in the bubble phase', () => {
    const add = vi.spyOn(window, 'addEventListener');
    register(ESCAPE_SELECTION, () => true);

    expect(add).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(add).not.toHaveBeenCalledWith('keydown', expect.any(Function), true);
    add.mockRestore();
  });

  it('skips an Escape that an earlier handler already prevented', () => {
    const selection = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    const prevent = (event: Event) => event.preventDefault();
    document.addEventListener('keydown', prevent);

    const event = pressEscapeOn(document.body);

    expect(event.defaultPrevented).toBe(true);
    expect(selection).not.toHaveBeenCalled();
    document.removeEventListener('keydown', prevent);
  });

  it('lets an open menu close first while a selection is active', () => {
    const selection = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    const closeMenu = vi.fn();
    const { item } = mountInnerLayer(closeMenu);

    const event = pressEscapeOn(item);

    expect(closeMenu).toHaveBeenCalledTimes(1);
    expect(selection).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);

    // The menu is gone; the next Escape clears the selection.
    pressEscapeOn(document.body);
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it('lets a dialog close first while a selection is active', () => {
    const selection = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    const closeDialog = vi.fn();
    const { layer, item } = mountInnerLayer(closeDialog);
    layer.setAttribute('role', 'dialog');

    pressEscapeOn(item);

    expect(closeDialog).toHaveBeenCalledTimes(1);
    expect(selection).not.toHaveBeenCalled();
  });

  it('does not stop propagation, so later window listeners still see a handled Escape', () => {
    register(ESCAPE_SELECTION, () => true);
    const later = vi.fn();
    window.addEventListener('keydown', later);

    pressEscapeOn(document.body);

    expect(later).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', later);
  });

  it('lets an active drag see Escape and keeps the layers below it', () => {
    const selection = vi.fn(() => true);
    const targeting = vi.fn(() => true);
    register(ESCAPE_SELECTION, selection);
    register(ESCAPE_TARGETING, targeting);
    const drag = vi.fn(() => false);
    const endDrag = register(ESCAPE_DRAG, drag, { blocking: true });
    // dnd-kit's sensor listens on window once the pointer goes down, after the stack.
    const sensor = vi.fn();
    window.addEventListener('keydown', sensor);

    const event = pressEscapeOn(document.body);

    expect(drag).toHaveBeenCalledTimes(1);
    expect(sensor).toHaveBeenCalledTimes(1);
    expect(sensor.mock.calls[0][0].defaultPrevented).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(targeting).not.toHaveBeenCalled();
    expect(selection).not.toHaveBeenCalled();
    window.removeEventListener('keydown', sensor);

    // Drag over: Escape reaches the layers again.
    endDrag();
    pressEscape();
    expect(targeting).toHaveBeenCalledTimes(1);
  });
});
