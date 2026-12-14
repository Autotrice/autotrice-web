import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { WebClient } from '@cockatrice/sockatrice';
import { ServerInfo_User_UserLevelFlag } from '@cockatrice/sockatrice/generated';
import { resetPlaymatArtForTests } from '@app/services';
import { connected31State, createMockWebClient, disconnectedState, renderWithProviders } from '../../__test-utils__';

import PlaymatUploadPanel from './PlaymatUploadPanel';

const ID = 'playmat-0123456789abcdef0123456789abcdef';

function makeServerState(overrides: Partial<NonNullable<typeof connected31State.server>> = {}) {
  return {
    server: {
      ...connected31State.server!,
      info: { ...connected31State.server!.info, supportsPlaymatArt: true },
      user: {
        ...connected31State.server!.user!,
        userLevel: ServerInfo_User_UserLevelFlag.IsRegistered,
      },
      ...overrides,
    },
  };
}

describe('PlaymatUploadPanel', () => {
  beforeEach(() => {
    resetPlaymatArtForTests();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:mat'), revokeObjectURL: vi.fn() }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders nothing outside a Redux provider', () => {
    const { container } = render(<PlaymatUploadPanel onSelect={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows unavailable messages when signed out, unsupported, or guest', () => {
    renderWithProviders(<PlaymatUploadPanel onSelect={vi.fn()} />, {
      preloadedState: disconnectedState,
    });
    expect(screen.getByText('PlaymatUpload.unavailable.signedOut')).toBeInTheDocument();

    renderWithProviders(<PlaymatUploadPanel onSelect={vi.fn()} />, {
      preloadedState: makeServerState({
        info: { ...connected31State.server!.info, supportsPlaymatArt: false },
      }),
    });
    expect(screen.getByText('PlaymatUpload.unavailable.serverUnsupported')).toBeInTheDocument();

    renderWithProviders(<PlaymatUploadPanel onSelect={vi.fn()} />, {
      preloadedState: makeServerState({
        user: { ...connected31State.server!.user!, userLevel: 0 },
      }),
    });
    expect(screen.getByText('PlaymatUpload.unavailable.guest')).toBeInTheDocument();
  });

  it('lists existing uploads, uses one, deletes one, and uploads a file', async () => {
    const webClient = createMockWebClient();
    vi.mocked(webClient.request.session.listMyPlaymatArt).mockResolvedValue({
      kind: 'ok',
      limit: 20,
      items: [{ id: ID, name: 'Sunset', createdMs: 1700000000000 }],
    });
    vi.mocked(webClient.request.session.getPlaymatArt).mockResolvedValue({
      kind: 'ok',
      id: ID,
      jpeg: new Uint8Array([0xff, 0xd8]),
    });
    vi.mocked(webClient.request.session.uploadPlaymatArt).mockResolvedValue({
      kind: 'ok',
      id: 'playmat-fedcba9876543210fedcba9876543210',
      count: 2,
      limit: 20,
    });
    vi.mocked(webClient.request.session.deletePlaymatArt).mockResolvedValue({ kind: 'ok' });

    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }),
      toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' })),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
      tag === 'canvas' ? (canvas as unknown as HTMLCanvasElement) : origCreateElement(tag),
    );
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 450, close: vi.fn() })));

    const onSelect = vi.fn();
    renderWithProviders(<PlaymatUploadPanel onSelect={onSelect} />, {
      webClient: webClient as unknown as WebClient,
      preloadedState: makeServerState(),
    });

    expect(await screen.findByText('Sunset')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'PlaymatUpload.use' }));
    expect(onSelect).toHaveBeenCalledWith({ id: ID, name: 'Sunset' });

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1])], 'lotus_field.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByRole('button', { name: 'PlaymatUpload.uploadAndUse' })).toBeInTheDocument();
    expect(screen.getByLabelText('PlaymatUpload.nameLabel')).toHaveValue('lotus field');

    fireEvent.click(screen.getByRole('button', { name: 'PlaymatUpload.uploadAndUse' }));
    await waitFor(() => expect(webClient.request.session.uploadPlaymatArt)
      .toHaveBeenCalledWith('lotus field', new Uint8Array([0xff, 0xd8])));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({
      id: 'playmat-fedcba9876543210fedcba9876543210',
      name: 'lotus field',
    }));

    fireEvent.click(screen.getByRole('button', { name: 'PlaymatUpload.deleteArt' }));
    await waitFor(() => expect(webClient.request.session.deletePlaymatArt).toHaveBeenCalledWith(ID));
  });
});
