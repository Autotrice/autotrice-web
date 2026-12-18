import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookOpen, Eye, FileText, Film, Flag, Home as HomeIcon, Inbox, Keyboard, Library, MessageSquare, Settings as SettingsIcon,
  ShieldCheck, Swords, UserCircle2, X, type LucideIcon,
} from 'lucide-react';

import UnreadBadge from './UnreadBadge';
import { tabTitle, type StripGroup, type StripGroupKey, type Tab, type TabType } from './topBarTabs';

const TYPE_ICON: Record<TabType, LucideIcon> = {
  server: HomeIcon,
  room: MessageSquare,
  game: Swords,
  decks: Library,
  deck: BookOpen,
  'my-decks': Library,
  settings: SettingsIcon,
  shortcuts: Keyboard,
  account: UserCircle2,
  logs: FileText,
  player: UserCircle2,
  staff: ShieldCheck,
  replays: Film,
  replay: Film,
  'my-reports': Flag,
  submissions: Inbox,
  unknown: FileText,
};

const STRIP_GROUP_KEYS: Record<StripGroupKey, string> = {
  rooms: 'TopBar.group.rooms',
  games: 'TopBar.group.games',
  decks: 'TopBar.group.decks',
  replays: 'TopBar.group.replays',
  pages: 'TopBar.group.pages',
};

function TabIcon({ tab, active, size }: { tab: Tab; active: boolean; size: number }) {
  const tone = `shrink-0 ${active ? 'text-accent' : 'text-text-muted'}`;
  const Icon = tab.spectating ? Eye : TYPE_ICON[tab.type];
  return <Icon size={size} aria-hidden className={tone} />;
}

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

export interface TabListProps {
  groups: StripGroup[];
  activeKey: string;
  onClose: (tab: Tab) => void;
  unreadOf?: (tab: Tab) => number;
  onLastClosed?: () => void;
}

/**
 * The open tabs as tiles in the narrow sidebar, matching the place
 * buttons: an icon over a short title, the full title as a tooltip,
 * grouped under a small heading per kind.
 */
export default function TabList({ groups, activeKey, onClose, unreadOf = () => 0, onLastClosed }: TabListProps) {
  const { t } = useTranslation();
  const id = useId();
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const tabs = groups.flatMap((group) => group.tabs);

  useEffect(() => {
    links.current.get(activeKey)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeKey]);

  const closeTab = (tab: Tab) => {
    const index = tabs.indexOf(tab);
    const successor = tabs[index + 1] ?? tabs[index - 1];
    if (successor) {
      links.current.get(successor.key)?.focus();
    } else {
      onLastClosed?.();
    }
    onClose(tab);
  };

  return (
    <nav aria-label={t('TopBar.tabs.label')} className="flex flex-col items-center gap-2">
      {groups.map((group) => {
        const labelId = `${id}-${group.key}`;
        return (
          <div key={group.key} className="flex flex-col items-center gap-0.5">
            <span
              id={labelId}
              className="max-w-16 truncate text-[9px] font-semibold uppercase tracking-[0.08em] text-text-muted"
            >
              {t(STRIP_GROUP_KEYS[group.key])}
            </span>
            <ul role="list" aria-labelledby={labelId} className="flex flex-col items-center gap-1">
              {group.tabs.map((tab) => {
                const active = tab.key === activeKey;
                const title = tabTitle(tab, t);
                return (
                  <li
                    key={tab.key}
                    onAuxClick={(e) => {
                      if (e.button === 1 && tab.closeable) {
                        e.preventDefault();
                        onClose(tab);
                      }
                    }}
                    className="group relative select-none"
                  >
                    <Link
                      ref={(element) => {
                        if (element) {
                          links.current.set(tab.key, element);
                        } else {
                          links.current.delete(tab.key);
                        }
                      }}
                      to={tab.route}
                      title={title}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'flex h-[50px] w-16 flex-col items-center justify-center gap-1 rounded-ui px-1 text-[10.5px] font-medium',
                        'transition-colors',
                        focusRing,
                        active
                          ? 'bg-accent/15 text-accent'
                          : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                      ].join(' ')}
                    >
                      <TabIcon tab={tab} active={active} size={18} />
                      <span className="max-w-full truncate">{title}</span>
                      {tab.spectating && <>{' '}<span className="sr-only">{t('TopBar.tabs.spectating')}</span></>}
                      <UnreadBadge count={unreadOf(tab)} className="pointer-events-none absolute right-1 top-1" />
                    </Link>
                    {tab.closeable && (
                      <button
                        type="button"
                        onClick={() => closeTab(tab)}
                        className={[
                          'absolute left-0.5 top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-ui-sm',
                          'border border-border-subtle bg-bg-surface text-text-muted hover:text-text-primary',
                          'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                        ].join(' ')}
                        title={t('TopBar.tabs.close', { title })}
                        aria-label={t('TopBar.tabs.close', { title })}
                      >
                        <X size={10} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
