import { act, render, screen, within } from '@testing-library/react';

import { CardPreviewProvider, createCardPreviewStore, type PreviewCard } from '../CardPreviewContext';
import { BigCardPreview } from './BigCardPreview';
import { CardStateOverlay } from './CardStatePanel';
import { HOVER_ZOOM_DELAY_MS } from './useFloatingPreview';

const anchor = { left: 200, top: 300, right: 272, bottom: 402 };
const WITNESS: PreviewCard = {
  name: 'Eternal Witness',
  pt: '4/3',
  basePT: '2/1',
  annotation: 'Returned Swords',
  counters: [{ id: 1, value: 2, counterType: '+1/+1' }],
  attachedNames: ['Lightning Greaves'],
};

describe('card state on the enlarged card', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lists the annotation, counters and effects over the art, clear of the rules text box', () => {
    render(<CardStateOverlay card={WITNESS} />);
    const overlay = screen.getByTestId('zoom-card-state');
    expect(overlay).toHaveTextContent('Returned Swords');
    expect(overlay).toHaveTextContent('4/3 (+2/+2)');
    expect(overlay).toHaveTextContent('Lightning Greaves');
    expect(overlay.querySelector('[data-counter-list]')).not.toBeNull();
    // Between the name bar (top 11%) and the type line (55%): the text box below is never covered.
    expect(overlay).toHaveClass('top-[11%]', 'max-h-[44%]', 'empty:hidden');
  });

  it('renders no content for a card with no state, so the panel hides', () => {
    render(<CardStateOverlay card={{ name: 'Llanowar Elves', pt: '1/1', basePT: '1/1' }} />);
    expect(screen.getByTestId('zoom-card-state')).toBeEmptyDOMElement();
  });

  it('shows the state on the hover and tap zoom', () => {
    vi.useFakeTimers();
    const store = createCardPreviewStore();
    render(<CardPreviewProvider store={store}><BigCardPreview /></CardPreviewProvider>);
    act(() => store.setHoveredCard(WITNESS, anchor));
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    expect(within(screen.getByTestId('hover-card-zoom')).getByTestId('zoom-card-state')).toHaveTextContent('Lightning Greaves');
  });

  it('lists the state in the Inspect text column', () => {
    const store = createCardPreviewStore();
    render(<CardPreviewProvider store={store}><BigCardPreview /></CardPreviewProvider>);
    act(() => store.openBigPreview(WITNESS));
    const preview = screen.getByTestId('big-card-preview');
    expect(within(preview).getByTestId('big-card-state')).toHaveTextContent('4/3 (+2/+2)');
  });
});
