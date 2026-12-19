import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';
import type { FetchExternalDeckResult, WebClient } from '@autotrice/sockatrice';

import { createMockWebClient } from '../../../__test-utils__/mockWebClient';

import { DeckLinkHandoff } from './DeckLinkHandoff';

const ok: FetchExternalDeckResult = {
  kind: 'ok', provider: 'moxfield', deckName: 'D', decklist: '1 Sol Ring', commanders: [], sourceUpdatedAt: '',
};

function setup(result: FetchExternalDeckResult, withHandler = true) {
  const client = createMockWebClient();
  vi.mocked(client.request.session.fetchExternalDeck).mockResolvedValue(result);
  const onFetched = vi.fn();
  render(
    <WebClientContext.Provider value={client as unknown as WebClient}>
      <DeckLinkHandoff onFetched={withHandler ? onFetched : undefined} />
    </WebClientContext.Provider>,
  );
  return { client, onFetched };
}

function typeUrl(url: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'DeckLink.label' }), { target: { value: url } });
}

describe('DeckLinkHandoff import', () => {
  it('hands a fetched deck to the caller', async () => {
    const { client, onFetched } = setup(ok);
    typeUrl('https://moxfield.com/decks/abc');
    fireEvent.click(screen.getByRole('button', { name: /DeckLink.import/ }));
    await waitFor(() => expect(onFetched).toHaveBeenCalledWith(ok, 'https://moxfield.com/decks/abc'));
    expect(client.request.session.fetchExternalDeck).toHaveBeenCalledWith('https://moxfield.com/decks/abc');
  });

  it('offers Import for Archidekt too, but not for TappedOut or Deckstats', () => {
    setup(ok);
    typeUrl('https://archidekt.com/decks/12');
    expect(screen.getByRole('button', { name: /DeckLink.import/ })).toBeInTheDocument();
    typeUrl('https://tappedout.net/mtg-decks/x/');
    expect(screen.queryByRole('button', { name: /DeckLink.import/ })).toBeNull();
    typeUrl('https://deckstats.net/decks/1/2-x');
    expect(screen.queryByRole('button', { name: /DeckLink.import/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'DeckLink.open' })).toBeInTheDocument();
  });

  it.each<[FetchExternalDeckResult, string]>([
    [{ kind: 'blocked', message: '' }, 'DeckLink.fallback.blocked'],
    [{ kind: 'failed', message: '' }, 'DeckLink.fallback.failed'],
    [{ kind: 'not-found' }, 'DeckLink.fallback.notFound'],
    [{ kind: 'rate-limited', retryAfterSeconds: 0 }, 'DeckLink.fallback.rateLimited'],
    [{ kind: 'unavailable' }, 'DeckLink.fallback.unavailable'],
    [{ kind: 'unsupported' }, 'DeckLink.fallback.unsupported'],
  ])('falls back to the paste flow with a reason for %j', async (result, text) => {
    const { onFetched } = setup(result);
    typeUrl('https://moxfield.com/decks/abc');
    fireEvent.click(screen.getByRole('button', { name: /DeckLink.import/ }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(text));
    expect(onFetched).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'DeckLink.open' })).toHaveAttribute('href', 'https://moxfield.com/decks/abc');
  });

  it('has no Import button without a handler', () => {
    setup(ok, false);
    typeUrl('https://moxfield.com/decks/abc');
    expect(screen.queryByRole('button', { name: /DeckLink.import/ })).toBeNull();
  });
});
