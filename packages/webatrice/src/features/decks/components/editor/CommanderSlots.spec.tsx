import { fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '../../../../__test-utils__';
import type { DeckCard } from '../../types';
import { CommanderSlots } from './CommanderSlots';

vi.mock('../../bracketSources', () => ({
  fetchOracleText: vi.fn(async (names: string[]) => ({
    status: 'ok',
    data: new Map(names.map((n) => [n.toLowerCase(), n === 'Atraxa' ? 'Flying' : 'Partner'])),
  })),
}));

vi.mock('../../hooks/useQuickAddSuggestions', () => ({
  useQuickAddSuggestions: (q: string) => ({ suggestions: q.length >= 2 ? [{ name: 'Kenrith', source: 'scryfall' }] : [] }),
}));

const cards: DeckCard[] = [
  { name: 'Atraxa', quantity: 1, category: 'main', isCommander: true, colorIdentity: ['W', 'U', 'B', 'G'], lookupSource: 'scryfall' },
  { name: 'Edgar Markov', quantity: 1, category: 'main', typeLine: 'Legendary Creature', lookupSource: 'scryfall' },
];

function setup(list: DeckCard[] = cards) {
  const onAssign = vi.fn();
  const onUnmark = vi.fn();
  renderWithProviders(<CommanderSlots cards={list} onAssign={onAssign} onUnmark={onUnmark} />);
  return { onAssign, onUnmark };
}

const twoCommanders: DeckCard[] = [
  cards[0],
  { name: 'Tymna', quantity: 1, category: 'main', isCommander: true, lookupSource: 'scryfall' },
];

describe('CommanderSlots', () => {
  it('warns when two commanders are not a legal pair, without blocking', async () => {
    setup(twoCommanders);
    expect(await screen.findByRole('alert')).toHaveTextContent('CommanderSlots.illegalPair');
  });

  it('does not warn for a legal Partner pair', async () => {
    setup([{ ...twoCommanders[0], name: 'Thrasios' }, twoCommanders[1]]);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('labels the empty slot as a second commander when the first cannot take a partner', async () => {
    setup([cards[0]]);
    expect(await screen.findByRole('button', { name: /CommanderSlots.addSecond/ })).toBeInTheDocument();
  });

  it('marks a foil commander', () => {
    setup([{ ...twoCommanders[0], foil: 'surge' }, twoCommanders[1]]);
    const mark = screen.getByRole('img', { name: 'Foil.finish.surge' });
    expect(mark.closest('li')).toHaveTextContent('Atraxa');
  });

  it('returns focus to the opener when the picker is cancelled', () => {
    setup();
    const swap = screen.getByRole('button', { name: 'CommanderSlots.swapNamed' });
    fireEvent.click(swap);
    fireEvent.click(screen.getByRole('button', { name: 'CommanderSlots.picker.keepCurrent' }));
    expect(swap).toHaveFocus();
  });

  it('shows the commander and an empty second slot', () => {
    setup();
    expect(screen.getByText('Atraxa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CommanderSlots.(addPartner|addSecond)/ })).toBeInTheDocument();
  });

  it('shows an empty choose slot when no commander is set', () => {
    setup([cards[1]]);
    expect(screen.getByRole('button', { name: /CommanderSlots.choose/ })).toBeInTheDocument();
  });

  it('unmarks a commander by row index', () => {
    const { onUnmark } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'CommanderSlots.unmarkNamed' }));
    expect(onUnmark).toHaveBeenCalledWith(0);
  });

  it('swaps using a legendary card already in the deck', () => {
    const { onAssign } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'CommanderSlots.swapNamed' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edgar Markov' }));
    expect(onAssign).toHaveBeenCalledWith('Edgar Markov', 0);
  });

  it('fills the partner slot from search results without replacing anyone', () => {
    const { onAssign } = setup();
    fireEvent.click(screen.getByRole('button', { name: /CommanderSlots.(addPartner|addSecond)/ }));
    fireEvent.change(screen.getByLabelText('CommanderSlots.picker.search'), { target: { value: 'Ken' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kenrith' }));
    expect(onAssign).toHaveBeenCalledWith('Kenrith', undefined);
  });
});
