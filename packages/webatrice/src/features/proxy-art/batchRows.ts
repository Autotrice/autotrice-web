import type { ProxyArtItem, UploadProxyArtResult } from '@autotrice/sockatrice';
import { uploadMatchesCard, type SourceFile } from '@app/services';
import type { Size } from '@app/utils';

import type { CardCrop } from './cardCrop';
import { canAdjust, type LocalRefusal, type NameVerdict } from './proxyArtFile';

/**
 * Where a row is in its life. `sent`: the server said ok, and the list hasn't been checked yet. `clash`: the server
 * said ok but keeps the picture under another card. `not-sent`: the run stopped before this row.
 */
export type RowStatus = 'waiting' | 'uploading' | 'sent' | 'done' | 'clash' | 'failed' | 'not-sent';

export interface BatchRow {
  id: number;
  file: File;
  /** False until the picture was read: type, size, pixels, bytes. */
  checked: boolean;
  /** Why the file can't be sent as it is. It stays when the image was adjusted. */
  refusal: LocalRefusal | null;
  /** The file's size in pixels, as it is seen. */
  pixels: Size | null;
  /** The picture made from the file, which is sent in its place. */
  adjusted: { crop: CardCrop; image: Blob } | null;
  /** The crop a picture is being made of now. */
  making: CardCrop | null;
  /** Making the picture failed. */
  adjustFailed: boolean;
  /** The same for two rows only when the bytes to send are the same. */
  pictureKey: string | null;
  previewUrl: string | null;
  cardName: string;
  nameVerdict: NameVerdict;
  nameEdited: boolean;
  status: RowStatus;
  /** What the server said, or why the run stopped before this row. */
  outcome: UploadProxyArtResult | null;
  /** The card the picture is already used for. */
  clashWith: string | null;
}

export type RowCheck = 'checking' | 'refused' | 'no-name' | 'duplicate' | 'ready';

/** Splits off what a folder holds besides images. A file picked by itself stays, to be refused with a reason. */
export function splitFolderJunk(sources: SourceFile[]): { files: File[]; skipped: number } {
  const files = sources
    .filter(({ file, path }) => !path.includes('/') || (file.type.startsWith('image/') && !file.name.startsWith('.')))
    .map(({ file }) => file);
  return { files, skipped: sources.length - files.length };
}

export function newRow(id: number, file: File, cardName: string): BatchRow {
  return {
    id,
    file,
    checked: false,
    refusal: null,
    pixels: null,
    adjusted: null,
    making: null,
    adjustFailed: false,
    pictureKey: null,
    previewUrl: null,
    cardName,
    nameVerdict: 'unknown',
    nameEdited: false,
    status: 'waiting',
    outcome: null,
    clashWith: null,
  };
}

const onServer = (row: BatchRow) => row.status === 'uploading' || row.status === 'sent' || row.status === 'done';

/** The image isn't right as it is, but can be made so; it may have been already. */
export const isAdjustable = (row: BatchRow) =>
  row.checked && row.pixels !== null && canAdjust(row.refusal) && !onServer(row);

/** Adjustable rows nothing was done about yet. */
export const unadjustedRows = (rows: BatchRow[]) => rows.filter((row) => isAdjustable(row) && !row.adjusted && !row.making);

/** The other adjustable rows whose image has the same size in pixels, such as print files with the same bleed edge. */
export function sameSizeRows(rows: BatchRow[], row: BatchRow): BatchRow[] {
  return rows.filter((other) => (
    other.id !== row.id && isAdjustable(other)
    && other.pixels?.width === row.pixels?.width && other.pixels?.height === row.pixels?.height
  ));
}

const sameCard = (a: string, b: string) => uploadMatchesCard(a, b) || uploadMatchesCard(b, a);

/** What stands in the way of sending each row. The same picture for the same card is sent once; the other rows name it. */
export function checkRows(rows: BatchRow[]): Map<number, { check: RowCheck; duplicateOf: number | null }> {
  const checks = new Map<number, { check: RowCheck; duplicateOf: number | null }>();
  const firsts = new Map<string, BatchRow[]>();
  // A row that was sent already comes before one that wasn't, wherever it is in the list.
  for (const row of [...rows.filter(onServer), ...rows.filter((each) => !onServer(each))]) {
    let check: RowCheck = 'ready';
    let duplicateOf: number | null = null;
    if (!row.checked || row.making) {
      check = 'checking';
    } else if (row.refusal && !row.adjusted) {
      check = 'refused';
    } else if (!row.cardName.trim()) {
      check = 'no-name';
    } else if (row.pictureKey) {
      const same = firsts.get(row.pictureKey) ?? [];
      const first = same.find((other) => sameCard(other.cardName, row.cardName));
      if (first) {
        check = 'duplicate';
        duplicateOf = first.id;
      } else {
        firsts.set(row.pictureKey, [...same, row]);
      }
    }
    checks.set(row.id, { check, duplicateOf });
  }
  return checks;
}

/** The rows a run would send, in order: new ones, or the ones that failed or weren't reached. */
export function sendableRows(rows: BatchRow[], which: 'new' | 'failed'): number[] {
  const checks = checkRows(rows);
  return rows
    .filter((row) => (which === 'new' ? row.status === 'waiting' : row.status === 'failed' || row.status === 'not-sent'))
    .filter((row) => checks.get(row.id)?.check === 'ready')
    .map((row) => row.id);
}

/** An answer after which sending more is pointless. */
export function stopsRun(result: UploadProxyArtResult): boolean {
  return result.kind === 'limit-reached' || result.kind === 'unavailable';
}

/**
 * Settles the sent rows against the refreshed list. A server that keeps one card per picture answers ok with the id
 * of the other card, so an id listed only under another card is a clash. Without a list the server's ok stands.
 */
export function settleSent(rows: BatchRow[], listed: ProxyArtItem[] | null): BatchRow[] {
  const namesById = new Map<string, string[]>();
  for (const { id, cardName } of listed ?? []) {
    namesById.set(id, [...(namesById.get(id) ?? []), cardName]);
  }
  return rows.map((row) => {
    if (row.status !== 'sent') {
      return row;
    }
    const names = row.outcome?.kind === 'ok' ? namesById.get(row.outcome.id) ?? [] : [];
    return names.length > 0 && !names.some((name) => sameCard(name, row.cardName))
      ? { ...row, status: 'clash', clashWith: names[0] }
      : { ...row, status: 'done' };
  });
}

/** The rows without the uploaded ones and their duplicates in the batch. */
export function withoutDone(rows: BatchRow[]): BatchRow[] {
  const done = new Set(rows.filter((row) => row.status === 'done').map((row) => row.id));
  const checks = checkRows(rows);
  return rows.filter((row) => !done.has(row.id) && !done.has(checks.get(row.id)?.duplicateOf ?? -1));
}
