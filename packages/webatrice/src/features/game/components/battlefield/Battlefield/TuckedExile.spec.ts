import { TUCK_MAX_STEPS, tuckOffset } from './TuckedExile';

describe('tuckOffset', () => {
  it('shows a wider strip for each further card', () => {
    expect(tuckOffset(0)).toContain('* 0.09 * 1)');
    expect(tuckOffset(1)).toContain('* 0.09 * 2)');
  });

  it('stops growing past the last step so a tall stack stays inside the slot', () => {
    expect(tuckOffset(TUCK_MAX_STEPS + 5)).toBe(tuckOffset(TUCK_MAX_STEPS - 1));
  });
});
