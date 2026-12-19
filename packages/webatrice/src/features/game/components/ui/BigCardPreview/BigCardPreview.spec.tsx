import { act, render, screen } from '@testing-library/react';

import { CardPreviewProvider, createCardPreviewStore } from '../CardPreviewContext';
import { BigCardPreview } from './BigCardPreview';

const ID = '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function renderOpenOn(card: { name: string; scryfallId?: string }) {
  const store = createCardPreviewStore();
  render(
    <CardPreviewProvider store={store}>
      <BigCardPreview />
    </CardPreviewProvider>,
  );
  act(() => store.openBigPreview(card));
  return document.body.querySelector('img')?.getAttribute('src');
}

describe('BigCardPreview image', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('zooms the chosen printing by Scryfall id', () => {
    expect(renderOpenOn({ name: 'Rhino, Warrior Token', scryfallId: ID }))
      .toBe(`https://api.scryfall.com/cards/${ID}?format=image&version=large`);
  });

  it('zooms a name-only card by its name without the Token suffix', () => {
    expect(renderOpenOn({ name: 'Rhino, Warrior Token' }))
      .toBe('https://api.scryfall.com/cards/named?exact=Rhino%2C%20Warrior&format=image&version=large');
  });

  it('shows the card\'s live P/T over the printing\'s', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ name: 'Grizzly Bears', type_line: 'Creature — Bear', power: '2', toughness: '2' }),
    })));
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <BigCardPreview />
      </CardPreviewProvider>,
    );
    act(() => store.openBigPreview({ name: 'Grizzly Bears', scryfallId: ID, pt: '5/5' }));
    expect(await screen.findByText('5/5')).toBeInTheDocument();
    expect(screen.queryByText('2/2')).not.toBeInTheDocument();
  });
});

describe('BigCardPreview closing', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays open after the press that opened it, then closes on the next press anywhere', () => {
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <BigCardPreview />
      </CardPreviewProvider>,
    );
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
      store.openBigPreview({ name: 'Sol Ring' });
    });
    expect(store.getBigPreviewCard()).toMatchObject({ name: 'Sol Ring' });
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
    });
    expect(store.getBigPreviewCard()).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(store.getBigPreviewCard()).toBeNull();
  });
});
