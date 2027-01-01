import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';
import type { ListMyProxyArtResult, ProxyArtItem, UploadProxyArtResult, WebClient } from '@autotrice/sockatrice';

import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import { findCardName } from '../../services/cards/catalog';

import { FILL_CROP, zoomCrop } from './cardCrop';
import { ProxyArtContent } from './ProxyArt';
import { renderProxyArt } from './renderProxyArt';

vi.mock('../../services/cards/catalog', async (original) => ({
  ...await original<typeof import('../../services/cards/catalog')>(),
  findCardName: vi.fn(),
}));

// jsdom has no canvas.
vi.mock('./renderProxyArt', () => ({ renderProxyArt: vi.fn() }));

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
    vi.mocked(renderProxyArt).mockReset().mockImplementation(async (file) => new Blob(['jpeg of ', file], { type: 'image/jpeg' }));
    let url = 0;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${++url}`), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('explains how custom proxies work, unfolded for a player without uploads', async () => {
    const { unmount } = setup(list([]));
    await waitFor(() => expect(screen.getByTestId('proxy-art-help')).toHaveAttribute('open'));
    unmount();

    setup();
    await screen.findByText('Sol Ring');
    expect(screen.getByTestId('proxy-art-help')).not.toHaveAttribute('open');
    expect(screen.getByText('ProxyArt.help.title')).toBeInTheDocument();
  });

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
    await pickAndUpload(png('a.gif', 'g', 'image/gif'), big, png('broken.png'), png('small.png'), png('good.png'));
    await waitFor(() => expect(sentNames(session)).toEqual(['good']));
    expect(row('a.gif').getByText('ProxyArt.refusal.type')).toBeInTheDocument();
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

  describe('adjusting', () => {
    const PRINT = { width: 816, height: 1110 };
    const sentBytes = (session: ReturnType<typeof setup>['session']) =>
      vi.mocked(session.uploadProxyArt).mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes));
    const adjustButton = (file: string) => row(file).getByRole('button', { name: 'ProxyArt.adjustFor' });
    const dialogButton = (key: string) =>
      within(screen.getByRole('dialog')).getByRole('button', { name: `ProxyArt.editor.${key}` });
    const frame = () => screen.getByTestId('proxy-art-frame');

    async function openEditor(file: string) {
      const button = await row(file).findByRole('button', { name: 'ProxyArt.adjustFor' });
      button.focus();
      fireEvent.click(button);
      await screen.findByRole('dialog');
    }

    /** Pictures that wait for the test to finish them. */
    function heldPictures() {
      const made: { done: () => void; fail: () => void }[] = [];
      vi.mocked(renderProxyArt).mockImplementation((file) => new Promise((resolve, reject) => {
        made.push({ done: () => resolve(new Blob(['jpeg of ', file])), fail: () => reject(new Error('no')) });
      }));
      return made;
    }

    beforeEach(() => stubBitmap(PRINT.width, PRINT.height));

    it('names a wrong size image, adjusts it and uploads the result', async () => {
      const { session } = setup();
      pick(png('mana-crypt.png', 'original'));
      expect(await row('mana-crypt.png').findByText('ProxyArt.refusal.dimensions')).toBeInTheDocument();
      expect(row('mana-crypt.png').getByRole('textbox')).toHaveValue('mana crypt');
      expect(uploadButton()).toHaveAttribute('aria-disabled', 'true');

      await openEditor('mana-crypt.png');
      expect(frame()).toHaveFocus();
      fireEvent.click(dialogButton('apply'));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await row('mana-crypt.png').findByText('ProxyArt.row.adjusted')).toBeInTheDocument();
      const again = row('mana-crypt.png').getByRole('button', { name: 'ProxyArt.adjustAgainFor' });
      expect(again).toHaveFocus();
      expect(renderProxyArt).toHaveBeenCalledWith(expect.any(File), FILL_CROP);

      fireEvent.click(uploadButton());
      await waitFor(() => expect(sentBytes(session)).toEqual(['jpeg of original']));
      expect(await row('mana-crypt.png').findByText('ProxyArt.outcome.ok')).toBeInTheDocument();
      expect(row('mana-crypt.png').queryByRole('button', { name: 'ProxyArt.adjustAgainFor' })).toBeNull();
    });

    it('offers it for a WebP and for a file over 2 MB with the right pixels, and sends exact files untouched', async () => {
      stubBitmap(745, 1040);
      const { session } = setup();
      const heavy = png('heavy.png');
      Object.defineProperty(heavy, 'size', { value: 3 * 1024 * 1024 });
      pick(png('a.webp', 'w', 'image/webp'), heavy, png('exact.png'));
      expect(await row('a.webp').findByText('ProxyArt.refusal.webp')).toBeInTheDocument();
      expect(await row('heavy.png').findByText('ProxyArt.refusal.size')).toBeInTheDocument();
      expect(await row('exact.png').findByText('ProxyArt.row.ready')).toBeInTheDocument();
      expect(row('exact.png').queryByRole('button', { name: 'ProxyArt.adjustFor' })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.adjustAll' }));
      await waitFor(() => expect(screen.getAllByText('ProxyArt.row.adjusted')).toHaveLength(2));
      fireEvent.click(uploadButton());
      await waitFor(() => expect(sentBytes(session)).toEqual(['jpeg of w', 'jpeg of heavy.png', 'exact.png']));
    });

    it('refuses an image that is too large to adjust', async () => {
      stubBitmap(10_000, 10_000);
      setup();
      pick(png('huge.png'));
      expect(await row('huge.png').findByText('ProxyArt.refusal.tooBig')).toBeInTheDocument();
      expect(row('huge.png').queryByRole('button', { name: 'ProxyArt.adjustFor' })).toBeNull();
    });

    it('fits all at once, a few at a time, and finds duplicates among the results', async () => {
      const made = heldPictures();
      setup();
      pick(png('sol ring.png', 's'), png('Sol_Ring.png', 's'), png('three.png'), png('four.png'));
      await waitFor(() => expect(screen.getAllByText('ProxyArt.refusal.dimensions')).toHaveLength(4));
      fireEvent.click(screen.getByRole('button', { name: 'ProxyArt.adjustAll' }));
      expect(screen.queryByRole('button', { name: 'ProxyArt.adjustAll' })).toBeNull();
      await waitFor(() => expect(made).toHaveLength(3));
      expect(uploadButton()).toHaveAttribute('aria-disabled', 'true');
      await act(async () => made.forEach(({ done }) => done()));
      await waitFor(() => expect(made).toHaveLength(4));
      await act(async () => made[3].done());
      expect(await row('Sol_Ring.png').findByText('ProxyArt.row.duplicate')).toBeInTheDocument();
      expect(row('four.png').getByText('ProxyArt.row.ready')).toBeInTheDocument();
    });

    it('uses the crop for the other images of the same size when asked', async () => {
      setup();
      vi.mocked(createImageBitmap).mockImplementation((async (source: File) => (
        { ...(source.name === 'other.png' ? { width: 500, height: 500 } : PRINT), close: vi.fn() }
      )) as unknown as typeof createImageBitmap);
      pick(png('one.png'), png('two.png'), png('other.png'));
      await waitFor(() => expect(screen.getAllByText('ProxyArt.refusal.dimensions')).toHaveLength(3));
      await openEditor('one.png');
      fireEvent.keyDown(frame(), { key: '+' });
      fireEvent.click(screen.getByRole('checkbox', { name: 'ProxyArt.editor.sameSize' }));
      fireEvent.click(dialogButton('apply'));
      await waitFor(() => expect(screen.getAllByText('ProxyArt.row.adjusted')).toHaveLength(2));
      const crop = zoomCrop(PRINT, FILL_CROP, 1.1);
      expect(vi.mocked(renderProxyArt).mock.calls.map(([file, used]) => [(file as File).name, used]))
        .toEqual([['one.png', crop], ['two.png', crop]]);
      expect(adjustButton('other.png')).toBeInTheDocument();
    });

    it('goes back to the original', async () => {
      setup();
      pick(png('one.png'));
      await openEditor('one.png');
      fireEvent.click(dialogButton('apply'));
      const original = await row('one.png').findByRole('button', { name: 'ProxyArt.useOriginalFor' });
      const preview = () => screen.getByRole('listitem', { name: 'one.png' }).querySelector('img')?.getAttribute('src');
      const adjustedUrl = preview();
      fireEvent.click(original);
      expect(row('one.png').getByText('ProxyArt.refusal.dimensions')).toBeInTheDocument();
      expect(screen.getByRole('listitem', { name: 'one.png' })).toHaveFocus();
      expect(preview()).not.toBe(adjustedUrl);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(adjustedUrl);
      expect(uploadButton()).toHaveAttribute('aria-disabled', 'true');
    });

    it.each([
      ['Cancel', () => fireEvent.click(dialogButton('cancel'))],
      ['Escape', () => fireEvent.keyDown(frame(), { key: 'Escape' })],
    ])('%s changes nothing and gives the focus back', async (_, close) => {
      setup();
      pick(png('one.png'));
      await openEditor('one.png');
      fireEvent.keyDown(frame(), { key: '+' });
      close();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(renderProxyArt).not.toHaveBeenCalled();
      expect(row('one.png').getByText('ProxyArt.refusal.dimensions')).toBeInTheDocument();
      expect(adjustButton('one.png')).toHaveFocus();
    });

    it('moves and zooms with the keyboard, the wheel, the slider and a drag', async () => {
      setup();
      pick(png('one.png'));
      await openEditor('one.png');
      const applied = () => vi.mocked(renderProxyArt).mock.calls[0][1];
      const zoom = () => screen.getByRole('slider').getAttribute('aria-valuetext');
      vi.spyOn(frame(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 140));
      fireEvent.change(screen.getByRole('slider'), { target: { value: '100' } });
      expect(zoom()).toBe('283%');
      fireEvent.wheel(frame(), { deltaY: -100, clientX: 50, clientY: 70 });
      expect(zoom()).toBe('329%');
      fireEvent.keyDown(frame(), { key: '-' });
      expect(zoom()).toBe('299%');
      fireEvent.click(dialogButton('fill'));
      expect(zoom()).toBe('100%');
      fireEvent.click(dialogButton('whole'));
      expect(zoom()).not.toBe('100%');
      fireEvent.click(dialogButton('reset'));
      fireEvent.change(screen.getByRole('slider'), { target: { value: '100' } });
      fireEvent.keyDown(frame(), { key: 'ArrowRight' });
      fireEvent.keyDown(frame(), { key: 'ArrowUp', shiftKey: true });
      fireEvent.pointerDown(frame(), { pointerId: 1, button: 0, clientX: 50, clientY: 50 });
      fireEvent.pointerMove(frame(), { pointerId: 1, clientX: 60, clientY: 50 });
      fireEvent.pointerUp(frame(), { pointerId: 1 });
      fireEvent.pointerMove(frame(), { pointerId: 1, clientX: 90, clientY: 90 });
      fireEvent.click(dialogButton('apply'));
      await waitFor(() => expect(renderProxyArt).toHaveBeenCalled());
      const cardWidth = 1110 * (745 / 1040) / 816 / Math.sqrt(8);
      expect(applied().x).toBeCloseTo(0.5 - 0.11 * cardWidth);
      expect(applied().y).toBeCloseTo(0.5 + 0.1 / Math.sqrt(8));
    });

    it('does not bring a removed row back', async () => {
      const made = heldPictures();
      setup();
      pick(png('one.png'));
      await openEditor('one.png');
      fireEvent.click(dialogButton('apply'));
      await waitFor(() => expect(made).toHaveLength(1));
      fireEvent.click(row('one.png').getByRole('button', { name: 'ProxyArt.remove' }));
      const urls = vi.mocked(URL.createObjectURL).mock.calls.length;
      await act(async () => made[0].done());
      expect(screen.queryByRole('listitem', { name: 'one.png' })).toBeNull();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(urls);
    });

    it('says so when the picture could not be made, and can be tried again', async () => {
      const made = heldPictures();
      setup();
      pick(png('one.png'));
      await openEditor('one.png');
      fireEvent.click(dialogButton('apply'));
      await waitFor(() => expect(made).toHaveLength(1));
      await act(async () => made[0].fail());
      expect(await row('one.png').findByText('ProxyArt.row.adjustFailed')).toBeInTheDocument();
      expect(adjustButton('one.png')).toHaveAttribute('aria-disabled', 'false');
    });

    it('is locked while a run uploads', async () => {
      const { session } = setup();
      const answers = heldUploads(session);
      vi.mocked(createImageBitmap).mockImplementation((async (source: File) => (
        { ...(source.name === 'exact.png' ? { width: 745, height: 1040 } : PRINT), close: vi.fn() }
      )) as unknown as typeof createImageBitmap);
      await pickAndUpload(png('exact.png'), png('wrong.png'));
      await waitFor(() => expect(answers).toHaveLength(1));
      expect(screen.queryByRole('button', { name: 'ProxyArt.adjustAll' })).toBeNull();
      expect(adjustButton('wrong.png')).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(adjustButton('wrong.png'));
      expect(screen.queryByRole('dialog')).toBeNull();
      await act(async () => answers[0](ok('proxy-1')));
      await waitFor(() => expect(adjustButton('wrong.png')).toHaveAttribute('aria-disabled', 'false'));
    });
  });
});
