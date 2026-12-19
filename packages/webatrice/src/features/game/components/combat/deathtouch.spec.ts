import type { LookupResult } from '@app/services';

import { attackerHasDeathtouch } from './deathtouch';

const printed = (text: string, extra: Partial<LookupResult> = {}) => ({ text, ...extra }) as LookupResult;

describe('attackerHasDeathtouch', () => {
  it('reads deathtouch from a keyword line, with or without reminder text', () => {
    expect(attackerHasDeathtouch('Viper', undefined, printed('Deathtouch'))).toBe(true);
    expect(attackerHasDeathtouch('Viper', undefined, printed('Flying, deathtouch\nWhen this enters, draw a card.')))
      .toBe(true);
    const reminder = 'Deathtouch (Any amount of damage this deals to a creature is enough to destroy it.)';
    expect(attackerHasDeathtouch('Viper', undefined, printed(reminder))).toBe(true);
  });

  it('ignores deathtouch it only grants or gains later', () => {
    expect(attackerHasDeathtouch('Lord', undefined, printed('Other creatures you control have deathtouch.'))).toBe(false);
    expect(attackerHasDeathtouch('Rat', undefined, printed('{B}: This creature gains deathtouch until end of turn.')))
      .toBe(false);
  });

  it('reads the current face of a two-faced card', () => {
    const card = printed('Front text\n//\nDeathtouch', {
      faces: [{ name: 'Front', text: 'Front text' }, { name: 'Back', text: 'Deathtouch' }],
    } as Partial<LookupResult>);
    expect(attackerHasDeathtouch('Front', undefined, card)).toBe(false);
    expect(attackerHasDeathtouch('Back', undefined, card)).toBe(true);
  });

  it('counts a deathtouch counter, and nothing without text or counter', () => {
    expect(attackerHasDeathtouch('Bear', [{ counterType: 'Deathtouch', value: 1 }], undefined)).toBe(true);
    expect(attackerHasDeathtouch('Bear', [{ counterType: 'deathtouch', value: 0 }], undefined)).toBe(false);
    expect(attackerHasDeathtouch('Bear', undefined, undefined)).toBe(false);
  });

  it('reads deathtouch from server-granted keywords, trimmed and case-insensitively', () => {
    expect(attackerHasDeathtouch('Bear', undefined, undefined, ['Deathtouch'])).toBe(true);
    expect(attackerHasDeathtouch('Bear', undefined, undefined, ['flying', ' DEATHTOUCH '])).toBe(true);
    expect(attackerHasDeathtouch('Bear', undefined, undefined, ['Flying', 'Trample'])).toBe(false);
    expect(attackerHasDeathtouch('Bear', undefined, undefined, [])).toBe(false);
  });

  it('still counts printed deathtouch and a deathtouch counter beside other granted keywords', () => {
    expect(attackerHasDeathtouch('Viper', undefined, printed('Deathtouch'), ['Flying'])).toBe(true);
    expect(attackerHasDeathtouch('Viper', [{ counterType: 'Deathtouch', value: 1 }], undefined, ['Flying']))
      .toBe(true);
  });
});
