import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import { makeServerState } from '@cockatrice/datatrice/testing';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import ChangeArtDialog from './ChangeArtDialog';
import { changeArtStore } from './changeArtStore';

const loadCardPrintings = vi.fn();
vi.mock('@app/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/services')>()),
  loadCardPrintings: (...args: unknown[]) => loadCardPrintings(...args),
}));

const PRINTINGS = [
  { name: 'Sol Ring', set: 'pack', collectorNumber: '1', scryfallId: 'pack-uuid', imageUri: 'pack.png' },
  { name: 'Sol Ring', set: 'c21', collectorNumber: '263', scryfallId: 'scry-1', imageUri: 'c21.png' },
  { name: 'Sol Ring', set: 'lea', collectorNumber: '270', scryfallId: 'scry-2', imageUri: 'lea.png' },
];

function setup(providerId = 'scry-1') {
  const webClient = createMockWebClient();
  loadCardPrintings.mockResolvedValue({ canonicalName: 'Sol Ring', printings: PRINTINGS, packs: new Map() });
  renderWithProviders(<ChangeArtDialog />, { webClient });
  act(() => changeArtStore.open({ gameId: 3, zone: 'table', cardId: 9, cardName: 'Sol Ring', providerId }));
  return { setCardPrinting: webClient.request.game.setCardPrinting as ReturnType<typeof vi.fn> };
}

afterEach(() => act(() => changeArtStore.close()));

describe('ChangeArtDialog', () => {
  it('is closed until a card is chosen', () => {
    renderWithProviders(<ChangeArtDialog />, { webClient: createMockWebClient() });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists the card\'s printings, art packs first, and marks the current one', async () => {
    setup();
    expect(loadCardPrintings).toHaveBeenCalledWith('Sol Ring', expect.any(AbortSignal));
    const tiles = await screen.findAllByRole('button', { name: /ChangeArtDialog.useNamed/ });
    expect(tiles).toHaveLength(3);
    expect(tiles[1]).toHaveAttribute('aria-pressed', 'true');
    expect(tiles[0]).toHaveAttribute('aria-pressed', 'false');
  });

  it('sends the chosen printing for that card and closes', async () => {
    const { setCardPrinting } = setup();
    const tiles = await screen.findAllByRole('button', { name: /ChangeArtDialog.useNamed/ });
    fireEvent.click(tiles[0]);
    expect(setCardPrinting).toHaveBeenCalledWith(3, { zone: 'table', cardId: 9, providerId: 'pack-uuid' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends nothing when the current printing is chosen again', async () => {
    const { setCardPrinting } = setup();
    const tiles = await screen.findAllByRole('button', { name: /ChangeArtDialog.useNamed/ });
    fireEvent.click(tiles[1]);
    expect(setCardPrinting).not.toHaveBeenCalled();
  });

  it('goes back to the default art with an empty id', async () => {
    const { setCardPrinting } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'ChangeArtDialog.default' }));
    expect(setCardPrinting).toHaveBeenCalledWith(3, { zone: 'table', cardId: 9, providerId: '' });
  });

  it('offers no default button when the card already shows its default art', async () => {
    setup('');
    await screen.findAllByRole('button', { name: /ChangeArtDialog.useNamed/ });
    expect(screen.queryByRole('button', { name: 'ChangeArtDialog.default' })).not.toBeInTheDocument();
  });

  it('says so when the printings can\'t be loaded', async () => {
    const webClient = createMockWebClient();
    loadCardPrintings.mockRejectedValue(new Error('offline'));
    renderWithProviders(<ChangeArtDialog />, { webClient });
    act(() => changeArtStore.open({ gameId: 3, zone: 'hand', cardId: 2, cardName: 'Sol Ring', providerId: '' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ChangeArtDialog.failed');
  });

  describe('your uploads (proxy art)', () => {
    const UPLOAD = 'proxy-0123456789abcdef0123456789abcdef';

    function setupUploads(supportsProxyArt: boolean, providerId = 'scry-1') {
      const webClient = createMockWebClient();
      loadCardPrintings.mockResolvedValue({ canonicalName: 'Sol Ring', printings: PRINTINGS, packs: new Map() });
      vi.mocked(webClient.request.session.listMyProxyArt).mockResolvedValue({
        kind: 'ok',
        limit: 500,
        items: [
          { id: UPLOAD, cardName: 'sol ring', createdMs: 1 },
          { id: 'proxy-ffffffffffffffffffffffffffffffff', cardName: 'Arcane Signet', createdMs: 2 },
        ],
      });
      renderWithProviders(<ChangeArtDialog />, {
        webClient,
        preloadedState: { server: makeServerState({ info: { message: null, name: 'S', version: '1', supportsProxyArt } }) },
      });
      act(() => changeArtStore.open({ gameId: 3, zone: 'table', cardId: 9, cardName: 'Sol Ring', providerId }));
      return webClient;
    }

    it('offers the uploads named for this card first and sends the proxy id', async () => {
      const webClient = setupUploads(true);
      const tiles = await screen.findAllByRole('button', { name: /ChangeArtDialog.useUpload/ });
      expect(tiles).toHaveLength(1);
      fireEvent.click(tiles[0]);
      expect(webClient.request.game.setCardPrinting).toHaveBeenCalledWith(3, { zone: 'table', cardId: 9, providerId: UPLOAD });
    });

    it('marks the upload the card already shows', async () => {
      setupUploads(true, UPLOAD);
      expect(await screen.findByRole('button', { name: /ChangeArtDialog.useUpload/ })).toHaveAttribute('aria-pressed', 'true');
    });

    it('asks for nothing when the server has no proxy art', async () => {
      const webClient = setupUploads(false);
      await screen.findAllByRole('button', { name: /ChangeArtDialog.useNamed/ });
      expect(webClient.request.session.listMyProxyArt).not.toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: /ChangeArtDialog.useUpload/ })).not.toBeInTheDocument();
    });
  });
});
