import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { rememberNameImage, resetNameImagesForTests } from '../../../../services';
import { CardPreviewProvider, createCardPreviewStore } from '../ui/CardPreviewContext';
import CardPreviewPane from './CardPreviewPane';

const popup = vi.hoisted(() => ({ lastCard: undefined as unknown }));

vi.mock('../CardPreviewPopup/useCardPreviewPopup', () => ({
  useCardPreviewPopup: (card: unknown) => {
    popup.lastCard = card;
    return { isOpen: false, toggle: vi.fn() };
  },
}));

afterEach(() => resetNameImagesForTests());

const ID = '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
// Each detail fetch is memoized for the session by Scryfall id, so specs that stub
// different printings must not share one.
const LIVE_PT_ID = '1f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const PRINTED_PT_ID = '2f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function hover(card: { name: string; scryfallId?: string; generated?: boolean; pt?: string }) {
  const store = createCardPreviewStore();
  const { container } = render(
    <CardPreviewProvider store={store}>
      <CardPreviewPane />
    </CardPreviewProvider>,
  );
  act(() => store.setHoveredCard(card));
  return container.querySelector('img[src*="scryfall"]')?.getAttribute('src');
}

describe('CardPreviewPane', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('previews the hovered printing by Scryfall id', () => {
    expect(hover({ name: 'Rhino, Warrior Token', scryfallId: ID }))
      .toBe(`https://cards.scryfall.io/png/front/${ID[0]}/${ID[1]}/${ID}.png`);
  });

  it('sends the popped-out window a generated token as generated, with its P/T', () => {
    hover({ name: 'Treasure Token', generated: true, pt: '1/1' });
    expect(popup.lastCard).toMatchObject({ name: 'Treasure Token', generated: true, pt: '1/1' });
  });

  it('previews a name-only card by its exact name once the name has a printing id', () => {
    rememberNameImage('Rhino, Warrior Token', ID);
    expect(hover({ name: 'Rhino, Warrior Token' }))
      .toBe(`https://cards.scryfall.io/png/front/${ID[0]}/${ID[1]}/${ID}.png`);
  });

  it('is a labelled region offering the desktop Image, Description and Both views', () => {
    render(
      <CardPreviewProvider store={createCardPreviewStore()}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    expect(screen.getByRole('region', { name: 'CardPreviewPane.label' })).toBeInTheDocument();
    const modes = screen.getByRole('radiogroup', { name: 'CardPreviewPane.modes' });
    expect(within(modes).getByRole('radio', { name: 'CardPreviewPane.modeImage' })).toBeChecked();
    fireEvent.click(within(modes).getByRole('radio', { name: 'CardPreviewPane.modeBoth' }));
    expect(within(modes).getByRole('radio', { name: 'CardPreviewPane.modeBoth' })).toBeChecked();
    expect(window.localStorage.getItem('webatrice.cardPreviewMode')).toBe('both');
    expect(screen.getAllByText('CardPreviewPane.hoverToPreview').length).toBeGreaterThan(0);
  });

  it('hides and shows the card info, remembering the choice', () => {
    window.localStorage.removeItem('webatrice.cardPreviewHidden');
    render(
      <CardPreviewProvider store={createCardPreviewStore()}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'CardPreviewPane.hide' }));
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByText('CardPreviewPane.hoverToPreview')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('webatrice.cardPreviewHidden')).toBe('1');
    const show = screen.getByRole('button', { name: 'CardPreviewPane.show' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(show);
    expect(screen.getByRole('radiogroup', { name: 'CardPreviewPane.modes' })).toBeInTheDocument();
    window.localStorage.removeItem('webatrice.cardPreviewHidden');
    window.localStorage.removeItem('webatrice.cardPreviewMode');
  });

  it('offers a Flip button for dual-faced cards and swaps both image and text between faces', async () => {
    const dfc = {
      id: ID,
      name: 'Delver of Secrets // Insectile Aberration',
      layout: 'transform',
      card_faces: [
        {
          name: 'Delver of Secrets',
          type_line: 'Creature â€” Human Wizard',
          oracle_text: 'At the beginning of your upkeep, look at the top card of your library.',
          power: '1',
          toughness: '1',
          image_uris: { png: 'https://cards.scryfall.io/png/front/delver.png' },
        },
        {
          name: 'Insectile Aberration',
          type_line: 'Creature â€” Human Insect',
          oracle_text: 'Flying',
          power: '3',
          toughness: '2',
          image_uris: { png: 'https://cards.scryfall.io/png/back/delver.png' },
        },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => dfc })));

    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Delver of Secrets', scryfallId: ID }));

    // In default Image mode, the Flip button appears once detail resolves.
    const flipButton = await screen.findByRole('button', { name: 'CardPreviewPane.flipTo' });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cards.scryfall.io/png/front/delver.png');

    // Switch to Both mode so we verify both art and face text flip together.
    fireEvent.click(screen.getByRole('radio', { name: 'CardPreviewPane.modeBoth' }));
    expect(screen.getByText('Delver of Secrets')).toBeInTheDocument();

    fireEvent.click(flipButton);
    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cards.scryfall.io/png/back/delver.png');
    });
    expect(screen.getByText('Insectile Aberration')).toBeInTheDocument();
    expect(screen.getByText('Flying')).toBeInTheDocument();

    // Clicking Flip again returns to the front face.
    fireEvent.click(screen.getByRole('button', { name: 'CardPreviewPane.flipTo' }));
    await waitFor(() => {
      expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cards.scryfall.io/png/front/delver.png');
    });
    expect(screen.getByText('Delver of Secrets')).toBeInTheDocument();
  });

  it('un-hides the pane and shows the card when showCardInfo fires for a hidden pane (#381)', () => {
    window.localStorage.setItem('webatrice.cardPreviewHidden', '1');
    const store = createCardPreviewStore();
    const card = { name: 'Sol Ring', scryfallId: ID };
    store.setHoveredCard(card);
    store.showCardInfo(card);

    const { container } = render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );

    expect(container.querySelector('img[src*="scryfall"]')).not.toBeNull();
    expect(screen.queryByTitle('CardPreviewPane.backTo')).not.toBeInTheDocument();
  });

  it('shows the hovered card effects under its counters, and none for a plain card', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({
      name: 'Grizzly Bears',
      eotBuffs: '+2/+2, trample',
      copyOf: 'Grizzly Bears',
      prepared: true,
    }));
    const list = container.querySelector('[data-effect-list]') as HTMLElement;
    expect(list).not.toBeNull();
    expect([...list.querySelectorAll('[data-effect]')].map((el) => el.getAttribute('data-effect')))
      .toEqual(['eot-buffs', 'copy-of', 'prepared']);
    expect(list).toHaveTextContent('+2/+2, trample');
    expect(list).toHaveTextContent('Grizzly Bears');

    act(() => store.setHoveredCard({ name: 'Grizzly Bears' }));
    expect(container.querySelector('[data-effect-list]')).toBeNull();
  });

  it('marks a hovered token copy as a token, after its copy-of row (#1765)', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Grizzly Bears', copyOf: 'Grizzly Bears', token: true }));
    const list = container.querySelector('[data-effect-list]') as HTMLElement;
    expect([...list.querySelectorAll('[data-effect]')].map((el) => el.getAttribute('data-effect')))
      .toEqual(['copy-of', 'token']);
    expect(list.querySelector('[data-effect="token"]')).toHaveTextContent('CardPreviewPane.effectToken');
  });

  it('shows the hovered card\'s attachments under its effects', () => {
    const store = createCardPreviewStore();
    const { container } = render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({
      name: 'Host',
      attachedNames: ['Aura', 'Equipment'],
      attachedToName: 'Bear',
    }));
    const list = container.querySelector('[data-effect-list]') as HTMLElement;
    expect(list).not.toBeNull();
    expect([...list.querySelectorAll('[data-effect]')].map((el) => el.getAttribute('data-effect')))
      .toEqual(['attached', 'attached-to']);
    expect(list).toHaveTextContent(/CardPreviewPane\.effectAttached\s*Aura, Equipment/);
    expect(list).toHaveTextContent(/CardPreviewPane\.effectAttachedTo\s*Bear/);
  });

  it('shows the hovered card\'s live P/T over the printing\'s', async () => {
    window.localStorage.setItem('webatrice.cardPreviewMode', 'text');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ name: 'Grizzly Bears', type_line: 'Creature â€” Bear', power: '2', toughness: '2' }),
    })));
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Grizzly Bears', scryfallId: LIVE_PT_ID, pt: '5/5' }));
    expect(await screen.findByText('5/5')).toBeInTheDocument();
    expect(screen.queryByText('2/2')).not.toBeInTheDocument();
  });

  it('falls back to the printing\'s P/T when the card has no server P/T', async () => {
    window.localStorage.setItem('webatrice.cardPreviewMode', 'text');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ name: 'Grizzly Bears', type_line: 'Creature â€” Bear', power: '2', toughness: '2' }),
    })));
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Grizzly Bears', scryfallId: PRINTED_PT_ID }));
    expect(await screen.findByText('2/2')).toBeInTheDocument();
  });

  it('keeps showing the annotation in text mode', () => {
    window.localStorage.setItem('webatrice.cardPreviewMode', 'text');
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <CardPreviewPane />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Grizzly Bears', annotation: 'token' }));
    expect(screen.getByText('token')).toBeInTheDocument();
  });
});
