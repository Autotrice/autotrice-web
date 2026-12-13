import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WebClientContext } from '@cockatrice/datatrice/react';
import type { ListMyProxyArtResult, UploadProxyArtResult, WebClient } from '@cockatrice/sockatrice';

import { createMockWebClient } from '../../__test-utils__/mockWebClient';

import { ProxyArtContent } from './ProxyArt';

const listed: ListMyProxyArtResult = {
  kind: 'ok',
  limit: 500,
  items: [{ id: 'proxy-a', cardName: 'Sol Ring', createdMs: 1 }],
};

function stubBitmap(width: number, height: number) {
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width, height, close: vi.fn() })));
}

function setup(upload: UploadProxyArtResult = { kind: 'ok', id: 'proxy-b', count: 2, limit: 500 }) {
  const client = createMockWebClient();
  vi.mocked(client.request.session.listMyProxyArt).mockResolvedValue(listed);
  vi.mocked(client.request.session.getProxyArt).mockResolvedValue({ kind: 'ok', id: 'proxy-a', jpeg: new Uint8Array([1]) });
  vi.mocked(client.request.session.uploadProxyArt).mockResolvedValue(upload);
  render(
    <WebClientContext.Provider value={client as unknown as WebClient}>
      <ProxyArtContent />
    </WebClientContext.Provider>,
  );
  return client;
}

function pick(name = 'sol-ring.png', type = 'image/png') {
  const file = new File([new Uint8Array([137, 80, 78, 71])], name, { type });
  fireEvent.change(screen.getByLabelText('ProxyArt.file'), { target: { files: [file] } });
  return file;
}

describe('ProxyArt', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists the uploads with a delete button each', async () => {
    const client = setup();
    expect(await screen.findByText('Sol Ring')).toBeInTheDocument();
    expect(screen.getByTestId('proxy-art-count')).toHaveTextContent('ProxyArt.count');
    fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.delete' }));
    await waitFor(() => expect(client.request.session.deleteProxyArt).toHaveBeenCalledWith('proxy-a'));
    await waitFor(() => expect(screen.queryByText('Sol Ring')).toBeNull());
  });

  it('uploads a 745x1040 image under the suggested card name', async () => {
    stubBitmap(745, 1040);
    const client = setup();
    pick();
    const upload = screen.getByRole('button', { name: 'ProxyArt.upload' });
    await waitFor(() => expect(upload).toBeEnabled());
    expect(screen.getByRole('textbox', { name: 'ProxyArt.cardName' })).toHaveValue('sol ring');
    fireEvent.click(upload);
    await waitFor(() => expect(client.request.session.uploadProxyArt).toHaveBeenCalled());
    expect(vi.mocked(client.request.session.uploadProxyArt).mock.calls[0][0]).toBe('sol ring');
    expect(await screen.findByText('ProxyArt.outcome.ok')).toHaveAttribute('role', 'status');
  });

  it('refuses the wrong size before sending anything', async () => {
    stubBitmap(800, 1100);
    const client = setup();
    pick();
    expect(await screen.findByText('ProxyArt.refusal.dimensions')).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('button', { name: 'ProxyArt.upload' })).toBeDisabled();
    expect(client.request.session.uploadProxyArt).not.toHaveBeenCalled();
  });

  it('refuses a type the server does not take', async () => {
    stubBitmap(745, 1040);
    setup();
    pick('art.webp', 'image/webp');
    expect(await screen.findByText('ProxyArt.refusal.type')).toBeInTheDocument();
  });

  it('shows the server refusal when the cap is reached', async () => {
    stubBitmap(745, 1040);
    setup({ kind: 'limit-reached', limit: 500 });
    pick();
    const upload = screen.getByRole('button', { name: 'ProxyArt.upload' });
    await waitFor(() => expect(upload).toBeEnabled());
    fireEvent.click(upload);
    expect(await screen.findByText('ProxyArt.outcome.limitReached')).toHaveAttribute('role', 'alert');
  });
});
