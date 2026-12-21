import {
  ESCAPE_ARROW,
  ESCAPE_COMBAT,
  ESCAPE_OVERLAY,
  ESCAPE_SELECTION,
  ESCAPE_TARGETING,
  registerEscape,
} from './escapeStack';

const unregisters: Array<() => void> = [];

function register(priority: number, handler: () => boolean) {
  const unregister = registerEscape(priority, handler);
  unregisters.push(unregister);
  return unregister;
}

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

function mountDialog() {
  // Real MUI DOM: the root carries the class, the role lives on the Paper inside it.
  const dialog = document.createElement('div');
  dialog.className = 'MuiDialog-root';
  const paper = document.createElement('div');
  paper.className = 'MuiDialog-paper';
  paper.setAttribute('role', 'dialog');
  dialog.appendChild(paper);
  document.body.appendChild(dialog);
  return dialog;
}

afterEach(() => {
  unregisters.splice(0).forEach((unregister) => unregister());
  document.querySelectorAll('.MuiDialog-root').forEach((dialog) => dialog.remove());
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

    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function), true);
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
});
