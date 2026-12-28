
import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders } from '../../../../__test-utils__';
import ZoneRevealPanel from './ZoneRevealPanel';

const CARDS = [
  { id: '0', name: 'Island', scryfallId: '' },
  { id: '1', name: 'Forest', scryfallId: '' },
];

function renderPanel(props: Partial<React.ComponentProps<typeof ZoneRevealPanel>> = {}) {
  return renderWithProviders(<ZoneRevealPanel title="Top 2" cards={CARDS} onClose={() => undefined} {...props} />);
}

const dialog = () => screen.getByRole('heading', { name: 'Top 2' }).closest<HTMLElement>('.pointer-events-auto.resize')!;
const cells = () => Array.from(dialog().querySelectorAll<HTMLElement>('[data-card][data-card-id]'));

afterEach(() => {
  window.localStorage.clear();
});

describe('ZoneRevealPanel', () => {
  it('lists the cards in the order given, each over its label', () => {
    renderPanel({ subtitle: 'top of library is leftmost', labels: ['Top', '1'] });
    expect(cells().map((el) => el.dataset.cardId)).toEqual(['0', '1']);
    expect(cells()[0].nextElementSibling).toHaveTextContent('Top');
    expect(cells()[1].nextElementSibling).toHaveTextContent('1');
    expect(screen.getByText('top of library is leftmost')).toBeInTheDocument();
  });

  it('paints the keyboard selection and removes it when the selection changes', () => {
    const interaction = (selected: boolean) => (card: typeof CARDS[number]) => ({
      role: 'option', 'aria-selected': card.id === '0' && selected,
    });
    const { rerender } = renderPanel({ cardInteraction: interaction(true) });
    expect(cells()[0].style.boxShadow).not.toBe('');
    expect(cells()[1].style.boxShadow).toBe('');
    rerender(<ZoneRevealPanel title="Top 2" cards={CARDS} onClose={() => undefined} cardInteraction={interaction(false)} />);
    expect(cells()[0].style.boxShadow).toBe('');
  });

  it('says when there is nothing to show', () => {
    renderPanel({ cards: [] });
    expect(screen.getByText('No cards to show.')).toBeInTheDocument();
  });

  it('hands a left press to the caller and hides the cards being dragged', () => {
    const onCardPointerDown = vi.fn();
    renderPanel({ onCardPointerDown, draggingCardIds: new Set(['1']) });
    expect(cells()[0]).toHaveStyle({ cursor: 'grab' });
    expect(cells()[1].style.opacity).toBe('0');
    fireEvent.pointerDown(cells()[0], { button: 1 });
    expect(onCardPointerDown).not.toHaveBeenCalled();
    fireEvent.pointerDown(cells()[0], { button: 0 });
    expect(onCardPointerDown).toHaveBeenCalledWith(expect.anything(), CARDS[0]);
  });

  it('forwards card clicks and empty-area presses and highlights selectedIds', () => {
    const onCardClick = vi.fn();
    const onClearSelection = vi.fn();
    renderPanel({ selectedIds: new Set(['1']), onCardClick, onClearSelection });

    expect(cells()[0].style.boxShadow).toBe('');
    expect(cells()[1].style.boxShadow).not.toBe('');

    fireEvent.click(cells()[0]);
    expect(onCardClick).toHaveBeenCalledWith(expect.anything(), CARDS[0]);

    fireEvent.pointerDown(cells()[0].closest('.overflow-auto')!, { button: 0 });
    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('closes from the header and the footer', () => {
    const onClose = vi.fn();
    renderPanel({ onClose });
    screen.getAllByRole('button', { name: 'Common.action.close' }).forEach((button) => fireEvent.click(button));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  describe('floating geometry', () => {
    it('opens as wide as its cards and as tall as they need, centred, unless a size or position is stored (#629)', () => {
      renderPanel();
      expect(dialog().style.width).toBe('560px');
      expect(dialog().style.height).toBe('');
      expect(dialog().style.maxHeight).toBe('85dvh');
      expect(dialog().style.left).toBe('');
    });

    it('restores a stored size, clamped between its minimum and the viewport', () => {
      window.localStorage.setItem('webatrice.zoneReveal.v2Size', JSON.stringify({ w: 5000, h: 100 }));
      renderPanel();
      expect(dialog().style.width).toBe(`${window.innerWidth - 32}px`);
      expect(dialog().style.height).toBe('240px');
    });

    it('restores a stored position, keeping 60px of its header on screen', () => {
      window.localStorage.setItem('webatrice.zoneRevealPosition', JSON.stringify({ x: 5000, y: -40 }));
      renderPanel();
      expect(dialog().style.left).toBe(`${window.innerWidth - 60}px`);
      expect(dialog().style.top).toBe('0px');
    });
  });

  describe('moves (#149)', () => {
    const THREE = [...CARDS, { id: '2', name: 'Swamp', scryfallId: '' }];

    it('offers no moves on a read-only view', () => {
      renderPanel({ selectedIds: new Set(['0']) });
      expect(screen.queryByRole('button', { name: 'To bottom' })).not.toBeInTheDocument();
    });

    it('disables the moves until a card is selected', () => {
      renderPanel({ onMove: vi.fn(), selectedIds: new Set() });
      expect(screen.getByRole('button', { name: 'To bottom' })).toBeDisabled();
    });

    it.each([
      ['To bottom', 'bottom'],
      ['To top', 'top'],
      ['To graveyard', 'graveyard'],
      ['To exile', 'exile'],
      ['To hand', 'hand'],
    ])('%s moves a single selected card at once', (label, move) => {
      const onMove = vi.fn();
      renderPanel({ onMove, selectedIds: new Set(['1']) });
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(onMove).toHaveBeenCalledWith(move, [CARDS[1]]);
    });

    it('moves several cards to the graveyard in view order without asking for an order', () => {
      const onMove = vi.fn();
      renderPanel({ onMove, cards: THREE, selectedIds: new Set(['2', '0']) });
      fireEvent.click(screen.getByRole('button', { name: 'To graveyard' }));
      expect(onMove).toHaveBeenCalledWith('graveyard', [THREE[0], THREE[2]]);
    });

    it('asks for the order of several cards going to the bottom, then sends that order', () => {
      const onMove = vi.fn();
      renderPanel({ onMove, cards: THREE, selectedIds: new Set(['0', '1', '2']) });
      fireEvent.click(screen.getByRole('button', { name: 'To bottom' }));
      expect(onMove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Move Island later' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move Swamp earlier' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));
      expect(onMove).toHaveBeenCalledWith('bottom', [THREE[1], THREE[2], THREE[0]]);
    });

    it('cancelling the order moves nothing', () => {
      const onMove = vi.fn();
      renderPanel({ onMove, cards: THREE, selectedIds: new Set(['0', '1']) });
      fireEvent.click(screen.getByRole('button', { name: 'To top' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onMove).not.toHaveBeenCalled();
      expect(screen.queryByRole('group', { name: 'Choose the order' })).not.toBeInTheDocument();
    });
  });
});
