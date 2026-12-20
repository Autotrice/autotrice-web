import { act, render, screen, waitFor } from '@testing-library/react';

import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import { lookupCardsCached } from '../../../../../services/cards/catalog/lookup';
import PreviewCardImage from './PreviewCardImage';

vi.mock('../../../../../services/cards/catalog/lookup', () => ({
  lookupCardsCached: vi.fn(async (names: string[]) =>
    new Map(names.map((name) => [name, { found: true, source: 'dexie', name, printings: [], landscape: name === 'Invasion of Tarkir' }]))),
}));

const sideways = () => document.querySelector('[data-sideways]');

describe('PreviewCardImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    settingsStore.reset();
  });

  it('turns a sideways-layout card a quarter so it reads upright', async () => {
    render(<PreviewCardImage src="battle.jpg" name="Invasion of Tarkir" />);
    await waitFor(() => expect(sideways()).not.toBeNull());
    expect(sideways()).toHaveStyle({ aspectRatio: '7 / 5' });
    expect(sideways()!.querySelector('img')).toHaveStyle({ transform: 'translate(-50%, -50%) rotate(90deg)' });
  });

  it('lays a foil card\'s finish over the enlarged image, with the image\'s corners', async () => {
    const { container } = render(
      <PreviewCardImage src="bombadil.jpg" name="Tom Bombadil" foil="surge" style={{ borderRadius: 12, height: 300 }} />,
    );
    await waitFor(() => expect(lookupCardsCached).toHaveBeenCalled());
    const box = container.querySelector('[data-foil-preview]');
    expect(box).toHaveStyle({ height: '300px', aspectRatio: '5 / 7' });
    expect(box!.querySelector('img')).toHaveClass('h-full', 'w-full');
    expect(box!.querySelector('.foil-layer')).toHaveAttribute('data-foil', 'surge');
    expect(box!.querySelector('.foil-layer')).toHaveStyle({ borderRadius: '12px' });
  });

  it('lays the foil over a sideways card too, and none over a plain card', async () => {
    const sidewaysFoil = render(<PreviewCardImage src="battle.jpg" name="Invasion of Tarkir" foil="etched" />);
    await waitFor(() => expect(sideways()).not.toBeNull());
    expect(sideways()!.querySelector('.foil-layer')).toHaveAttribute('data-foil', 'etched');
    sidewaysFoil.unmount();
    const plain = render(<PreviewCardImage src="bears.jpg" name="Grizzly Bears" />);
    expect(plain.container.querySelector('.foil-layer')).toBeNull();
  });

  it('keeps the portrait frame for a sideways card when the inspector asks for portrait (#1752)', async () => {
    render(<PreviewCardImage src="battle.jpg" name="Invasion of Tarkir" orientation="portrait" />);
    await act(async () => {});
    expect(sideways()).toBeNull();
    expect(lookupCardsCached).not.toHaveBeenCalled();
    expect(screen.getByRole('presentation')).toHaveStyle({ aspectRatio: '5 / 7' });
  });

  it('leaves a portrait card as it is', async () => {
    render(<PreviewCardImage src="bears.jpg" name="Grizzly Bears" />);
    await waitFor(() => expect(lookupCardsCached).toHaveBeenCalledWith(['Grizzly Bears'], expect.any(AbortSignal)));
    expect(sideways()).toBeNull();
    expect(screen.getByRole('presentation')).toHaveStyle({ aspectRatio: '5 / 7' });
  });

  it('never turns a card with "Auto-Rotate cards with sideways layout" off', async () => {
    const settings = await getSettings();
    await act(async () => {
      settingsStore.setValue(Object.assign(settings, { autoRotateSidewaysLayoutCards: false }));
    });
    render(<PreviewCardImage src="battle.jpg" name="Invasion of Tarkir" />);
    await act(async () => {});
    expect(sideways()).toBeNull();
    expect(lookupCardsCached).not.toHaveBeenCalled();
  });

  it('aborts the abandoned layout lookup when the card changes', () => {
    vi.mocked(lookupCardsCached).mockImplementation(() => new Promise(() => {}));
    const { rerender } = render(<PreviewCardImage src="bears.jpg" name="Grizzly Bears" />);
    const firstSignal = vi.mocked(lookupCardsCached).mock.calls[0]?.[1];

    rerender(<PreviewCardImage src="opt.jpg" name="Opt" />);

    expect(firstSignal).toBeInstanceOf(AbortSignal);
    expect(firstSignal?.aborted).toBe(true);
    expect(lookupCardsCached).toHaveBeenLastCalledWith(['Opt'], expect.any(AbortSignal));
  });
});
