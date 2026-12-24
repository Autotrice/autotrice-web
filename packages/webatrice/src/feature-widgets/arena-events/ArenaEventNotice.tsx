import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, X } from 'lucide-react';

import { findArenaEvent, loadArenaEvents, type ArenaEvent, type ArenaEventFormat } from './arenaEvents';

const LINK_CLASS = [
  'inline-flex items-center gap-1 rounded-ui font-medium text-accent underline-offset-2 hover:underline',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
].join(' ');

/** Notes dismissed this page session, by event, so a dismissed note stays gone while setting up. */
const dismissed = new Set<string>();

const eventKey = (event: ArenaEvent) => `${event.setCode}|${event.format}|${event.start}`;

/** Tests only. */
export function resetDismissedArenaNotices(): void {
  dismissed.clear();
}

export interface ArenaEventNoticeProps {
  /** The set being set up; empty shows nothing. */
  setCode: string;
  /** The set's name as the picker shows it, used when the list entry has none. */
  setName?: string;
  /** The kind of event being set up here: a matching Arena event of this format is preferred. */
  format: ArenaEventFormat;
}

/**
 * A friendly, advisory note that the chosen set has a limited event on MTG Arena right now (or within a week),
 * with a link to Wizards' announcement. It never blocks or changes anything here, and shows nothing unless the
 * operator configured `RR_ARENA_EVENTS_URL`.
 */
export default function ArenaEventNotice({ setCode, setName, format }: ArenaEventNoticeProps) {
  const { t, i18n } = useTranslation();
  const [events, setEvents] = useState<ArenaEvent[]>([]);
  const [, setDismissCount] = useState(0);

  useEffect(() => {
    let live = true;
    void loadArenaEvents().then((list) => {
      if (live) {
        setEvents(list);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  const match = events.length > 0 ? findArenaEvent(events, setCode, format) : null;
  if (!match || dismissed.has(eventKey(match.event))) {
    return null;
  }
  const { event, status } = match;
  const date = new Date(status === 'active' ? event.end : event.start)
    .toLocaleDateString(i18n.language, { dateStyle: 'medium' });
  const values = {
    set: event.setName ?? setName ?? event.setCode.toUpperCase(),
    format: event.format,
    name: event.name,
    date,
  };

  const dismiss = () => {
    dismissed.add(eventKey(event));
    setDismissCount((n) => n + 1);
  };

  return (
    <div
      role="note"
      className={[
        'flex items-start gap-2 rounded-ui border border-border-subtle bg-bg-sunken px-3 py-2',
        'text-left text-[12.5px] text-text-secondary',
      ].join(' ')}
    >
      <p className="min-w-0 flex-1">
        {status === 'active' ? t('ArenaEventNotice.active', values) : t('ArenaEventNotice.upcoming', values)}{' '}
        <a
          className={LINK_CLASS}
          href={event.url}
          target="_blank"
          rel="noopener noreferrer"
          title={t('ArenaEventNotice.linkHint', { name: event.name })}
        >
          {t('ArenaEventNotice.link')}
          <ExternalLink size={11} aria-hidden />
        </a>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('ArenaEventNotice.dismiss')}
        className={[
          'shrink-0 rounded-ui p-0.5 text-text-muted hover:text-text-primary',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        ].join(' ')}
      >
        <X size={13} aria-hidden />
      </button>
    </div>
  );
}
