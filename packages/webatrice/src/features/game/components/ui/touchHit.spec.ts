import { TOUCH_HIT_32, TOUCH_HIT_36, TOUCH_HIT_40 } from './touchHit';

describe('touch hit areas', () => {
  it.each([
    [TOUCH_HIT_32, 'coarse:after:h-8', 'coarse:after:w-8'],
    [TOUCH_HIT_36, 'coarse:after:h-9', 'coarse:after:w-9'],
    [TOUCH_HIT_40, 'coarse:after:h-10', 'coarse:after:w-10'],
  ])('centres an invisible square on the control, only on touch screens', (classes, height, width) => {
    const list = classes.split(' ');
    expect(list).toEqual(expect.arrayContaining([
      'coarse:after:absolute', 'coarse:after:left-1/2', 'coarse:after:top-1/2',
      'coarse:after:-translate-x-1/2', 'coarse:after:-translate-y-1/2', 'coarse:after:content-[\'\']', height, width,
    ]));
    expect(list.every((c) => c.startsWith('coarse:'))).toBe(true);
  });
});
