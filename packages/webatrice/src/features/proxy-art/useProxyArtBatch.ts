import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ProxyArtItem, UploadProxyArtResult } from '@autotrice/sockatrice';
import { useMountedRef } from '@app/hooks';
import type { SourceFile } from '@app/services';

import { findCardName, type CardNameLookup } from '../../services/cards/catalog';
import { createLimiter } from './createLimiter';
import { createPictureKeys } from './pictureKeys';
import {
  checkRows,
  newRow,
  sendableRows,
  settleSent,
  splitFolderJunk,
  stopsRun,
  withoutDone,
  type BatchRow,
} from './proxyArtBatch';
import { localRefusal, matchCardName, readFileFacts, suggestCardName, CARD_NAME_MAX } from './proxyArtFile';

/** Each check decodes a picture, so only a few run together. */
const CHECKS_AT_ONCE = 3;

export interface RunProgress {
  current: number;
  total: number;
  stopping: boolean;
}

export interface RunSummary {
  uploaded: number;
  /** Everything else the run was asked to send. */
  left: number;
}

interface BatchOptions {
  refresh: () => Promise<ProxyArtItem[] | null>;
  upload: (cardName: string, image: Uint8Array) => Promise<UploadProxyArtResult>;
}

/** The pictures picked for upload: reading and naming them, and sending them one after another. */
export function useProxyArtBatch({ refresh, upload }: BatchOptions) {
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [run, setRun] = useState<RunProgress | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  // The run and the checks outlive a render, so they read and write the rows here.
  const latest = useRef<BatchRow[]>([]);
  const running = useRef(false);
  const stopAsked = useRef(false);
  const nextId = useRef(1);
  const mounted = useMountedRef();
  const limitChecks = useRef(createLimiter(CHECKS_AT_ONCE));
  const pictureKey = useRef(createPictureKeys());
  const lookups = useRef(new Map<string, Promise<CardNameLookup>>());

  const update = useCallback((change: (rows: BatchRow[]) => BatchRow[]) => {
    const before = latest.current;
    const after = change(before);
    const kept = new Set(after.map((row) => row.previewUrl));
    for (const { previewUrl } of before) {
      if (previewUrl && !kept.has(previewUrl)) {
        URL.revokeObjectURL(previewUrl);
      }
    }
    latest.current = after;
    setRows(after);
  }, []);

  const patch = useCallback((id: number, change: Partial<BatchRow>) => {
    update((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }, [update]);

  useEffect(() => () => {
    latest.current.forEach(({ previewUrl }) => previewUrl && URL.revokeObjectURL(previewUrl));
    latest.current = [];
  }, []);

  const lookup = useCallback((name: string): Promise<CardNameLookup> => {
    const key = name.trim().toLowerCase();
    const known = lookups.current.get(key);
    if (known) {
      return known;
    }
    const asked = findCardName(name).catch((): CardNameLookup => ({ status: 'unknown' }));
    lookups.current.set(key, asked);
    void asked.then(({ status }) => status === 'unknown' && lookups.current.delete(key));
    return asked;
  }, []);

  const checkRow = useCallback(async (id: number) => {
    const row = latest.current.find((each) => each.id === id);
    if (!row) {
      return;
    }
    const { file } = row;
    let refusal = localRefusal(await readFileFacts(file));
    let key: string | null = null;
    if (!refusal) {
      try {
        key = await pictureKey.current(file);
      } catch {
        refusal = 'unreadable';
      }
    }
    const named = refusal ? null : await matchCardName(file.name, lookup);
    const now = latest.current.find((each) => each.id === id);
    if (!now || !mounted.current) {
      return;
    }
    patch(id, {
      checked: true,
      refusal,
      pictureKey: key,
      previewUrl: !refusal || refusal === 'dimensions' ? URL.createObjectURL(file) : null,
      ...(named && !now.nameEdited ? { cardName: named.name, nameVerdict: named.verdict } : {}),
    });
  }, [lookup, mounted, patch]);

  const add = useCallback((sources: SourceFile[]) => {
    const { files, skipped: junk } = splitFolderJunk(sources);
    const added = files.map((file) => newRow(nextId.current++, file, suggestCardName(file.name).slice(0, CARD_NAME_MAX)));
    setSkipped(junk);
    setSummary(null);
    update((current) => [...current, ...added]);
    added.forEach(({ id }) => void limitChecks.current(() => checkRow(id)));
  }, [checkRow, update]);

  const rename = useCallback((id: number, cardName: string) => {
    setSummary(null);
    // A new name is a new try, whatever became of the old one.
    patch(id, { cardName, nameEdited: true, nameVerdict: 'unknown', status: 'waiting', outcome: null, clashWith: null });
  }, [patch]);

  /** Looks an edited name up once the player is done typing. */
  const checkName = useCallback(async (id: number) => {
    const row = latest.current.find((each) => each.id === id);
    if (!row?.nameEdited || !row.cardName.trim()) {
      return;
    }
    const found = await lookup(row.cardName);
    const now = latest.current.find((each) => each.id === id);
    if (mounted.current && now && now.cardName === row.cardName) {
      patch(id, { nameVerdict: found.status, ...(found.status === 'found' ? { cardName: found.name } : {}) });
    }
  }, [lookup, mounted, patch]);

  const remove = useCallback((id: number) => {
    update((current) => current.filter((row) => row.id !== id));
  }, [update]);

  const clearDone = useCallback(() => {
    setSummary(null);
    update(withoutDone);
  }, [update]);

  const send = useCallback(async (ids: number[]) => {
    if (running.current || ids.length === 0) {
      return;
    }
    running.current = true;
    stopAsked.current = false;
    setSummary(null);
    setSkipped(0);
    let accepted = false;
    let stoppedBy: UploadProxyArtResult | null = null;

    for (const [index, id] of ids.entries()) {
      if (stopAsked.current) {
        break;
      }
      const row = latest.current.find((each) => each.id === id);
      // The row may have been removed, or become a duplicate, since the run began.
      if (!row || checkRows(latest.current).get(id)?.check !== 'ready') {
        continue;
      }
      setRun({ current: index + 1, total: ids.length, stopping: false });
      patch(id, { status: 'uploading', outcome: null });
      const bytes = await row.file.arrayBuffer().then((buffer) => new Uint8Array(buffer), () => null);
      if (!mounted.current) {
        return;
      }
      if (!bytes) {
        // Moved or changed on disk since it was picked.
        patch(id, { status: 'waiting', refusal: 'unreadable' });
        continue;
      }
      const result = await upload(row.cardName, bytes);
      if (!mounted.current) {
        return;
      }
      accepted ||= result.kind === 'ok';
      patch(id, { status: result.kind === 'ok' ? 'sent' : 'failed', outcome: result });
      if (stopsRun(result)) {
        stoppedBy = result;
        const rest = new Set(ids.slice(index + 1));
        update((current) => current.map((each) => (
          rest.has(each.id) ? { ...each, status: 'not-sent', outcome: result } : each
        )));
        break;
      }
    }

    // Once for the whole run. A reached limit means the list here was out of date.
    if (accepted || stoppedBy?.kind === 'limit-reached') {
      const listed = await refresh();
      if (!mounted.current) {
        return;
      }
      update((current) => settleSent(current, listed));
    }
    const asked = new Set(ids);
    const uploaded = latest.current.filter((row) => asked.has(row.id) && row.status === 'done').length;
    setSummary({ uploaded, left: ids.length - uploaded });
    setRun(null);
    running.current = false;
  }, [mounted, patch, refresh, update, upload]);

  const sendNew = useCallback(() => send(sendableRows(latest.current, 'new')), [send]);
  const retryFailed = useCallback(() => send(sendableRows(latest.current, 'failed')), [send]);
  const retry = useCallback((id: number) => send([id]), [send]);

  const stop = useCallback(() => {
    stopAsked.current = true;
    setRun((current) => current && { ...current, stopping: true });
  }, []);

  const checks = useMemo(() => checkRows(rows), [rows]);

  return {
    rows, checks, skipped, run, summary, add, rename, checkName, remove, clearDone, sendNew, retry, retryFailed, stop,
  };
}
