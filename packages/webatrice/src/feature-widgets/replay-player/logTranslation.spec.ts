import i18next from 'i18next';
import ICU from 'i18next-icu';
import type { TFunction } from 'i18next';
import { n, p, plain, translatedLog } from './logTranslation';

async function translator(): Promise<TFunction> {
  const instance = i18next.createInstance().use(ICU);
  await instance.init({
    lng: 'en',
    resources: {
      en: {
        translation: {
          draws: '{actor} draws {count} cards.',
          adjacent: '{first}{second}',
          missing: 'broken \uE0003\uE001 end',
          static: 'Nothing happened.',
        },
      },
    },
    interpolation: { escapeValue: false },
  });
  return instance.t;
}

describe('translatedLog', () => {
  it('keeps player, number and plain segments separate and in order', async () => {
    const t = await translator();
    const result = translatedLog(t, 'draws', { actor: p('Alice'), count: n(2) });
    expect(result.segments).toEqual([
      { text: 'Alice', kind: 'player' },
      { text: ' draws ', kind: 'plain' },
      { text: '2', kind: 'number' },
      { text: ' cards.', kind: 'plain' },
    ]);
    expect(result.text).toBe('Alice draws 2 cards.');
    expect(result.text).toBe(result.segments.map(segment => segment.text).join(''));
  });

  it('turns string values into plain segments and merges adjacent plain text', async () => {
    const t = await translator();
    const result = translatedLog(t, 'adjacent', { first: plain('a'), second: 'b' });
    expect(result.segments).toEqual([{ text: 'ab', kind: 'plain' }]);
    expect(result.text).toBe('ab');
  });

  it('drops empty segments', async () => {
    const t = await translator();
    expect(translatedLog(t, 'adjacent', { first: '', second: 'b' }).segments).toEqual([{ text: 'b', kind: 'plain' }]);
    expect(translatedLog(t, 'adjacent', { first: p(''), second: n('') })).toEqual({ text: '', segments: [] });
  });

  it('falls back to the literal placeholder when a token index has no value', async () => {
    const t = await translator();
    const result = translatedLog(t, 'missing', { a: 'x' });
    expect(result.text).toBe('broken \uE0003\uE001 end');
    expect(result.segments).toEqual([{ text: 'broken \uE0003\uE001 end', kind: 'plain' }]);
  });

  it('returns the whole message as one plain segment when there are no values', async () => {
    const t = await translator();
    expect(translatedLog(t, 'static')).toEqual({
      text: 'Nothing happened.',
      segments: [{ text: 'Nothing happened.', kind: 'plain' }],
    });
  });
});
