import { clampUtf8 } from './clampUtf8';

describe('clampUtf8', () => {
  it('leaves text that fits alone', () => {
    expect(clampUtf8('ééé', 6)).toBe('ééé');
  });

  it('cuts at the byte limit without splitting a code point', () => {
    expect(clampUtf8('ééé', 5)).toBe('éé');
    expect(clampUtf8('ab😀c', 5)).toBe('ab');
    expect(clampUtf8('ab😀c', 6)).toBe('ab😀');
  });
});
