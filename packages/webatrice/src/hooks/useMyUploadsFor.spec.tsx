import { screen } from '@testing-library/react';

import { proxyArtSnapshot, requestProxyArt, resetProxyArtForTests } from '@app/services';

import { connectedState, createMockWebClient, disconnectedState, proxyArtState, renderWithProviders } from '../__test-utils__';
import { useProxyArtFetcherSync } from './useArtPacks';
import { useMyUploadsFor } from './useMyUploadsFor';

const ID = 'proxy-0123456789abcdef0123456789abcdef';

function Uploads({ cardName }: { cardName: string | undefined }) {
  useProxyArtFetcherSync();
  return <output>{useMyUploadsFor(cardName).map((upload) => upload.id).join()}</output>;
}

function client() {
  const webClient = createMockWebClient();
  vi.mocked(webClient.request.session.listMyProxyArt).mockResolvedValue({
    kind: 'ok',
    limit: 500,
    items: [
      { id: ID, cardName: 'sol ring', createdMs: 1 },
      { id: 'proxy-ffffffffffffffffffffffffffffffff', cardName: 'Arcane Signet', createdMs: 2 },
    ],
  });
  return webClient;
}

describe('uploads through the session', () => {
  beforeEach(() => resetProxyArtForTests());
  afterEach(() => resetProxyArtForTests());

  it('lists the uploads named for the card, again after it was closed', async () => {
    const webClient = client();
    const { rerender } = renderWithProviders(<Uploads cardName="Sol Ring" />, { webClient, preloadedState: proxyArtState });
    expect(await screen.findByText(ID)).toBeInTheDocument();
    rerender(<Uploads cardName={undefined} />);
    expect(screen.queryByText(ID)).toBeNull();
    rerender(<Uploads cardName="Sol Ring" />);
    expect(await screen.findByText(ID)).toBeInTheDocument();
    expect(webClient.request.session.listMyProxyArt).toHaveBeenCalledTimes(2);
  });

  it.each([['a server without proxy art', connectedState], ['no session', {
    ...disconnectedState, server: { ...disconnectedState.server!, info: proxyArtState.server!.info },
  }]])('asks for nothing with %s', (_case, preloadedState) => {
    const webClient = client();
    renderWithProviders(<Uploads cardName="Sol Ring" />, { webClient, preloadedState });
    requestProxyArt(ID);
    expect(webClient.request.session.listMyProxyArt).not.toHaveBeenCalled();
    expect(webClient.request.session.getProxyArt).not.toHaveBeenCalled();
    expect(proxyArtSnapshot().size).toBe(0);
  });

  it('fetches an upload drawn before the session was ready', () => {
    const webClient = client();
    requestProxyArt(ID);
    renderWithProviders(<Uploads cardName={undefined} />, { webClient, preloadedState: proxyArtState });
    expect(webClient.request.session.getProxyArt).toHaveBeenCalledExactlyOnceWith(ID);
  });
});
