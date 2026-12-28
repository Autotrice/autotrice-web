import { act, fireEvent, render, screen } from '@testing-library/react';

import { rememberNameImage, resetNameImagesForTests } from '../../../../services';
import { postCardPreviewMessage, type CardPreviewMessage } from './cardPreviewChannel';
import CardPreviewPopupPage from './CardPreviewPopupPage';

const channel = vi.hoisted(() => ({ handler: null as ((msg: CardPreviewMessage) => void) | null }));

vi.mock('./cardPreviewChannel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./cardPreviewChannel')>()),
  postCardPreviewMessage: vi.fn(),
  subscribeToCardPreviewChannel: (handler: (msg: CardPreviewMessage) => void) => {
    channel.handler = handler;
    return () => {};
  },
}));

afterEach(() => resetNameImagesForTests());

const ID = '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function showCard(card: { name: string; scryfallId?: string; generated?: boolean }) {
  const { container } = render(<CardPreviewPopupPage />);
  act(() => channel.handler?.({ kind: 'card', card }));
  return container.querySelector('img[src*="scryfall"]')?.getAttribute('src');
}

describe('CardPreviewPopupPage image', () => {
  it('shows the chosen printing by Scryfall id', () => {
    expect(showCard({ name: 'Rhino, Warrior Token', scryfallId: ID }))
      .toBe(`https://cards.scryfall.io/png/front/${ID[0]}/${ID[1]}/${ID}.png`);
  });

  it('shows a name-only card by its exact name once the name has a printing id', () => {
    rememberNameImage('Rhino, Warrior Token', ID);
    expect(showCard({ name: 'Rhino, Warrior Token' }))
      .toBe(`https://cards.scryfall.io/png/front/${ID[0]}/${ID[1]}/${ID}.png`);
  });

  it('draws a generated token with no art and no by-name lookup', () => {
    expect(showCard({ name: 'Treasure Token', generated: true })).toBeUndefined();
  });

  it('shows the card\'s live P/T over the printing\'s', () => {
    render(<CardPreviewPopupPage />);
    act(() => {
      channel.handler?.({ kind: 'card', card: { name: 'Grizzly Bears', pt: '5/5' } });
      channel.handler?.({
        kind: 'mode', mode: 'both', fetchState: 'loaded',
        detail: { name: 'Grizzly Bears', type_line: 'Creature — Bear', power: '2', toughness: '2' },
      });
    });
    expect(screen.getByText('5/5')).toBeInTheDocument();
    expect(screen.queryByText('2/2')).not.toBeInTheDocument();
  });

  it('marks a token copy as a token in its text pane (#1765)', () => {
    const { container } = render(<CardPreviewPopupPage />);
    act(() => {
      channel.handler?.({ kind: 'card', card: { name: 'Grizzly Bears', scryfallId: ID, token: true } });
      channel.handler?.({ kind: 'mode', mode: 'text', detail: null, fetchState: 'idle' });
    });
    expect(container.querySelector('[data-token="true"]')).toHaveTextContent('CardPreviewPane.effectToken');
  });

  it('shows a Flip button for dual-faced cards and renders the flipped face art and text', () => {
    const { container } = render(<CardPreviewPopupPage />);
    const dfcDetail = {
      name: 'Delver of Secrets // Insectile Aberration',
      layout: 'transform',
      card_faces: [
        { name: 'Delver of Secrets', oracle_text: 'Front text', image_uris: { png: 'https://img/front.png' } },
        { name: 'Insectile Aberration', oracle_text: 'Flying', image_uris: { png: 'https://img/back.png' } },
      ],
    };
    act(() => {
      channel.handler?.({ kind: 'card', card: { name: 'Delver of Secrets', scryfallId: ID } });
      channel.handler?.({ kind: 'mode', mode: 'both', detail: dfcDetail, fetchState: 'loaded', flipped: false });
    });

    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img/front.png');
    fireEvent.click(screen.getByRole('button', { name: 'CardPreviewPane.flipTo' }));
    expect(postCardPreviewMessage).toHaveBeenCalledWith({ kind: 'flip' });

    act(() => {
      channel.handler?.({ kind: 'mode', mode: 'both', detail: dfcDetail, fetchState: 'loaded', flipped: true });
    });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img/back.png');
    expect(screen.getByText('Insectile Aberration')).toBeInTheDocument();
  });
});
