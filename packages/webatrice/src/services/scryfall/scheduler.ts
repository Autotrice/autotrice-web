const BASE_REQUEST_SPACING_MS = 100;
// Scryfall allows these methods 2 requests a second, against 10 a second for the rest
// (https://scryfall.com/docs/api/rate-limits).
const SLOW_REQUEST_SPACING_MS = 500;
const SLOW_METHOD = /\/cards\/(?:search|named|random|collection)(?:[/?#]|$)/;
const MAX_RETRY_WAIT_MS = 60_000;
const MAX_RETRIES = 2;
// Scryfall's rate-limit replies can lack CORS headers, so the browser reports them as a failed
// fetch rather than a 429. A failure pauses every caller like a 429 does, doubling up to a cap.
// Scryfall limits access for 30 seconds after a 429, so a shorter pause only retries into it.
const FAILURE_BACKOFF_MS = 30_000;
const MAX_FAILURE_BACKOFF_MS = 60_000;

// Scryfall limits requests per address, so every client behind one address shares the
// budget. The server reports how many clients share this one (ServerInfo_PlayerProperties
// .shared_address_count); each of them spaces its requests that many times further apart.
let sharedAddressCount = 1;

/**
 * Tells the scheduler how many clients share this browser's address (1 when alone or
 * unknown). Lower values are clamped: the base spacing is already Scryfall's limit.
 */
export function setScryfallSharedAddressCount(count: number): void {
  sharedAddressCount = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
}

function requestSpacingMs(slow: boolean): number {
  return (slow ? SLOW_REQUEST_SPACING_MS : BASE_REQUEST_SPACING_MS) * sharedAddressCount;
}

export class ScryfallRateLimitError extends Error {
  readonly status = 429;

  constructor() {
    super('Scryfall request limit exceeded');
    this.name = 'ScryfallRateLimitError';
  }
}

export function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) {
    throw abortError();
  }
}

export function rethrowCancellationOrRateLimit(error: unknown): void {
  if (error instanceof ScryfallRateLimitError || (error as { name?: string })?.name === 'AbortError') {
    throw error;
  }
}

function retryDelay(header: string | null): number {
  const value = header?.trim();
  const delay = value && /^\d+(?:\.\d+)?$/.test(value)
    ? Number(value) * 1000
    : value ? Date.parse(value) - Date.now() : NaN;
  return Number.isNaN(delay) ? 1000 : Math.min(MAX_RETRY_WAIT_MS, Math.max(0, delay));
}

interface Job {
  url: string;
  init?: RequestInit;
  retries: number;
  settled: boolean;
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
  cleanup: () => void;
}

export function createScryfallScheduler() {
  const queue: Job[] = [];
  let nextStart = 0;
  let nextSlowStart = 0;
  let pausedUntil = 0;
  let failureBackoff = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function finish(job: Job, response?: Response, error?: unknown) {
    if (job.settled) {
      return;
    }
    job.settled = true;
    job.cleanup();
    if (response) {
      job.resolve(response);
    } else {
      job.reject(error);
    }
  }

  function pump() {
    clearTimeout(timer);
    timer = undefined;
    if (!queue.length) {
      return;
    }
    const slow = SLOW_METHOD.test(queue[0].url);
    const delay = Math.max(nextStart, pausedUntil, slow ? nextSlowStart : 0) - Date.now();
    if (delay > 0) {
      timer = setTimeout(pump, delay);
      return;
    }
    const job = queue.shift()!;
    nextStart = Date.now() + requestSpacingMs(false);
    if (slow) {
      nextSlowStart = Date.now() + requestSpacingMs(true);
    }
    void (async () => {
      try {
        const response = await fetch(job.url, job.init);
        if (response.status === 429) {
          pausedUntil = Math.max(pausedUntil, Date.now() + retryDelay(response.headers?.get('Retry-After') ?? null));
          void response.body?.cancel().catch(() => {});
          if (!job.settled && job.retries++ < MAX_RETRIES) {
            queue.unshift(job);
          } else {
            finish(job, undefined, new ScryfallRateLimitError());
          }
        } else {
          failureBackoff = 0;
          finish(job, response);
        }
      } catch (error) {
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (job.settled || offline || (error as { name?: string })?.name === 'AbortError') {
          finish(job, undefined, error);
        } else {
          failureBackoff = Math.min(MAX_FAILURE_BACKOFF_MS, failureBackoff ? failureBackoff * 2 : FAILURE_BACKOFF_MS);
          pausedUntil = Math.max(pausedUntil, Date.now() + failureBackoff);
          if (job.retries++ < MAX_RETRIES) {
            queue.unshift(job);
          } else {
            finish(job, undefined, error);
          }
        }
      } finally {
        pump();
      }
    })();
    pump();
  }

  return (url: string, init?: RequestInit): Promise<Response> => new Promise((resolve, reject) => {
    if (init?.signal?.aborted) {
      reject(abortError());
      return;
    }
    const job: Job = { url, init, retries: 0, settled: false, resolve, reject, cleanup: () => {} };
    const abort = () => {
      const index = queue.indexOf(job);
      if (index !== -1) {
        queue.splice(index, 1);
      }
      finish(job, undefined, abortError());
      pump();
    };
    job.cleanup = () => init?.signal?.removeEventListener('abort', abort);
    init?.signal?.addEventListener('abort', abort, { once: true });
    queue.push(job);
    pump();
  });
}

export const scheduleScryfallRequest = createScryfallScheduler();
