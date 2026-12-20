import type { SubmissionItem, SubmissionKind } from '@autotrice/sockatrice';

/** Payload keys that name the submitter; never shown or exported unless the server sent `item.submitter`. */
const IDENTITY_KEYS = new Set(['submitter', 'username', 'user', 'user_name', 'userName']);

export interface SubmissionField {
  /** Payload key, shown verbatim for fields without an i18n label. */
  key: string;
  /** Always a string; rendered as text only. */
  value: string;
  multiline: boolean;
}

export interface SubmissionView {
  /** The headline: deck name, report title, or the item id. */
  title: string;
  /** Commander(s) for decks; empty otherwise. */
  commander: string;
  /** Decklist link, kept only as typed (the page decides whether it is a safe http(s) link). */
  url: string;
  fields: SubmissionField[];
  /** The payload could not be read as a JSON object; `fields` then holds the raw text. */
  malformed: boolean;
}

const HEADLINE_KEYS: Record<SubmissionKind, string[]> = {
  deck: ['deck_name', 'deckName', 'name'],
  issue: ['title', 'summary'],
  gap: ['title', 'card', 'card_name', 'cardName', 'name'],
};

const toText = (value: unknown): string => {
  if (typeof value === 'string') {
    return value;
  }
  if (value == null) {
    return '';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value, null, 2);
  }
  return String(value);
};

export function parsePayload(payloadJson: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(payloadJson);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The payload as an object with the submitter identity removed unless the server sent it separately. */
export function publicPayload(item: SubmissionItem): Record<string, unknown> | null {
  const payload = parsePayload(item.payloadJson);
  if (!payload) {
    return null;
  }
  if (item.submitter) {
    return payload;
  }
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !IDENTITY_KEYS.has(key)));
}

export function describeSubmission(item: SubmissionItem): SubmissionView {
  const payload = publicPayload(item);
  if (!payload) {
    return {
      title: item.id,
      commander: '',
      url: '',
      malformed: true,
      fields: [{ key: 'payload', value: item.payloadJson, multiline: true }],
    };
  }
  const headlineKey = HEADLINE_KEYS[item.kind].find((key) => typeof payload[key] === 'string' && payload[key] !== '');
  const shown = new Set(headlineKey ? [headlineKey] : []);
  const fields: SubmissionField[] = Object.entries(payload)
    .filter(([key]) => !shown.has(key))
    .map(([key, raw]) => {
      const value = toText(raw);
      return { key, value, multiline: value.includes('\n') || value.length > 80 };
    })
    .filter((field) => field.value !== '');
  return {
    title: headlineKey ? toText(payload[headlineKey]) : item.id,
    commander: toText(payload.commander),
    url: toText(payload.url),
    fields,
    malformed: false,
  };
}

/** A link is made only for plain http(s) URLs; everything else stays text. */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export interface SubmissionsExport {
  exportedAt: string;
  total: number;
  nextCursor: string | null;
  items: Array<{
    id: string;
    cursor: string;
    kind: SubmissionKind;
    created: number;
    status: string;
    submitter?: string;
    handledBy?: string;
    handledAt?: number;
    payload: unknown;
  }>;
}

/** The list as shown: only what the server sent, payloads parsed, no identity the server withheld. */
export function buildSubmissionsExport(
  items: readonly SubmissionItem[],
  total: number,
  nextCursor: string | null = null,
  now = new Date(),
): SubmissionsExport {
  return {
    exportedAt: now.toISOString(),
    total,
    nextCursor,
    items: items.map((item) => ({
      id: item.id,
      cursor: item.cursor,
      kind: item.kind,
      created: item.created,
      status: item.status,
      ...(item.submitter ? { submitter: item.submitter } : {}),
      ...(item.handledBy ? { handledBy: item.handledBy } : {}),
      ...(item.handledAt ? { handledAt: item.handledAt } : {}),
      payload: publicPayload(item) ?? item.payloadJson,
    })),
  };
}
