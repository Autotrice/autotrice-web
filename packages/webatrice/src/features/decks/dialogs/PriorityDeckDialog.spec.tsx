import { fireEvent, render, screen } from '@testing-library/react';
import { WebClientContext } from '@cockatrice/datatrice/react';
import type { SubmitPriorityDeckResult, WebClient } from '@cockatrice/sockatrice';

import { createMockWebClient } from '../../../__test-utils__/mockWebClient';

import { PriorityDeckDialog } from './PriorityDeckDialog';
import type { HydratedDeck } from '../types';

const deck: HydratedDeck = {
  name: 'Brago Flicker',
  meta: { v: 1, updatedAt: '2026-01-01T00:00:00.000Z' },
  format: 'commander',
  cards: [
    { name: 'Brago, King Eternal', quantity: 1, category: 'main', isCommander: true, lookupSource: 'dexie' },
    { name: 'Sol Ring', quantity: 1, category: 'main', lookupSource: 'dexie' },
    { name: 'Negate', quantity: 1, category: 'sideboard', lookupSource: 'dexie' },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

function openedIssue(open: ReturnType<typeof vi.spyOn>): URL {
  return new URL(String(open.mock.calls[0][0]));
}

describe('PriorityDeckDialog', () => {
  it('renders nothing while closed', () => {
    render(<PriorityDeckDialog open={false} onClose={vi.fn()} deck={deck} />);
    expect(screen.queryByText('PriorityDeckDialog.title')).toBeNull();
  });

  it('files the saved deck on the commander repo with the deck-priority label', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onClose = vi.fn();
    render(<PriorityDeckDialog open onClose={onClose} deck={deck} />);
    expect(screen.getByRole('status').textContent).toContain('PriorityDeckDialog.ready');

    fireEvent.change(screen.getByLabelText('PriorityDeckDialog.url'), { target: { value: 'https://archidekt.com/decks/9' } });
    fireEvent.change(screen.getByLabelText('PriorityDeckDialog.notes'), { target: { value: 'Brago matters' } });
    fireEvent.click(screen.getByRole('button', { name: /PriorityDeckDialog.open/ }));

    const url = openedIssue(open);
    expect(url.origin + url.pathname).toBe('https://github.com/Autotrice/autotrice/issues/new');
    expect(url.searchParams.get('title')).toBe('Priority deck: Brago Flicker');
    expect(url.searchParams.get('labels')).toBe('deck-priority');
    expect(url.searchParams.get('body')).toBe([
      '# name: Brago Flicker',
      '# commander: Brago, King Eternal',
      '# url: https://archidekt.com/decks/9',
      '1 Brago, King Eternal',
      '1 Sol Ring',
      '',
      '> **Notes**',
      '> Brago matters',
    ].join('\n'));
    expect(onClose).toHaveBeenCalled();
  });

  describe('prefill', () => {
    const cards = [
      { name: 'Sol Ring', quantity: 1, category: 'main' as const, lookupSource: 'dexie' as const },
      { name: 'Island', quantity: 30, category: 'main' as const, lookupSource: 'dexie' as const },
    ];

    it('shows the loaded deck read-only with an edit link back to the editor', () => {
      const onClose = vi.fn();
      render(<PriorityDeckDialog open onClose={onClose} deck={deck} />);
      const list = screen.getByLabelText('PriorityDeckDialog.decklist');
      expect(list).toHaveAttribute('readonly');
      expect(list).toHaveValue('1 Brago, King Eternal\n1 Sol Ring');
      expect(screen.getByLabelText('PriorityDeckDialog.name')).toHaveValue('Brago Flicker');
      fireEvent.click(screen.getByRole('button', { name: 'PriorityDeckDialog.editDeck' }));
      expect(onClose).toHaveBeenCalled();
    });

    it('prefills the banner card as commander when the deck has one', () => {
      render(<PriorityDeckDialog open onClose={vi.fn()} deck={{ ...deck, bannerCard: 'Kenrith, the Returned King' }} />);
      expect(screen.getByLabelText('PriorityDeckDialog.commander')).toHaveValue('Kenrith, the Returned King');
    });

    it('joins partners from the command zone and sideboard when there is no banner', () => {
      const partners = {
        ...deck,
        cards: [
          ...cards,
          { name: 'Tymna the Weaver', quantity: 1, category: 'main' as const, isCommander: true, lookupSource: 'dexie' as const },
          { name: 'Thrasios, Triton Hero', quantity: 1, category: 'sideboard' as const, isCommander: true, lookupSource: 'dexie' as const },
        ],
      };
      render(<PriorityDeckDialog open onClose={vi.fn()} deck={partners} />);
      expect(screen.getByLabelText('PriorityDeckDialog.commander')).toHaveValue('Tymna the Weaver + Thrasios, Triton Hero');
    });

    it('requires a commander when the deck has none, and accepts a corrected one', () => {
      render(<PriorityDeckDialog open onClose={vi.fn()} deck={{ ...deck, cards }} />);
      const field = screen.getByLabelText('PriorityDeckDialog.commander');
      expect(field).toHaveValue('');
      expect(screen.getByRole('button', { name: /PriorityDeckDialog.open/ })).toBeDisabled();
      fireEvent.change(field, { target: { value: 'Zur the Enchanter' } });
      expect(screen.getByRole('button', { name: /PriorityDeckDialog.open/ })).toBeEnabled();
    });
  });

  it('blocks submission without a commander', () => {
    render(<PriorityDeckDialog open onClose={vi.fn()} deck={{ ...deck, cards: [deck.cards[1]] }} />);
    expect(screen.getByRole('status').textContent).toContain('PriorityDeckDialog.problem.no-commander');
    expect(screen.getByRole('button', { name: /PriorityDeckDialog.open/ })).toBeDisabled();
  });

  describe('send to server', () => {
    function renderWith(result: SubmitPriorityDeckResult, onClose = vi.fn()) {
      const client = createMockWebClient();
      vi.mocked(client.request.session.submitPriorityDeck).mockResolvedValue(result);
      render(
        <WebClientContext.Provider value={client as unknown as WebClient}>
          <PriorityDeckDialog open onClose={onClose} deck={deck} />
        </WebClientContext.Provider>,
      );
      return client;
    }
    const send = () => fireEvent.click(screen.getByRole('button', { name: /PriorityDeckDialog.send/ }));

    it('sends the deck with the commander and decklist', async () => {
      const client = renderWith({ kind: 'ok', cardLines: 2, itemId: 'deck-20261206-ab12' });
      fireEvent.change(screen.getByLabelText('PriorityDeckDialog.notes'), { target: { value: 'hi' } });
      send();
      await screen.findByText('PriorityDeckDialog.result.thanks');
      expect(client.request.session.submitPriorityDeck).toHaveBeenCalledWith({
        deckName: 'Brago Flicker',
        commander: 'Brago, King Eternal',
        url: '',
        notes: 'hi',
        decklist: ['1 Brago, King Eternal', '1 Sol Ring'].join('\n'),
      });
    });

    it('sends the banner card, and sends without a commander', async () => {
      const client = createMockWebClient();
      vi.mocked(client.request.session.submitPriorityDeck).mockResolvedValue({ kind: 'ok', cardLines: 1, itemId: 'deck-1' });
      render(
        <WebClientContext.Provider value={client as unknown as WebClient}>
          <PriorityDeckDialog open onClose={vi.fn()} deck={{ ...deck, bannerCard: 'Sol Ring', cards: [deck.cards[1]] }} />
        </WebClientContext.Provider>,
      );
      fireEvent.change(screen.getByLabelText('PriorityDeckDialog.commander'), { target: { value: '' } });
      send();
      await screen.findByText('PriorityDeckDialog.result.thanks');
      const arg = vi.mocked(client.request.session.submitPriorityDeck).mock.calls[0][0];
      expect(arg).toMatchObject({ bannerCard: 'Sol Ring', commander: '', decklist: '1 Sol Ring' });
    });

    it('says how many hours to wait when rate limited', async () => {
      renderWith({ kind: 'rate-limited', retryAfterSeconds: 5400 });
      send();
      expect((await screen.findByRole('alert')).textContent).toBe('PriorityDeckDialog.result.rateLimited');
    });

    it('shows the server message when invalid', async () => {
      renderWith({ kind: 'invalid', message: 'Deck name too long' });
      send();
      expect((await screen.findByRole('alert')).textContent).toBe('Deck name too long');
    });

    it('points at GitHub when the server is not configured, without opening a window', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      renderWith({ kind: 'not-configured' });
      send();
      expect((await screen.findByRole('alert')).textContent).toBe('PriorityDeckDialog.result.github');
      expect(open).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /PriorityDeckDialog.open/ })).toBeEnabled();
    });

    it('shows the server message on failure and handles every status', async () => {
      renderWith({ kind: 'failed', message: 'disk full' });
      send();
      expect((await screen.findByRole('alert')).textContent).toBe('disk full');
    });

    it('keeps send disabled without a connection', () => {
      render(<PriorityDeckDialog open onClose={vi.fn()} deck={deck} />);
      expect(screen.getByRole('button', { name: /PriorityDeckDialog.send/ })).toBeDisabled();
    });
  });
});
