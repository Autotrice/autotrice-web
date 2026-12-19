import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';
import type { FetchExternalDeckResult, WebClient } from '@autotrice/sockatrice';

import { createMockWebClient } from '../../../__test-utils__/mockWebClient';

vi.mock('../deckImport', async (orig) => ({
  ...(await orig<typeof import('../deckImport')>()),
  resolveImportEntries: vi.fn(async (entries: Array<{ name: string }>) =>
    entries.map((entry) => ({ entry, lookup: { found: false, source: 'unknown', name: entry.name, printings: [] } }))),
}));

import { RefreshFromSourceDialog } from './RefreshFromSourceDialog';
import type { HydratedDeck } from '../types';

const deck: HydratedDeck = {
  name: 'Mine',
  format: 'commander',
  meta: { v: 1, updatedAt: 't', source: { provider: 'moxfield', url: 'https://moxfield.com/decks/abc' } },
  cards: [
    { name: 'Brago, King Eternal', quantity: 1, category: 'main', isCommander: true, lookupSource: 'dexie' },
    { name: 'Sol Ring', quantity: 1, category: 'main', lookupSource: 'dexie' },
    { name: 'Island', quantity: 3, category: 'main', lookupSource: 'dexie' },
  ],
};

const same: FetchExternalDeckResult = {
  kind: 'ok', provider: 'moxfield', deckName: 'Mine', commanders: ['Brago, King Eternal'], sourceUpdatedAt: '2026-12-05',
  decklist: 'Commander\n1 Brago, King Eternal\n\nDeck\n1 Sol Ring\n3 Island',
};
const changed: FetchExternalDeckResult = {
  ...same,
  decklist: 'Commander\n1 Brago, King Eternal\n\nDeck\n1 Sol Ring\n5 Island\n1 Arcane Signet',
};

function setup(result: FetchExternalDeckResult) {
  const client = createMockWebClient();
  vi.mocked(client.request.session.fetchExternalDeck).mockResolvedValue(result);
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <WebClientContext.Provider value={client as unknown as WebClient}>
      <RefreshFromSourceDialog open onClose={onClose} deck={deck} onApply={onApply} />
    </WebClientContext.Provider>,
  );
  return { client, onApply, onClose };
}

describe('RefreshFromSourceDialog', () => {
  it('renders nothing for a deck with no source or while closed', () => {
    const { container, rerender } = render(
      <RefreshFromSourceDialog open onClose={vi.fn()} deck={{ ...deck, meta: { v: 1, updatedAt: 't' } }} onApply={vi.fn()} />,
    );
    expect(container.textContent).toBe('');
    rerender(<RefreshFromSourceDialog open={false} onClose={vi.fn()} deck={deck} onApply={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the diff and applies it only on confirm, as an edit against the latest deck', async () => {
    const { client, onApply, onClose } = setup(changed);
    await screen.findByText('RefreshFromSource.apply');
    expect(client.request.session.fetchExternalDeck).toHaveBeenCalledWith('https://moxfield.com/decks/abc');
    expect(screen.getByText(/Arcane Signet/)).toBeInTheDocument();
    expect(screen.getByText(/3 → 5/)).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'RefreshFromSource.apply' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][1]).toBe('Moxfield');
    const next = (onApply.mock.calls[0][0] as (d: HydratedDeck) => HydratedDeck)(deck);
    expect(next.cards.find((c) => c.name === 'Island')?.quantity).toBe(5);
    expect(next.cards.some((c) => c.name === 'Arcane Signet')).toBe(true);
    expect(next.meta.source?.updatedAt).toBe('2026-12-05');
    expect(onClose).toHaveBeenCalled();
  });

  it('cancel changes nothing', async () => {
    const { onApply, onClose } = setup(changed);
    await screen.findByText('RefreshFromSource.apply');
    fireEvent.click(screen.getByRole('button', { name: 'Common.action.cancel' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('says so when the deck already matches, with nothing to apply', async () => {
    setup(same);
    await screen.findByText('RefreshFromSource.upToDate');
    expect(screen.queryByRole('button', { name: 'RefreshFromSource.apply' })).toBeNull();
  });

  it('shows a commander change', async () => {
    setup({ ...same, commanders: ['Zur the Enchanter'], decklist: 'Commander\n1 Zur the Enchanter\n\nDeck\n1 Sol Ring\n3 Island' });
    await screen.findByText(/RefreshFromSource.commanders/);
  });

  it.each<[FetchExternalDeckResult, string]>([
    [{ kind: 'blocked', message: '' }, 'DeckLink.fallback.blocked'],
    [{ kind: 'failed', message: '' }, 'DeckLink.fallback.failed'],
    [{ kind: 'not-found' }, 'DeckLink.fallback.notFound'],
    [{ kind: 'rate-limited', retryAfterSeconds: 0 }, 'DeckLink.fallback.rateLimited'],
    [{ kind: 'unavailable' }, 'DeckLink.fallback.unavailable'],
  ])('falls back to the manual flow for %j and applies nothing', async (result, text) => {
    const { onApply } = setup(result);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(text));
    expect(screen.getByRole('link', { name: /DeckLink.open/ })).toHaveAttribute('href', 'https://moxfield.com/decks/abc');
    expect(screen.queryByRole('button', { name: 'RefreshFromSource.apply' })).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });
});
