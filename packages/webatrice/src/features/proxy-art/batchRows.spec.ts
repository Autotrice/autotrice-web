import {
  checkRows, newRow, sameSizeRows, sendableRows, settleSent, splitFolderJunk, unadjustedRows, withoutDone, type BatchRow,
} from './batchRows';
import { FILL_CROP } from './cardCrop';

const file = (name: string, type = 'image/png') => new File(['x'], name, { type });

function row(id: number, cardName: string, pictureKey: string, change: Partial<BatchRow> = {}): BatchRow {
  return { ...newRow(id, file(`${id}.png`), cardName), checked: true, pictureKey, ...change };
}

const checksOf = (rows: BatchRow[]) => [...checkRows(rows)].sort(([a], [b]) => a - b).map(([, { check }]) => check);

describe('splitFolderJunk', () => {
  it('skips what is not an image inside a folder, and keeps files picked by themselves', () => {
    const { files, skipped } = splitFolderJunk([
      { file: file('a.png'), path: 'art/a.png' },
      { file: file('b.webp', 'image/webp'), path: 'art/b.webp' },
      { file: file('deck.txt', 'text/plain'), path: 'art/deck.txt' },
      { file: file('.DS_Store', ''), path: 'art/.DS_Store' },
      { file: file('._a.png'), path: 'art/._a.png' },
      { file: file('notes.txt', 'text/plain'), path: 'notes.txt' },
    ]);
    expect(files.map((each) => each.name)).toEqual(['a.png', 'b.webp', 'notes.txt']);
    expect(skipped).toBe(3);
  });
});

describe('checkRows', () => {
  it('marks the second of the same picture for the same card', () => {
    expect(checksOf([row(1, 'Sol Ring', 'p'), row(2, ' sol  ring', 'p'), row(3, 'Sol Ring', 'p')]))
      .toEqual(['ready', 'duplicate', 'duplicate']);
  });

  it('allows one picture for two cards, and two pictures for one card', () => {
    expect(checksOf([row(1, 'Sol Ring', 'p'), row(2, 'Mana Crypt', 'p'), row(3, 'Sol Ring', 'q')]))
      .toEqual(['ready', 'ready', 'ready']);
  });

  it('never counts a refused or nameless row as the first', () => {
    expect(checksOf([row(1, 'Sol Ring', 'p', { refusal: 'dimensions' }), row(2, ' ', 'p'), row(3, 'Sol Ring', 'p')]))
      .toEqual(['refused', 'no-name', 'ready']);
  });

  it('puts a row that was sent first, wherever it is', () => {
    expect(checksOf([row(1, 'Sol Ring', 'p'), row(2, 'Sol Ring', 'p', { status: 'done' })])).toEqual(['duplicate', 'ready']);
  });
});

describe('adjusting', () => {
  const pixels = { width: 816, height: 1110 };
  const adjusted = { crop: FILL_CROP, image: new Blob(['j']) };
  const wrong = (id: number, change: Partial<BatchRow> = {}) =>
    row(id, `Card ${id}`, `p${id}`, { refusal: 'dimensions', pixels, ...change });

  it('makes a refused row ready, and waits while the picture is made', () => {
    expect(checksOf([wrong(1), wrong(2, { adjusted }), wrong(3, { making: FILL_CROP })])).toEqual(['refused', 'ready', 'checking']);
  });

  it('finds the rows to fit and the ones of the same size', () => {
    const rows = [
      wrong(1), wrong(2, { adjusted }), wrong(3, { making: FILL_CROP }), wrong(4, { refusal: 'unreadable', pixels: null }),
      wrong(5, { adjusted, status: 'done' }), wrong(6, { pixels: { width: 1110, height: 816 } }), row(7, 'Fits', 'p', { pixels }),
    ];
    expect(unadjustedRows(rows).map(({ id }) => id)).toEqual([1, 6]);
    expect(sameSizeRows(rows, rows[0]).map(({ id }) => id)).toEqual([2, 3]);
  });
});

describe('sendableRows', () => {
  it('tells new rows from ones to try again', () => {
    const rows = [
      row(1, 'A', 'a'), row(2, 'B', 'b', { status: 'failed' }), row(3, 'C', 'c', { status: 'not-sent' }),
      row(4, 'D', 'd', { status: 'done' }), row(5, 'E', 'e', { refusal: 'size' }), row(6, 'F', 'f', { checked: false }),
      row(7, 'G', 'g', { status: 'clash' }),
    ];
    expect(sendableRows(rows, 'new')).toEqual([1]);
    expect(sendableRows(rows, 'failed')).toEqual([2, 3]);
  });
});

describe('settleSent', () => {
  const sent = (id: number, cardName: string, artId: string) =>
    row(id, cardName, 'p', { status: 'sent', outcome: { kind: 'ok', id: artId, count: 1, limit: 9 } });
  const listed = [{ id: 'proxy-a', cardName: 'Sol Ring', createdMs: 1 }];

  it('shows an id that is listed under another card only as a clash', () => {
    const rows = settleSent([sent(1, 'sol ring', 'proxy-a'), sent(2, 'Mana Crypt', 'proxy-a')], listed);
    expect(rows.map(({ status, clashWith }) => [status, clashWith])).toEqual([['done', null], ['clash', 'Sol Ring']]);
  });

  it('keeps the ok when the id is not listed or there is no list', () => {
    expect(settleSent([sent(1, 'Mana Crypt', 'proxy-b')], listed)[0].status).toBe('done');
    expect(settleSent([sent(1, 'Mana Crypt', 'proxy-a')], null)[0].status).toBe('done');
  });
});

it('withoutDone clears uploaded rows with their duplicates', () => {
  const rows = [row(1, 'A', 'a', { status: 'done' }), row(2, 'A', 'a'), row(3, 'B', 'b', { status: 'failed' })];
  expect(withoutDone(rows).map(({ id }) => id)).toEqual([3]);
});
