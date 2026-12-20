import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { parseCod } from '@app/services';

import type { SealedCard, SetPool } from '../prerelease/collation';
import { fetchDraftableSets, fetchPrereleaseSets, fetchSetPool } from '../prerelease/setPool';
import { PrereleaseDeckDialog, type PrereleaseEventPool } from './PrereleaseDeckDialog';

vi.mock('../prerelease/setPool', async (importOriginal) => ({
  ...await importOriginal<typeof import('../prerelease/setPool')>(),
  fetchDraftableSets: vi.fn(),
  fetchPrereleaseSets: vi.fn(),
  fetchSetPool: vi.fn(),
}));

const sets = vi.mocked(fetchPrereleaseSets);
const draftSets = vi.mocked(fetchDraftableSets);
const setPool = vi.mocked(fetchSetPool);

function cards(rarity: SealedCard['rarity'], count: number): SealedCard[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `${rarity} ${i}`, rarity, set: 'dsk', collectorNumber: String(i), scryfallId: `${rarity}-${i}`,
  }));
}

const POOL: SetPool = {
  common: cards('common', 40),
  uncommon: cards('uncommon', 20),
  rare: cards('rare', 10),
  mythic: cards('mythic', 4),
  basics: [],
  promos: [{ name: 'Promo', rarity: 'mythic', set: 'pdsk', collectorNumber: '1s', scryfallId: 'promo' }],
};

beforeEach(() => {
  sets.mockResolvedValue([
    { code: 'dsk', name: 'Duskmourn', releasedAt: '2024-09-27' },
    { code: 'mkm', name: 'Murders at Karlov Manor', releasedAt: '2024-02-09' },
  ]);
  draftSets.mockResolvedValue([
    { code: 'cmm', name: 'Commander Masters', releasedAt: '2023-08-04' },
    { code: 'dsk', name: 'Duskmourn', releasedAt: '2024-09-27' },
  ]);
  setPool.mockResolvedValue(POOL);
});

afterEach(() => vi.clearAllMocks());

/** From the opened kit: open every pack and go to the build screen. */
async function buildAll() {
  fireEvent.click(await screen.findByRole('button', { name: 'PackShelf.openAll' }));
  fireEvent.click(screen.getByRole('button', { name: 'PackShelf.build' }));
}

describe('PrereleaseDeckDialog', () => {
  it('renders nothing while closed', () => {
    render(<PrereleaseDeckDialog open={false} onClose={() => {}} onCreate={() => true} />);
    expect(screen.queryByText('PrereleaseDeckDialog.title')).toBeNull();
    expect(sets).not.toHaveBeenCalled();
  });

  it('opens a kit pack by pack, then builds and saves the deck with the rest in the sideboard', async () => {
    const onCreate = vi.fn((_xml: string) => true);
    render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={42} />);

    const select = await screen.findByRole('combobox');
    await waitFor(() => expect(select).toHaveValue('dsk'));
    fireEvent.change(select, { target: { value: 'mkm' } });
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));

    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.revealTitle' })).toBeInTheDocument();
    expect(setPool).toHaveBeenCalledWith('mkm', expect.any(AbortSignal));
    const shelf = screen.getByRole('list', { name: 'PackShelf.packs' });
    expect(within(shelf).getAllByRole('button', { name: 'PackShelf.openOne' })).toHaveLength(7);
    const build = screen.getByRole('button', { name: 'PackShelf.build' });
    expect(build).toBeDisabled();

    fireEvent.click(within(shelf).getAllByRole('button', { name: 'PackShelf.openOne' })[0]);
    expect(within(screen.getByRole('list', { name: 'PackShelf.cardsOf' })).getAllByRole('listitem')).toHaveLength(13);
    fireEvent.click(screen.getByRole('button', { name: 'PackShelf.openAll' }));
    expect(build).toBeEnabled();
    fireEvent.click(build);

    expect(screen.getByRole('heading', { name: 'PrereleaseDeckDialog.buildTitle' })).toBeInTheDocument();
    const adds = screen.getAllByRole('button', { name: 'SealedBuildScreen.add' });
    expect(adds).toHaveLength(6 * 13 + 1);
    fireEvent.click(adds[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'SealedBuildScreen.add' })[0]);
    expect(screen.getAllByRole('button', { name: 'SealedBuildScreen.remove' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'SealedBuildScreen.addBasic' })[0]);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' My pool ' } });
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseDeckDialog.createDeck' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const deck = parseCod(onCreate.mock.calls[0][0]);
    expect(deck.name).toBe('My pool');
    expect(deck.format).toBe('prerelease');
    const count = (category: string) => deck.cards.filter((c) => c.category === category).reduce((n, c) => n + c.quantity, 0);
    expect(count('main')).toBe(3);
    expect(count('sideboard')).toBe(6 * 13 + 1 - 2);
    expect(deck.cards.find((c) => c.name === 'Plains')).toMatchObject({ quantity: 1, category: 'main' });
  });

  it('builds in Commander mode and saves the deck as a Commander sealed deck', async () => {
    const onCreate = vi.fn((_xml: string) => true);
    render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={42} commander={{}} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('cmm'));
    expect(draftSets).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
    await buildAll();
    expect(screen.getByRole('combobox', { name: 'SealedBuildScreen.commander' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseDeckDialog.createDeck' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const deck = parseCod(onCreate.mock.calls[0][0]);
    expect(deck.meta.prerelease).toMatchObject({ commander: true });
  });

  it('opens as many packs as asked', async () => {
    render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} seed={42} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('dsk'));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'PrereleaseDeckDialog.packs' }), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
    const shelf = await screen.findByRole('list', { name: 'PackShelf.packs' });
    // Two packs and the promo.
    expect(within(shelf).getAllByRole('button', { name: 'PackShelf.openOne' })).toHaveLength(3);
  });

  it('opens the same packs for the same seed', async () => {
    const pools: string[] = [];
    for (let run = 0; run < 2; run++) {
      const onCreate = vi.fn((_xml: string) => true);
      const { unmount } = render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={7} />);
      await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('dsk'));
      fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
      await buildAll();
      fireEvent.click(screen.getByRole('button', { name: 'PrereleaseDeckDialog.createDeck' }));
      pools.push(JSON.stringify(parseCod(onCreate.mock.calls[0][0]).cards));
      unmount();
    }
    expect(pools[0]).toBe(pools[1]);
  });

  it('shows an error when the set list fails to load', async () => {
    sets.mockRejectedValueOnce(new Error('down'));
    render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('PrereleaseDeckDialog.error.sets');
  });

  it('shows an error for a set with no booster cards and goes back to the picker', async () => {
    setPool.mockResolvedValueOnce({ common: [], uncommon: [], rare: [], mythic: [], basics: [], promos: [] });
    render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('dsk'));
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('PrereleaseDeckDialog.error.empty');
    fireEvent.click(screen.getByRole('button', { name: 'Common.action.back' }));
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });

  it('ignores a pool that arrives after the dialog closed', async () => {
    let resolvePool: (pool: SetPool) => void = () => {};
    setPool.mockReturnValueOnce(new Promise((resolve) => {
      resolvePool = resolve;
    }));
    const { rerender } = render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('dsk'));
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
    rerender(<PrereleaseDeckDialog open={false} onClose={() => {}} onCreate={() => true} />);
    rerender(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} />);
    resolvePool(POOL);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'PrereleaseDeckDialog.revealTitle' })).toBeNull();
  });

  it('keeps an unsaved pool when closed and reopened, and says when saving failed', async () => {
    const onCreate = vi.fn((_xml: string) => false);
    const { rerender } = render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={3} />);
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('dsk'));
    fireEvent.click(screen.getByRole('button', { name: /PrereleaseDeckDialog.open/ }));
    await buildAll();
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseDeckDialog.createDeck' }));
    expect(screen.getByRole('alert')).toHaveTextContent('PrereleaseDeckDialog.error.save');

    rerender(<PrereleaseDeckDialog open={false} onClose={() => {}} onCreate={onCreate} seed={3} />);
    rerender(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={3} />);
    expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.buildTitle' })).toBeInTheDocument();
    expect(setPool).toHaveBeenCalledTimes(1);
  });

  describe('in a prerelease event', () => {
    const pooled = [
      { name: 'common 1', set: 'dsk', providerId: 'common-1', count: 2 },
      { name: 'rare 0', set: 'dsk', providerId: 'rare-0', foil: true },
      { name: 'Promo', set: 'pdsk', providerId: 'promo' },
    ];
    const eventPool = (over: Partial<PrereleaseEventPool> = {}): PrereleaseEventPool => ({
      fetch: vi.fn(() => Promise.resolve({ kind: 'no-pool' as const, message: '' })),
      submit: vi.fn((entries) => Promise.resolve({ kind: 'ok' as const, cards: entries })),
      ...over,
    });

    it('submits a freshly opened kit before showing it, then builds as usual', async () => {
      const event = eventPool();
      render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} seed={42} event={event} />);
      const open = await screen.findByRole('button', { name: /PrereleaseDeckDialog.open/ });
      await waitFor(() => expect(open).toBeEnabled());
      fireEvent.click(open);
      expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.revealTitle' })).toBeInTheDocument();
      expect(event.fetch).toHaveBeenCalledTimes(1);
      expect(event.submit).toHaveBeenCalledTimes(1);
      const entries = vi.mocked(event.submit).mock.calls[0][0];
      expect(entries).toHaveLength(6 * 13 + 1); // every opened card, one entry each
      expect(entries.every((e) => e.providerId && e.count === 1)).toBe(true);
    });

    it('restores the pool the server kept: no opening, straight to building, saved from that pool', async () => {
      const onCreate = vi.fn((_xml: string) => true);
      const event = eventPool({ fetch: vi.fn(() => Promise.resolve({ kind: 'ok' as const, cards: pooled })) });
      render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={onCreate} seed={1} event={event} />);
      expect(await screen.findByRole('heading', { name: 'PrereleaseDeckDialog.buildTitle' })).toBeInTheDocument();
      expect(setPool).toHaveBeenCalledWith('dsk', expect.any(AbortSignal));
      expect(event.submit).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'SealedBuildScreen.backToPacks' })).toBeNull();
      expect(screen.getByText('PrereleaseDeckDialog.restored')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'SealedBuildScreen.add' })).toHaveLength(4);
      fireEvent.click(screen.getByRole('button', { name: 'PrereleaseDeckDialog.createDeck' }));
      const deck = parseCod(onCreate.mock.calls[0][0]);
      const names = deck.cards.filter((c) => c.category === 'sideboard').map((c) => [c.name, c.quantity]);
      expect(names).toEqual(expect.arrayContaining([['common 1', 2], ['rare 0', 1], ['Promo', 1]]));
    });

    it('shows the kept pool when the server already had one for this player', async () => {
      const fetch = vi.fn()
        .mockResolvedValueOnce({ kind: 'no-pool', message: '' })
        .mockResolvedValueOnce({ kind: 'ok', cards: pooled });
      const event = eventPool({ fetch, submit: vi.fn(() => Promise.resolve({ kind: 'already-submitted' as const, message: '' })) });
      render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} seed={42} event={event} />);
      const open = await screen.findByRole('button', { name: /PrereleaseDeckDialog.open/ });
      await waitFor(() => expect(open).toBeEnabled());
      fireEvent.click(open);
      expect(await screen.findByText('PrereleaseDeckDialog.restored')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'SealedBuildScreen.add' })).toHaveLength(4);
    });

    it('says so when the server refuses the opened pool, and opens nothing', async () => {
      const event = eventPool({ submit: vi.fn(() => Promise.resolve({ kind: 'invalid' as const, message: 'too big' })) });
      render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} seed={42} event={event} />);
      const open = await screen.findByRole('button', { name: /PrereleaseDeckDialog.open/ });
      await waitFor(() => expect(open).toBeEnabled());
      fireEvent.click(open);
      expect(await screen.findByRole('alert')).toHaveTextContent('PrereleaseDeckDialog.error.submit');
      expect(screen.queryByRole('heading', { name: 'PrereleaseDeckDialog.revealTitle' })).toBeNull();
    });

    it('says so when the event pool can\'t be reached', async () => {
      const event = eventPool({ fetch: vi.fn(() => Promise.resolve({ kind: 'unavailable' as const })) });
      render(<PrereleaseDeckDialog open onClose={() => {}} onCreate={() => true} event={event} />);
      expect(await screen.findByRole('alert')).toHaveTextContent('PrereleaseDeckDialog.error.event');
    });
  });
});
