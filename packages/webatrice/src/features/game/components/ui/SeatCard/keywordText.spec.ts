import { dropNativeKeywords, printedKeywords } from './keywordText';

describe('printedKeywords', () => {
  it('reads the leading phrase of each line, stopping at a separator', () => {
    expect(printedKeywords('Flying, vigilance\nWard {2}\nFlying (This creature can\'t be blocked.)'))
      .toEqual(['Flying', 'Ward', 'Flying']);
  });

  it('reads nothing from missing or empty text', () => {
    expect(printedKeywords(undefined)).toEqual([]);
    expect(printedKeywords('')).toEqual([]);
  });
});

describe('dropNativeKeywords', () => {
  it('drops a granted keyword the card prints, keeping the rest in order', () => {
    expect(dropNativeKeywords(['Flying', 'Trample'], 'Flying')).toEqual(['Trample']);
    expect(dropNativeKeywords(['Flying', 'Trample'], 'Flying, vigilance')).toEqual(['Trample']);
    expect(dropNativeKeywords(
      ['Flying', 'Trample'],
      'Flying (This creature can\'t be blocked except by creatures with flying or reach.)',
    )).toEqual(['Trample']);
  });

  it('keeps a granted keyword the text only mentions', () => {
    expect(dropNativeKeywords(['Flying'], 'Destroy target creature with flying.')).toEqual(['Flying']);
    expect(dropNativeKeywords(['Flying'], 'Flying creatures you control get +1/+1')).toEqual(['Flying']);
  });

  it('matches a keyword printed with a cost', () => {
    expect(dropNativeKeywords(['Ward'], 'Ward {2}')).toBeUndefined();
  });

  it('keeps everything when there is no card text', () => {
    expect(dropNativeKeywords(['Flying', 'Trample'], undefined)).toEqual(['Flying', 'Trample']);
    expect(dropNativeKeywords(['Flying', 'Trample'], '')).toEqual(['Flying', 'Trample']);
  });

  it('matches case-insensitively and keeps the server\'s spelling of the survivors', () => {
    expect(dropNativeKeywords(['flying', 'TRAMPLE'], 'Flying')).toEqual(['TRAMPLE']);
  });

  it('returns undefined when every granted keyword is printed', () => {
    expect(dropNativeKeywords(['Flying', 'Ward'], 'Flying, vigilance\nWard {2}')).toBeUndefined();
  });

  it('returns undefined without a granted list', () => {
    expect(dropNativeKeywords(undefined, 'Flying')).toBeUndefined();
  });
});
