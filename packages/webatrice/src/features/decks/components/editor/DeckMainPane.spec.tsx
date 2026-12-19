import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { renderWithProviders } from '../../../../__test-utils__';
import { filterDeckGroups, groupDeckCards } from '../../deckGrouping';
import type { HydratedDeck } from '../../types';
import { DeckMainPane, type DeckMainPaneProps } from './DeckMainPane';

const deck: HydratedDeck = {
  name: 'Burn',
  meta: { v: 1, updatedAt: 'x' },
  format: 'modern',
  cards: [
    { name: 'Lightning Bolt', quantity: 4, category: 'main', lookupSource: 'scryfall', typeLine: 'Instant' },
    { name: 'Mountain', quantity: 16, category: 'main', lookupSource: 'scryfall', typeLine: 'Basic Land' },
  ],
};

const filterDeck: HydratedDeck = {
  ...deck,
  cards: [
    { name: 'Grizzly Bears', quantity: 1, category: 'main', lookupSource: 'scryfall', typeLine: 'Creature' },
    { name: 'Lightning Bolt', quantity: 4, category: 'main', lookupSource: 'scryfall', typeLine: 'Instant' },
    { name: 'Bear Cub', quantity: 2, category: 'main', lookupSource: 'scryfall', typeLine: 'Creature' },
  ],
};

function renderPane(overrides: Partial<DeckMainPaneProps> = {}) {
  const props: DeckMainPaneProps = {
    deck,
    groups: groupDeckCards(deck.cards, false),
    selectedIndex: -1,
    onSelect: vi.fn(),
    onInc: vi.fn(),
    onDelete: vi.fn(),
    onSetCategory: vi.fn(),
    onSetCommander: vi.fn(),
    onChangePrinting: vi.fn(),
    onShowDetails: vi.fn(),
    onLastRowRemoved: vi.fn(),
    isMtg: true,
    isCommander: false,
    ...overrides,
  };
  function StatefulPane() {
    const [currentDeck, setDeck] = useState(props.deck);
    const [query, setQuery] = useState(props.filter ?? '');
    return (
      <>
        <DeckMainPane
          {...props}
          filter={query}
          deck={currentDeck}
          groups={filterDeckGroups(groupDeckCards(currentDeck.cards, props.isCommander), currentDeck.cards, query)}
          onDelete={(index) => {
            props.onDelete(index);
            setDeck((current) => ({ ...current, cards: current.cards.filter((_, i) => i !== index) }));
          }}
        />
        <button type="button" onClick={() => setQuery('')}>clear filter</button>
      </>
    );
  }
  renderWithProviders(<StatefulPane />);
  return props;
}

describe('DeckMainPane', () => {
  it('lays an MTG deck out in type sections', () => {
    renderPane();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent))
      .toEqual(['DeckEditor.section.instant4', 'DeckEditor.section.land16']);
  });

  it('selects a card from its row', () => {
    const props = renderPane();
    fireEvent.click(screen.getByRole('button', { name: 'Mountain' }));
    expect(props.onSelect).toHaveBeenCalledWith(deck.cards[1]);
  });

  it('shows a plain list for non-MTG decks', () => {
    renderPane({ isMtg: false });
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(screen.getByRole('grid', { name: 'DeckEditor.list.label' })).toBeInTheDocument();
  });

  it('explains how to start an empty deck', () => {
    renderPane({ deck: { ...deck, cards: [] }, groups: [] });
    expect(screen.getByText('DeckEditor.shell.noCards')).toBeInTheDocument();
  });

  it.each([true, false])('reports the last card being removed so focus can move on (MTG: %s)', (isMtg) => {
    const one = { ...deck, cards: [deck.cards[0]] };
    const props = renderPane({ deck: one, groups: groupDeckCards(one.cards, false), isMtg });
    const row = screen.getByRole('row');
    row.focus();
    fireEvent.keyDown(row, { key: 'Delete' });
    expect(props.onDelete).toHaveBeenCalledWith(0);
    expect(screen.queryByRole('row')).not.toBeInTheDocument();
    expect(props.onLastRowRemoved).toHaveBeenCalled();
  });

  it('pins commander slots above the groups only in commander formats with an assign handler', () => {
    renderPane({ isCommander: true, onAssignCommander: vi.fn() });
    expect(screen.getByRole('region', { name: 'CommanderSlots.title' })).toBeInTheDocument();
  });

  it('omits commander slots without the handler or outside commander formats', () => {
    renderPane({ isCommander: true });
    expect(screen.queryByRole('region', { name: 'CommanderSlots.title' })).not.toBeInTheDocument();
  });

  it('renders only matching rows and drops groups whose cards all fail the filter', () => {
    renderPane({ deck: filterDeck, filter: 'bear' });
    expect(screen.getByRole('button', { name: 'Grizzly Bears' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bear Cub' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lightning Bolt' })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('DeckEditor.section.creature3');
  });

  it('acts on a filtered row with its original deck index', () => {
    const props = renderPane({ deck: filterDeck, filter: 'bear' });
    fireEvent.click(screen.getByRole('button', { name: 'Grizzly Bears' }));
    expect(props.onSelect).toHaveBeenCalledWith(filterDeck.cards[0]);

    const grizzlyRow = screen.getAllByRole('row')
      .find((row) => within(row).queryByRole('button', { name: 'Grizzly Bears' }))!;
    grizzlyRow.focus();
    fireEvent.keyDown(grizzlyRow, { key: 'ArrowRight', shiftKey: true });
    expect(props.onInc).toHaveBeenCalledWith(0, 1);
  });

  it('shows the no-match hint instead of the empty-deck hint when nothing matches', () => {
    renderPane({ deck: filterDeck, filter: 'zzz' });
    expect(screen.getByText('DeckEditor.shell.noFilterMatches')).toBeInTheDocument();
    expect(screen.queryByText('DeckEditor.shell.noCards')).toBeNull();
  });

  it('restores every row when the filter is cleared', () => {
    renderPane({ deck: filterDeck, filter: 'bear' });
    expect(screen.queryByRole('button', { name: 'Lightning Bolt' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'clear filter' }));
    expect(screen.getByRole('button', { name: 'Lightning Bolt' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  });
});

it('shows loading rather than edit instructions for an empty provisional deck', () => {
  renderPane({ deck: { ...deck, cards: [] }, groups: [], readOnly: true });
  expect(screen.getByText('DeckEditor.shell.loadingDeck')).toHaveAttribute('role', 'status');
  expect(screen.queryByText('DeckEditor.shell.emptyMtg')).not.toBeInTheDocument();
});
