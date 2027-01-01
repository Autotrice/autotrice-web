import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';
import type { ListMyProxyArtResult, ProxyArtItem, UploadProxyArtResult, WebClient } from '@autotrice/sockatrice';

import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import { findCardName } from '../../services/cards/catalog';

import { ProxyArtContent } from './ProxyArt';

vi.mock('../../services/cards/catalog', async (original) => ({
  ...await original<typeof import('../../services/cards/catalog')>(),
  findCardName: vi.fn(),
}));

const solRing: ProxyArtItem = { id: 'proxy-a', cardName: 'Sol Ring', createdMs: 1 };
const list = (items: ProxyArtItem[] = [solRing], limit = 500): ListMyProxyArtResult => ({ kind: 'ok', limit, items });
const ok = (id: string): UploadProxyArtResult => ({ kind: 'ok', id, count: 2, limit: 500 });

function stubBitmap(width: number, height: number) {
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width, height, close: vi.fn() })));
}

function setup(listed = list()) {
  const client = createMockWebClient();
  const session = client.request.session;
  vi.mocked(session.listMyProxyArt).mockResolvedValue(listed);
  vi.mocked(session.getProxyArt).mockResolvedValue({ kind: 'ok', id: 'proxy-a', jpeg: new Uint8Array([1]) });
  vi.mocked(session.uploadProxyArt).mockResolvedValue(ok('proxy-b'));
  const view = render(
    <WebClientContext.Provider value={client as unknown as WebClient}>
      <ProxyArtContent />
    </WebClientContext.Provider>,
  );
  return { session, ...view };
}

/** A PNG whose bytes depend on `picture`. */
const png = (name: string, picture = name, type = 'image/png') => new File([picture], name, { type });

function pick(...files: File[]) {
  fireEvent.change(screen.getByLabelText('ProxyArt.file'), { target: { files } });
}

const row = (file: string) => within(screen.getByRole('listitem', { name: file }));
const uploadButton = () => screen.getByRole('button', { name: 'ProxyArt.upload' });
const status = () => screen.getByTestId('proxy-art-status');

async function pickAndUpload(...files: File[]) {
  pick(...files);
  await waitFor(() => expect(uploadButton()).toHaveAttribute('aria-disabled', 'false'));
  fireEvent.click(uploadButton());
}

/** Uploads that wait for the test to answer them. */
function heldUploads(session: ReturnType<typeof setup>['session']) {
  const answers: ((result: UploadProxyArtResult) => void)[] = [];
  vi.mocked(session.uploadProxyArt).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  return answers;
}

const sentNames = (session: ReturnType<typeof setup>['session']) =>
  vi.mocked(session.uploadProxyArt).mock.calls.map(([name]) => name);

describe('ProxyArt', () => {
  beforeEach(() => {
    stubBitmap(745, 1040);
    vi.mocked(findCardName).mockResolvedValue({ status: 'unknown' });
    let url = 0;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${++url}`), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists the uploads with a delete button each', async () => {
    const { session } = setup();
    expect(await screen.findByText('Sol Ring')).toBeInTheDocument();
    expect(screen.getByTestId('proxy-art-count')).toHaveTextContent('ProxyArt.count');
    fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.delete' }));
    await waitFor(() => expect(session.deleteProxyArt).toHaveBeenCalledWith('proxy-a'));
    await waitFor(() => expect(screen.queryByText('Sol Ring')).toBeNull());
  });

  it('asks for a few thumbnails at a time', async () => {
    const items = Array.from({ length: 10 }, (_, n) => ({ id: `proxy-${n}`, cardName: `Card ${n}`, createdMs: n }));
    const answers: (() => void)[] = [];
    const client = createMockWebClient();
    vi.mocked(client.request.session.listMyProxyArt).mockResolvedValue(list(items));
    vi.mocked(client.request.session.getProxyArt).mockImplementation(() => new Promise((resolve) => {
      answers.push(() => resolve({ kind: 'not-found' }));
    }));
    render(
      <WebClientContext.Provider value={client as unknown as WebClient}><ProxyArtContent /></WebClientContext.Provider>,
    );
    await waitFor(() => expect(answers).toHaveLength(4));
    await act(async () => answers[0]());
    expect(answers).toHaveLength(5);
  });

  it('uploads one image under the suggested card name', async () => {
    const { session } = setup();
    await pickAndUpload(png('mana-crypt.png'));
    expect(await screen.findByText('ProxyArt.outcome.ok')).toBeInTheDocument();
    expect(sentNames(session)).toEqual(['mana crypt']);
    await waitFor(() => expect(status()).toHaveTextContent('ProxyArt.status.allUploaded'));
    fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.clearDone' }));
    expect(screen.queryByRole('listitem', { name: 'mana-crypt.png' })).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('uses the real spelling, warns about an unknown card, and still sends it', async () => {
    vi.mocked(findCardName).mockImplementation(async (name) => (
      name.toLowerCase() === 'mana crypt' ? { status: 'found', name: 'Mana Crypt' } : { status: 'missing' }
    ));
    const { session } = setup();
    pick(png('mana-crypt (1).png'), png('my card.png'));
    await waitFor(() => expect(row('mana-crypt (1).png').getByRole('textbox')).toHaveValue('Mana Crypt'));
    expect(row('mana-crypt (1).png').queryByText('ProxyArt.row.unknownCard')).toBeNull();
    expect(await row('my card.png').findByText('ProxyArt.row.unknownCard')).toBeInTheDocument();

    const name = row('my card.png').getByRole('textbox');
    fireEvent.change(name, { target: { value: 'other card' } });
    expect(row('my card.png').queryByText('ProxyArt.row.unknownCard')).toBeNull();
    fireEvent.blur(name);
    expect(await row('my card.png').findByText('ProxyArt.row.unknownCard')).toBeInTheDocument();
    fireEvent.click(uploadButton());
    await waitFor(() => expect(sentNames(session)).toEqual(['Mana Crypt', 'other card']));
  });

  it('refuses bad files with a reason and sends the others', async () => {
    const { session } = setup();
    vi.mocked(createImageBitmap).mockImplementation((async (source: File) => {
      if (source.name === 'broken.png') {
        throw new Error('no image');
      }
      return { width: source.name === 'small.png' ? 100 : 745, height: 1040, close: vi.fn() };
    }) as unknown as typeof createImageBitmap);
    const big = png('big.png');
    Object.defineProperty(big, 'size', { value: 3 * 1024 * 1024 });
    await pickAndUpload(png('a.webp', 'w', 'image/webp'), big, png('broken.png'), png('small.png'), png('good.png'));
    await waitFor(() => expect(sentNames(session)).toEqual(['good']));
    expect(row('a.webp').getByText('ProxyArt.refusal.type')).toBeInTheDocument();
    expect(row('big.png').getByText('ProxyArt.refusal.size')).toBeInTheDocument();
    expect(row('broken.png').getByText('ProxyArt.refusal.unreadable')).toBeInTheDocument();
    expect(row('small.png').getByText('ProxyArt.refusal.dimensions')).toBeInTheDocument();
  });

  it('shows clashes before sending: duplicates are held back, existing art is only a notice', async () => {
    const { session } = setup();
    await screen.findByText('Sol Ring');
    pick(png('sol ring.png', 'same'), png('Sol_Ring.png', 'same'), png('mana crypt.png', 'same'));
    expect(await row('Sol_Ring.png').findByText('ProxyArt.row.duplicate')).toBeInTheDocument();
    expect(row('sol ring.png').getByText('ProxyArt.row.hasArt')).toBeInTheDocument();
    expect(row('mana crypt.png').queryByText('ProxyArt.row.hasArt')).toBeNull();
    await waitFor(() => expect(uploadButton()).toHaveAttribute('aria-disabled', 'false'));
    fireEvent.click(uploadButton());
    await waitFor(() => expect(sentNames(session)).toEqual(['sol ring', 'mana crypt']));
  });

  it('sends one at a time and refreshes the list once', async () => {
    const { session } = setup();
    const answers = heldUploads(session);
    await pickAndUpload(png('one.png'), png('two.png'), png('three.png'));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(status()).toHaveTextContent('ProxyArt.status.progress');
    await act(async () => answers[0](ok('proxy-1')));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(row('one.png').getByText('ProxyArt.row.sent')).toBeInTheDocument();
    await act(async () => answers[1](ok('proxy-2')));
    await waitFor(() => expect(answers).toHaveLength(3));
    expect(session.listMyProxyArt).toHaveBeenCalledTimes(1);
    await act(async () => answers[2](ok('proxy-3')));
    await waitFor(() => expect(screen.getAllByText('ProxyArt.outcome.ok')).toHaveLength(3));
    expect(session.listMyProxyArt).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed row with its reason and sends it again', async () => {
    const { session } = setup();
    vi.mocked(session.uploadProxyArt).mockResolvedValueOnce({ kind: 'failed' });
    await pickAndUpload(png('one.png'), png('two.png'));
    expect(await row('one.png').findByText('ProxyArt.outcome.failed')).toBeInTheDocument();
    expect(await row('two.png').findByText('ProxyArt.outcome.ok')).toBeInTheDocument();
    fireEvent.click(await row('one.png').findByRole('button', { name: 'ProxyArt.retryFor' }));
    expect(screen.getByRole('listitem', { name: 'one.png' })).toHaveFocus();
    expect(await row('one.png').findByText('ProxyArt.outcome.ok')).toBeInTheDocument();
    expect(sentNames(session)).toEqual(['one', 'two', 'one']);
  });

  it.each([
    [{ kind: 'limit-reached', limit: 500 }, 'ProxyArt.outcome.limitReached'],
    [{ kind: 'unavailable' }, 'ProxyArt.outcome.unavailable'],
  ] as [UploadProxyArtResult, string][])('stops the run at %o and the rows left say so', async (answer, text) => {
    const { session } = setup();
    vi.mocked(session.uploadProxyArt).mockResolvedValueOnce(ok('proxy-1')).mockResolvedValueOnce(answer);
    await pickAndUpload(png('one.png'), png('two.png'), png('three.png'));
    expect(await row('two.png').findByText(text)).toBeInTheDocument();
    expect(await row('three.png').findByText('ProxyArt.row.notSent')).toBeInTheDocument();
    await waitFor(() => expect(status()).toHaveTextContent('ProxyArt.status.someUploaded'));
    expect(session.uploadProxyArt).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.retryFailed' }));
    await waitFor(() => expect(sentNames(session)).toEqual(['one', 'two', 'two', 'three']));
  });

  it('says up front when the batch is larger than the free slots', async () => {
    setup(list([solRing], 2));
    await screen.findByText('Sol Ring');
    pick(png('one.png'));
    await row('one.png').findByText('ProxyArt.row.ready');
    expect(screen.queryByText('ProxyArt.status.overLimit')).toBeNull();
    pick(png('two.png'));
    expect(await screen.findByText('ProxyArt.status.overLimit')).toBeInTheDocument();
  });

  it('stops after the current image and keeps the rest', async () => {
    const { session } = setup();
    const answers = heldUploads(session);
    await pickAndUpload(png('one.png'), png('two.png'));
    await waitFor(() => expect(answers).toHaveLength(1));
    const stop = screen.getByRole('button', { name: 'ProxyArt.stop' });
    stop.focus();
    fireEvent.click(stop);
    await act(async () => answers[0](ok('proxy-1')));
    expect(await row('one.png').findByText('ProxyArt.outcome.ok')).toBeInTheDocument();
    expect(row('two.png').getByText('ProxyArt.row.ready')).toBeInTheDocument();
    expect(session.uploadProxyArt).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(uploadButton()).toHaveFocus());
  });

  it('shows a picture an old server keeps under another card as a clash', async () => {
    const { session } = setup();
    vi.mocked(session.uploadProxyArt).mockResolvedValue(ok('proxy-a'));
    await pickAndUpload(png('mana crypt.png'));
    expect(await screen.findByText('ProxyArt.row.clash')).toBeInTheDocument();
    expect(screen.queryByText('ProxyArt.outcome.ok')).toBeNull();
  });

  it('takes a dropped folder and counts what it skipped', async () => {
    setup();
    const entry = (file: File) => ({
      isFile: true, isDirectory: false, fullPath: `/art/${file.name}`, file: (done: (f: File) => void) => done(file),
    });
    const batches = [[entry(png('one.png')), entry(png('deck.txt', 'd', 'text/plain'))], []];
    const folder = {
      isFile: false, isDirectory: true, fullPath: '/art',
      createReader: () => ({ readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []) }),
    };
    fireEvent.drop(screen.getByTestId('proxy-art'), {
      dataTransfer: { types: ['Files'], items: [{ kind: 'file', webkitGetAsEntry: () => folder }], files: [] },
    });
    expect(await screen.findByRole('listitem', { name: 'one.png' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'deck.txt' })).toBeNull();
    expect(status()).toHaveTextContent('ProxyArt.status.skipped');
  });

  it('moves the focus to the next row when one is removed', async () => {
    setup();
    pick(png('one.png'), png('two.png'));
    await row('one.png').findByText('ProxyArt.row.ready');
    fireEvent.click(row('one.png').getByRole('button', { name: 'ProxyArt.remove' }));
    expect(screen.getByRole('listitem', { name: 'two.png' })).toHaveFocus();
    fireEvent.click(row('two.png').getByRole('button', { name: 'ProxyArt.remove' }));
    expect(screen.getByLabelText('ProxyArt.file')).toHaveFocus();
  });

  it('ends the run and frees the previews when the page is left', async () => {
    const { session, unmount } = setup();
    const answers = heldUploads(session);
    await pickAndUpload(png('one.png'), png('two.png'));
    await waitFor(() => expect(answers).toHaveLength(1));
    const previews = screen.getByTestId('proxy-art').querySelectorAll('form img');
    const urls = Array.from(previews, (image) => image.getAttribute('src'));
    expect(urls).toHaveLength(2);
    unmount();
    await act(async () => answers[0](ok('proxy-1')));
    expect(session.uploadProxyArt).toHaveBeenCalledTimes(1);
    expect(session.listMyProxyArt).toHaveBeenCalledTimes(1);
    urls.forEach((url) => expect(URL.revokeObjectURL).toHaveBeenCalledWith(url));
  });
});
