import { fireEvent, render, screen, within } from '@testing-library/react';

import type { ParsedDeck } from '@app/types';

import { ReadOnlyDeck } from './ReadOnlyDeck';

const deck = {
  name: 'Burn',
  format: 'modern',
  meta: {},
  cards: [
    { name: 'Lightning Bolt', quantity: 4, category: 'main' },
    { name: 'Mountain', quantity: 16, category: 'main' },
    { name: 'Smash to Smithereens', quantity: 2, category: 'sideboard' },
  ],
} as unknown as ParsedDeck;

describe('ReadOnlyDeck', () => {
  it('lists the cards by zone, read-only', () => {
    render(<ReadOnlyDeck deck={deck} onImport={vi.fn()} onClose={vi.fn()} />);
    const section = screen.getByRole('region', { name: 'Burn' });
    expect(within(section).getByText('ReadOnlyDeck.readOnly')).toBeInTheDocument();
    expect(within(section).getByText('Lightning Bolt')).toBeInTheDocument();
    expect(within(section).getByText('Smash to Smithereens')).toBeInTheDocument();
    expect(within(section).getByText(/ReadOnlyDeck.main/)).toBeInTheDocument();
    expect(within(section).getByText(/ReadOnlyDeck.sideboard/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('marks only the foil cards', () => {
    const foiled = { ...deck, cards: [{ ...deck.cards[0], foil: 'galaxy' as const }, ...deck.cards.slice(1)] };
    render(<ReadOnlyDeck deck={foiled} onClose={vi.fn()} />);
    const marks = screen.getAllByRole('img', { name: /Foil/ });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveAccessibleName('Foil.finish.galaxy');
    expect(marks[0].closest('li')).toHaveTextContent('Lightning Bolt');
  });

  it('imports and closes', () => {
    const onImport = vi.fn();
    const onClose = vi.fn();
    render(<ReadOnlyDeck deck={deck} onImport={onImport} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /ReadOnlyDeck.import/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ReadOnlyDeck.close' }));
    expect(onImport).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('offers no import without a handler', () => {
    render(<ReadOnlyDeck deck={deck} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /ReadOnlyDeck.import/ })).toBeNull();
  });
});
