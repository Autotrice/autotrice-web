import type { DockedChat } from '../../hooks/chatDockState';
import { focusAfterClose, splitDock } from './splitDock';

const chat = (name: string, expanded: boolean): DockedChat => ({ name, expanded });

describe('splitDock', () => {
  it('keeps order, drops the self chat and splits expanded chats into windows and collapsed ones into bars', () => {
    const chats = [
      chat('bob', true),
      chat('me', false),
      chat('alice', false),
      chat('carol', true),
      chat('me', true),
      chat('dave', false),
    ];

    expect(splitDock(chats, 'me')).toEqual({
      windows: [chat('bob', true), chat('carol', true)],
      bars: [chat('alice', false), chat('dave', false)],
    });
  });

  it('keeps every chat when there is no self name', () => {
    expect(splitDock([chat('bob', true), chat('alice', false)], null)).toEqual({
      windows: [chat('bob', true)],
      bars: [chat('alice', false)],
    });
  });
});

describe('focusAfterClose', () => {
  it('from a window prefers its previous neighbour, then the next window', () => {
    const windows = [chat('a', true), chat('b', true), chat('c', true)];

    expect(focusAfterClose(windows, [], 'b')).toEqual({ kind: 'input', name: 'a' });
    expect(focusAfterClose(windows, [], 'a')).toEqual({ kind: 'input', name: 'b' });
  });

  it('from the last window falls back to the first bar, then the opener', () => {
    expect(focusAfterClose([chat('a', true)], [chat('x', false), chat('y', false)], 'a')).toEqual({ kind: 'bar', name: 'x' });
    expect(focusAfterClose([chat('a', true)], [], 'a')).toBe('opener');
  });

  it('from a bar prefers the next bar, then the previous bar', () => {
    const bars = [chat('x', false), chat('y', false), chat('z', false)];

    expect(focusAfterClose([], bars, 'x')).toEqual({ kind: 'bar', name: 'y' });
    expect(focusAfterClose([], bars, 'z')).toEqual({ kind: 'bar', name: 'y' });
  });

  it('from the only bar falls back to the last window input, then the opener', () => {
    expect(focusAfterClose([chat('a', true), chat('b', true)], [chat('x', false)], 'x')).toEqual({ kind: 'input', name: 'b' });
    expect(focusAfterClose([], [chat('x', false)], 'x')).toBe('opener');
  });

  it('sends an unknown name to the opener', () => {
    expect(focusAfterClose([chat('a', true)], [chat('x', false)], 'nobody')).toBe('opener');
  });
});
