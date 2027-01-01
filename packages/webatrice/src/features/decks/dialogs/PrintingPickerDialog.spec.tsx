import { fireEvent, screen, within } from '@testing-library/react';
import { connectedState, createMockWebClient, proxyArtState, renderWithProviders } from '../../../__test-utils__';
import { useCardOverride } from '../../../hooks/useCardOverride';

import { useCardPrintings } from '../hooks/useCardPrintings';
import { emptyPriceLookup } from '../pricing';
import type { DeckCard } from '../types';
import { PrintingPickerDialog } from './PrintingPickerDialog';

vi.mock('../hooks/useCardPrintings', () => ({ useCardPrintings: vi.fn() }));
vi.mock('../../../hooks/useCardOverride', () => ({ useCardOverride: vi.fn() }));

const bolt: DeckCard = {
  name: 'Lightning Bolt', quantity: 4, category: 'main', lookupSource: 'scryfall', scryfallId: 'm11-id',
};
const m11 = { set: 'm11', collectorNumber: '149', scryfallId: 'm11-id', imageUri: 'https://cards.scryfall.io/small/front/m11.jpg' };
const a25 = { set: 'a25', collectorNumber: '141', scryfallId: 'a25-id' };

function printings(overrides: Partial<ReturnType<typeof useCardPrintings>>) {
  vi.mocked(useCardPrintings).mockReturnValue({
    printings: [], loading: false, error: null, prices: emptyPriceLookup(), ...overrides,
  });
}

describe('PrintingPickerDialog', () => {
  beforeEach(() => {
    vi.mocked(useCardOverride).mockReturnValue({ pinnedPrintingId: '', savingPin: false, togglePin: vi.fn() });
  });
  it('renders nothing without a request', () => {
    printings({});
    renderWithProviders(<PrintingPickerDialog request={null} onClose={vi.fn()} onPick={vi.fn()} />);
    expect(useCardPrintings).toHaveBeenLastCalledWith(undefined);
    expect(screen.queryByText('PrintingPicker.title')).toBeNull();
  });

  it('lists printings with prices, marks the current one and picks', () => {
    const prices = emptyPriceLookup();
    prices.byId.set('a25-id', { usd: 1.5, tcgplayer: null });
    printings({ printings: [m11, a25], prices });
    const onPick = vi.fn();
    renderWithProviders(<PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={vi.fn()} onPick={onPick} />);

    expect(useCardPrintings).toHaveBeenLastCalledWith('Lightning Bolt');
    expect(screen.getByText('· PrintingPicker.count')).toBeInTheDocument();
    const current = screen.getByTitle('M11 · Lightning Bolt');
    expect(current).toHaveTextContent('PrintingPicker.current');
    expect(screen.getByAltText('Lightning Bolt (m11)')).toHaveAttribute('src', 'https://cards.scryfall.io/normal/front/m11.jpg');
    expect(screen.getByText('$1.50')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('A25 · Lightning Bolt'));
    expect(onPick).toHaveBeenCalledWith(a25);
  });

  it('shows loading, errors and an empty result', () => {
    printings({ loading: true });
    const { rerender } = renderWithProviders(
      <PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={vi.fn()} onPick={vi.fn()} />,
    );
    expect(screen.getByText('PrintingPicker.loading')).toBeInTheDocument();

    printings({ error: 'Scryfall is down' });
    rerender(<PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={vi.fn()} onPick={vi.fn()} />);
    expect(screen.getByText('Scryfall is down')).toBeInTheDocument();

    printings({});
    rerender(<PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={vi.fn()} onPick={vi.fn()} />);
    expect(screen.getByText('PrintingPicker.empty')).toBeInTheDocument();
  });

  it('closes on Escape', () => {
    printings({});
    const onClose = vi.fn();
    renderWithProviders(<PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={onClose} onPick={vi.fn()} />);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('lists the printings the deck holds first, as desktop\'s "Bump sets" option does', () => {
    printings({ printings: [m11, a25] });
    const deck = [{ ...bolt, scryfallId: 'a25-id' }];
    renderWithProviders(<PrintingPickerDialog request={{ index: 0, card: bolt }} deckCards={deck} onClose={vi.fn()} onPick={vi.fn()} />);
    const titles = screen.getAllByTitle(/· Lightning Bolt$/).map((el) => el.getAttribute('title'));
    expect(titles).toEqual(['A25 · Lightning Bolt', 'M11 · Lightning Bolt']);
  });

  it('tries every catalogue image candidate for a printing', () => {
    printings({ printings: [{
      ...m11,
      imageUris: [
        'https://cards.scryfall.io/small/front/first.jpg',
        'https://cards.scryfall.io/small/front/second.jpg',
      ],
    }] });
    renderWithProviders(<PrintingPickerDialog request={{ index: 0, card: bolt }} onClose={vi.fn()} onPick={vi.fn()} />);

    const image = screen.getByAltText('Lightning Bolt (m11)');
    fireEvent.error(image);
    expect(image).toHaveAttribute('src', 'https://cards.scryfall.io/normal/front/second.jpg');
  });

  it('puts the pin before deck printings and toggles it without changing the saved choice', () => {
    const togglePin = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useCardOverride).mockReturnValue({ pinnedPrintingId: 'm11-id', savingPin: false, togglePin });
    printings({ printings: [a25, m11], canonicalName: 'Lightning Bolt' });
    const onPick = vi.fn();
    renderWithProviders(<PrintingPickerDialog request={{ index: 0, card: { ...bolt, name: 'lightning bolt' } }}
      deckCards={[{ ...bolt, name: 'lightning bolt', scryfallId: 'a25-id' }]} onClose={vi.fn()} onPick={onPick} />);
    expect(useCardOverride).toHaveBeenLastCalledWith('Lightning Bolt');
    expect(screen.getAllByTitle(/· lightning bolt$/).map((node) => node.title)).toEqual(['M11 · lightning bolt', 'A25 · lightning bolt']);
    const unpin = screen.getByRole('button', { name: 'PrintingPicker.unpin' });
    expect(unpin).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(unpin);
    expect(togglePin).toHaveBeenCalledWith('m11-id');
    fireEvent.click(screen.getByRole('button', { name: 'PrintingPicker.pin' }));
    expect(togglePin).toHaveBeenLastCalledWith('a25-id');
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('PrintingPickerDialog uploads', () => {
  const UPLOAD = 'proxy-0123456789abcdef0123456789abcdef';
  const OTHER = 'proxy-ffffffffffffffffffffffffffffffff';

  function renderPicker(scryfallId: string, preloadedState = proxyArtState) {
    const webClient = createMockWebClient();
    vi.mocked(webClient.request.session.listMyProxyArt).mockResolvedValue({
      kind: 'ok', limit: 500, items: [UPLOAD, OTHER].map((id) => ({ id, cardName: 'Lightning Bolt', createdMs: 1 })),
    });
    const onPick = vi.fn();
    renderWithProviders(
      <PrintingPickerDialog request={{ index: 0, card: { ...bolt, scryfallId } }} onClose={vi.fn()} onPick={onPick} />,
      { webClient, preloadedState },
    );
    return { webClient, onPick };
  }

  beforeEach(() => {
    vi.mocked(useCardOverride).mockReturnValue({ pinnedPrintingId: '', savingPin: false, togglePin: vi.fn() });
  });

  it.each([['loading', { loading: true }], ['empty', {}], ['failed', { error: 'Scryfall is down' }]])(
    'offers every upload for the card while the printings are %s, and picks by id alone', async (_state, result) => {
      printings(result);
      const { onPick } = renderPicker(OTHER);
      const group = await screen.findByRole('region', { name: 'ChangeArtDialog.uploads' });
      const tiles = within(group).getAllByRole('button');
      expect(tiles.map((tile) => tile.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
      expect(screen.queryByRole('button', { name: 'PrintingPicker.pin' })).toBeNull();
      fireEvent.click(tiles[0]);
      expect(onPick).toHaveBeenCalledWith({ scryfallId: UPLOAD });
    });

  it('shows no group and asks for nothing on a server without proxy art', () => {
    printings({ printings: [m11] });
    const { webClient } = renderPicker('m11-id', connectedState);
    expect(screen.queryByRole('region', { name: 'ChangeArtDialog.uploads' })).toBeNull();
    expect(webClient.request.session.listMyProxyArt).not.toHaveBeenCalled();
  });
});
