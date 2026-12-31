import {
  attrOpKey,
  beginOptimistic,
  clearAllOptimistic,
  clearOptimisticForGame,
  consumeOptimistic,
  isOptimisticPending,
  moveOpKey,
  rollbackOptimistic,
} from './optimistic';

afterEach(() => clearAllOptimistic());

describe('optimistic op keys', () => {
  it('keeps the same (player, card) apart in two games', () => {
    expect(moveOpKey(1, 1, 10)).not.toBe(moveOpKey(2, 1, 10));
    expect(attrOpKey(1, 1, 10, 'tapped')).not.toBe(attrOpKey(2, 1, 10, 'tapped'));

    beginOptimistic(moveOpKey(2, 1, 10), () => {});

    expect(isOptimisticPending(moveOpKey(1, 1, 10))).toBe(false);
    expect(consumeOptimistic(moveOpKey(1, 1, 10))).toBe(false);
    expect(isOptimisticPending(moveOpKey(2, 1, 10))).toBe(true);
  });

  it('does not let game 1 clear game 12 (the game prefix ends at a separator)', () => {
    beginOptimistic(moveOpKey(12, 1, 10), () => {});
    clearOptimisticForGame(1);
    expect(isOptimisticPending(moveOpKey(12, 1, 10))).toBe(true);
  });
});

describe('clearing optimistic ops', () => {
  it('clearOptimisticForGame drops only that game, without rolling back', () => {
    const rollback = vi.fn();
    beginOptimistic(moveOpKey(1, 1, 10), rollback);
    beginOptimistic(attrOpKey(1, 1, 10, 'tapped'), rollback);
    beginOptimistic(moveOpKey(2, 1, 10), rollback);

    clearOptimisticForGame(1);

    expect(isOptimisticPending(moveOpKey(1, 1, 10))).toBe(false);
    expect(isOptimisticPending(attrOpKey(1, 1, 10, 'tapped'))).toBe(false);
    expect(isOptimisticPending(moveOpKey(2, 1, 10))).toBe(true);
    rollbackOptimistic(moveOpKey(1, 1, 10));
    expect(rollback).not.toHaveBeenCalled();
  });

  it('clearAllOptimistic drops every game, without rolling back', () => {
    const rollback = vi.fn();
    beginOptimistic(moveOpKey(1, 1, 10), rollback);
    beginOptimistic(moveOpKey(2, 3, 4), rollback);

    clearAllOptimistic();

    expect(isOptimisticPending(moveOpKey(1, 1, 10))).toBe(false);
    expect(isOptimisticPending(moveOpKey(2, 3, 4))).toBe(false);
    expect(rollback).not.toHaveBeenCalled();
  });
});
