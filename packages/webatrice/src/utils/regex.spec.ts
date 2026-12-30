import { describe, expect, it } from 'vitest';
import { escapeRegExp } from './regex';

describe('escapeRegExp', () => {
  it('escapes regex metacharacters so strings match literally', () => {
    const raw = 'a.b*c+d?e^f$g{1}h(2)i|j[k]l\\m';
    const re = new RegExp(`^${escapeRegExp(raw)}$`);
    expect(re.test(raw)).toBe(true);
    expect(re.test(raw.replace('.', 'X'))).toBe(false);
  });

  it('leaves plain card names untouched', () => {
    expect(escapeRegExp('Grizzly Bears')).toBe('Grizzly Bears');
    expect(escapeRegExp('')).toBe('');
  });
});
