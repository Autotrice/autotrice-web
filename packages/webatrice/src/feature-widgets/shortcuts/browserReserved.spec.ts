import { BROWSER_RESERVED_SEQUENCES, isBrowserReserved } from './browserReserved';

describe('isBrowserReserved', () => {
  it('recognizes a reserved sequence written like the recorder captures it', () => {
    expect(isBrowserReserved('Ctrl+KeyW')).toBe(true);
  });

  it('normalizes modifier and key case', () => {
    expect(isBrowserReserved('ctrl+w')).toBe(true);
    expect(isBrowserReserved('Ctrl+W')).toBe(true);
  });

  it('recognizes a reserved single key', () => {
    expect(isBrowserReserved('F5')).toBe(true);
  });

  it('does not flag a sequence outside the reserved list', () => {
    expect(isBrowserReserved('Ctrl+Shift+KeyQ')).toBe(false);
  });

  it('does not flag an empty sequence', () => {
    expect(isBrowserReserved('')).toBe(false);
  });

  it('keeps the reserved list export intact', () => {
    expect(BROWSER_RESERVED_SEQUENCES).toContain('Ctrl+KeyW');
    expect(BROWSER_RESERVED_SEQUENCES).toContain('F5');
  });
});
