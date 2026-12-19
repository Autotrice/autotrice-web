import { diffDeckVersions } from './deckVersionDiff';

function cod(zones: Record<string, [string, number][]>): string {
  const body = Object.entries(zones)
    .map(([zone, cards]) => `<zone name="${zone}">${cards
      .map(([name, number]) => `<card number="${number}" name="${name}"/>`)
      .join('')}</zone>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><cockatrice_deck version="1"><deckname>D</deckname>${body}</cockatrice_deck>`;
}

describe('diffDeckVersions', () => {
  it('returns no rows for identical decks', () => {
    const xml = cod({ main: [['Sol Ring', 1], ['Island', 2]], side: [['Negate', 1]] });
    expect(diffDeckVersions(xml, xml)).toEqual([]);
  });

  it('reports an added card as a positive delta and a removed card as a negative one', () => {
    const before = cod({ main: [['Sol Ring', 1], ['Island', 2]] });
    const after = cod({ main: [['Sol Ring', 1], ['Island', 2], ['Negate', 1]] });
    expect(diffDeckVersions(before, after)).toEqual([
      { name: 'Negate', before: 0, after: 1, delta: 1 },
    ]);
    expect(diffDeckVersions(after, before)).toEqual([
      { name: 'Negate', before: 1, after: 0, delta: -1 },
    ]);
  });

  it('counts quantity changes, not just presence', () => {
    const before = cod({ main: [['Sol Ring', 1]] });
    const after = cod({ main: [['Sol Ring', 3]] });
    expect(diffDeckVersions(before, after)).toEqual([
      { name: 'Sol Ring', before: 1, after: 3, delta: 2 },
    ]);
  });

  it('sums the same name across categories', () => {
    const before = cod({ main: [['Sol Ring', 2]], side: [['Sol Ring', 1]] });
    const after = cod({ main: [['Sol Ring', 1]], side: [['Sol Ring', 1]] });
    expect(diffDeckVersions(before, after)).toEqual([
      { name: 'Sol Ring', before: 3, after: 2, delta: -1 },
    ]);
  });

  it('sorts by absolute delta descending, then by name', () => {
    const before = cod({ main: [['Alpha', 3], ['Beta', 1], ['Gamma', 1]] });
    const after = cod({ main: [['Zeta', 3], ['Beta', 2], ['Gamma', 2]] });
    expect(diffDeckVersions(before, after).map((row) => row.name)).toEqual(['Alpha', 'Zeta', 'Beta', 'Gamma']);
  });
});
