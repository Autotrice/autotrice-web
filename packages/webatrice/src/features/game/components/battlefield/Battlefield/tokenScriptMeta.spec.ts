import { cardMetaFor, scriptTokenMeta } from './tokenScriptMeta';

const byName = new Map([['Plant Token', { typeLine: 'Token Creature — Plant', pt: '0/1', text: 'No defender' }]]);

describe('scriptTokenMeta', () => {
  const plant = {
    name: 'Plant Token', tokenScript: 'g_0_2_plant_defender', types: 'Creature Plant Defender',
    pt: '0/2', color: 'g', annotation: 'Defender',
  };

  it('describes a script token from the wire, never from another token with its name', () => {
    expect(cardMetaFor(plant, byName)).toEqual({
      typeLine: 'Creature Plant Defender', pt: '0/2', text: 'Defender', colors: ['G'],
    });
  });

  it('falls back to the name lookup without a script, or when face down', () => {
    expect(cardMetaFor({ ...plant, tokenScript: undefined }, byName)).toBe(byName.get('Plant Token'));
    expect(cardMetaFor({ ...plant, faceDown: true }, byName)).toBe(byName.get('Plant Token'));
    expect(scriptTokenMeta({ name: 'x' })).toBeUndefined();
  });

  it('reads several colours and none', () => {
    expect(scriptTokenMeta({ ...plant, color: 'wu' })?.colors).toEqual(['W', 'U']);
    expect(scriptTokenMeta({ ...plant, color: '' })?.colors).toEqual([]);
  });
});
