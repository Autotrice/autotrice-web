import { renderHook, act } from '@testing-library/react';
import {
  deriveBoardMode,
  isTargetingStackLocked,
  modeClaimsCardPress,
  setPromptMode,
  setTargetingMode,
  subscribeBoardMode,
  useIsTargetingStackLocked,
} from './boardInteractionMode';

const armed = { playerId: 2, owner: 1 };
const blockPick = { attackerPlayerId: 2, attackerCardId: 3, owner: 1 };

describe('boardInteractionMode', () => {
  it('is idle with nothing active', () => {
    expect(deriveBoardMode({})).toEqual({ kind: 'idle' });
  });

  it('targeting beats every other mode', () => {
    expect(deriveBoardMode({ targeting: 'arrow', prompt: true, armed, blockPick }).kind).toBe('targeting');
  });

  it('a prompt beats combat picks, and attackers beat blockers', () => {
    expect(deriveBoardMode({ prompt: true, armed }).kind).toBe('prompt');
    expect(deriveBoardMode({ armed, blockPick }).kind).toBe('declaring-attackers');
    expect(deriveBoardMode({ blockPick }).kind).toBe('declaring-blockers');
  });

  it('claims presses only on the owner\'s cards for combat picks, and always for an arrow pick', () => {
    expect(modeClaimsCardPress(deriveBoardMode({ armed }), 1)).toBe(true);
    expect(modeClaimsCardPress(deriveBoardMode({ armed }), 2)).toBe(false);
    expect(modeClaimsCardPress(deriveBoardMode({ blockPick }), 1)).toBe(true);
    expect(modeClaimsCardPress(deriveBoardMode({ targeting: 'arrow' }), 9)).toBe(true);
    expect(modeClaimsCardPress(deriveBoardMode({ targeting: 'attach' }), 1)).toBe(false);
    expect(modeClaimsCardPress(deriveBoardMode({}), 1)).toBe(false);
  });

  it('notifies subscribers on targeting and prompt changes only when state changes', () => {
    const listener = vi.fn();
    const unsub = subscribeBoardMode(listener);
    try {
      setTargetingMode(42, 'arrow');
      expect(listener).toHaveBeenCalledTimes(1);
      setTargetingMode(42, 'arrow');
      expect(listener).toHaveBeenCalledTimes(1);
      setPromptMode(42, true);
      expect(listener).toHaveBeenCalledTimes(2);
      setPromptMode(42, true);
      expect(listener).toHaveBeenCalledTimes(2);
      setPromptMode(42, false);
      expect(listener).toHaveBeenCalledTimes(3);
      setTargetingMode(42, null);
      expect(listener).toHaveBeenCalledTimes(4);
    } finally {
      unsub();
      setTargetingMode(42, null);
      setPromptMode(42, false);
    }
    setTargetingMode(42, 'arrow');
    expect(listener).toHaveBeenCalledTimes(4);
    setTargetingMode(42, null);
  });

  it('locks the stack only while arrow targeting is active for that game', () => {
    expect(isTargetingStackLocked(undefined)).toBe(false);
    expect(isTargetingStackLocked(77)).toBe(false);
    const { result } = renderHook(() => useIsTargetingStackLocked(77));
    expect(result.current).toBe(false);

    act(() => setTargetingMode(77, 'attach'));
    expect(isTargetingStackLocked(77)).toBe(false);
    expect(result.current).toBe(false);

    act(() => setTargetingMode(77, 'arrow'));
    expect(isTargetingStackLocked(77)).toBe(true);
    expect(isTargetingStackLocked(78)).toBe(false);
    expect(result.current).toBe(true);

    act(() => setTargetingMode(77, null));
    expect(isTargetingStackLocked(77)).toBe(false);
    expect(result.current).toBe(false);
  });
});
