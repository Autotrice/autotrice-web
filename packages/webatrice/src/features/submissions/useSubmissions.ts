import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import type { SubmissionItem, SubmissionKind, SubmissionStatusFilter } from '@autotrice/sockatrice';
import { useKnownHosts } from '@app/feature-widgets/known-hosts';
import { LoadingState, useUserCapabilities } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { DefaultHosts, getHostPort } from '@app/utils';

export const SUBMISSIONS_PAGE_SIZE = 25;

export type SubmissionsLoadState = 'loading' | 'ready' | 'unavailable' | 'failed';
export type AckState = 'idle' | 'busy' | 'failed' | 'unavailable';

export interface Submissions {
  isConnected: boolean;
  items: SubmissionItem[];
  total: number;
  more: number;
  nextCursor: string | null;
  /** Zero-based page index. */
  page: number;
  pageCount: number;
  loadState: SubmissionsLoadState;
  kind: SubmissionKind;
  status: SubmissionStatusFilter;
  after: string;
  canAck: boolean;
  ackState: AckState;
  setKind: (kind: SubmissionKind) => void;
  setStatus: (status: SubmissionStatusFilter) => void;
  setAfter: (cursor: string) => void;
  goToPage: (page: number) => void;
  refresh: () => void;
  ack: (ids: string[]) => Promise<void>;
}

const VALID_STATUSES = new Set<SubmissionStatusFilter>(['pending', 'handled', 'any']);

function initialKind(searchParams: URLSearchParams, kinds: readonly SubmissionKind[]): SubmissionKind {
  const param = searchParams.get('kind') as SubmissionKind | null;
  return param && kinds.includes(param) ? param : kinds[0];
}

function initialStatus(searchParams: URLSearchParams): SubmissionStatusFilter {
  const param = searchParams.get('status') as SubmissionStatusFilter | null;
  return param && VALID_STATUSES.has(param) ? param : 'pending';
}

/** One list page: supports authenticated and public pre-auth queries plus keyset cursor filtering (`after`). */
export function useSubmissions(kinds: readonly SubmissionKind[]): Submissions {
  const webClient = useWebClient();
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  const { isModerator, isAdmin } = useUserCapabilities();
  const knownHosts = useKnownHosts();
  const [searchParams, setSearchParams] = useSearchParams();
  const [kind, setKindState] = useState<SubmissionKind>(() => initialKind(searchParams, kinds));
  const [status, setStatusState] = useState<SubmissionStatusFilter>(() => initialStatus(searchParams));
  const [after, setAfterState] = useState<string>(() => searchParams.get('after')?.trim() ?? '');
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [items, setItems] = useState<SubmissionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<SubmissionsLoadState>('loading');
  const [ackState, setAckState] = useState<AckState>('idle');
  const latest = useRef(0);

  const hostsLoading = knownHosts.status === LoadingState.LOADING;
  const selectedHost = knownHosts.value?.selectedHost ?? (!hostsLoading ? DefaultHosts[0] : undefined);
  const publicEndpoint = selectedHost ? getHostPort(selectedHost) : undefined;
  const publicHost = publicEndpoint?.host;
  const publicPort = publicEndpoint?.port;

  useEffect(() => {
    if (!isConnected && !publicHost) {
      if (hostsLoading) {
        setLoadState('loading');
      } else {
        setItems([]);
        setTotal(0);
        setMore(0);
        setNextCursor(null);
        setLoadState('failed');
      }
      return;
    }

    const request = ++latest.current;
    setLoadState('loading');
    const args = {
      kind,
      status,
      limit: SUBMISSIONS_PAGE_SIZE,
      offset: page * SUBMISSIONS_PAGE_SIZE,
      ...(after ? { after } : {}),
    };
    const fetchPromise = isConnected
      ? webClient.request.session.listSubmissions(args)
      : webClient.request.session.listSubmissionsPublic({ host: publicHost!, port: publicPort! }, args);

    void fetchPromise.then((result) => {
      if (request !== latest.current) {
        return;
      }
      if (result.kind === 'ok') {
        setItems(result.items);
        setTotal(result.total);
        setMore(result.more);
        setNextCursor(result.nextCursor);
        setLoadState('ready');
      } else {
        setItems([]);
        setTotal(0);
        setMore(0);
        setNextCursor(null);
        setLoadState(result.kind === 'unavailable' ? 'unavailable' : 'failed');
      }
    });
  }, [webClient, isConnected, hostsLoading, publicHost, publicPort, kind, status, after, page, reload]);

  const setKind = useCallback((next: SubmissionKind) => {
    setKindState(next);
    setPage(0);
  }, []);
  const setStatus = useCallback((next: SubmissionStatusFilter) => {
    setStatusState(next);
    setPage(0);
  }, []);
  const setAfter = useCallback((raw: string) => {
    const trimmed = raw.trim();
    setAfterState(trimmed);
    setPage(0);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (trimmed) {
        next.set('after', trimmed);
      } else {
        next.delete('after');
      }
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const refresh = useCallback(() => setReload((n) => n + 1), []);

  const canAck = isConnected && (isModerator || isAdmin);
  const ack = useCallback(async (ids: string[]) => {
    if (!canAck || ids.length === 0) {
      return;
    }
    setAckState('busy');
    const result = await webClient.request.moderator.ackSubmissions(ids);
    if (result.kind === 'ok') {
      setAckState('idle');
      refresh();
    } else {
      setAckState(result.kind === 'unavailable' ? 'unavailable' : 'failed');
    }
  }, [webClient, canAck, refresh]);

  return {
    isConnected,
    items,
    total,
    more,
    nextCursor,
    page,
    pageCount: Math.max(1, Math.ceil(total / SUBMISSIONS_PAGE_SIZE)),
    loadState,
    kind,
    status,
    after,
    canAck,
    ackState,
    setKind,
    setStatus,
    setAfter,
    goToPage: (next) => setPage(Math.max(0, next)),
    refresh,
    ack,
  };
}
