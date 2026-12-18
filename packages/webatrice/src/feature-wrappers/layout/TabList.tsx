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
  /** The collapsed sidebar: each tab is an icon with its title as a tooltip. */
  compact?: boolean;
}

export default function TabList({
  groups, activeKey, onClose, unreadOf = () => 0, onLastClosed, compact = false,
}: TabListProps) {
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
    <nav aria-label={t('TopBar.tabs.label')} className={compact ? 'flex flex-col items-center gap-1' : 'flex flex-col gap-2'}>
      {groups.map((group, index) => {
        const labelId = `${id}-${group.key}`;
        return (
          <div key={group.key} className={compact ? 'flex flex-col items-center gap-1' : 'flex flex-col gap-0.5'}>
            {compact && index > 0 && <span aria-hidden className="my-1 h-px w-6 bg-border-subtle" />}
            <span
              id={labelId}
              className={compact
                ? 'sr-only'
                : 'px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted'}
            >
              {t(STRIP_GROUP_KEYS[group.key])}
            </span>
            <ul role="list" aria-labelledby={labelId} className={compact ? 'flex flex-col items-center gap-1' : 'flex flex-col gap-0.5'}>
              {group.tabs.map((tab) => {
                const active = tab.key === activeKey;
                const title = tabTitle(tab, t);
                const unread = unreadOf(tab);
                return (
                  <li
                    key={tab.key}
                    onAuxClick={(e) => {
                      if (e.button === 1 && tab.closeable) {
                        e.preventDefault();
                        onClose(tab);
                      }
                    }}
                    className={[
                      'group relative flex select-none items-center rounded-ui-sm transition-colors',
                      compact ? 'h-9 w-9 justify-center' : 'h-8 text-[13px]',
                      active
                        ? 'bg-accent/15 text-text-primary'
                        : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                    ].join(' ')}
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
                        'flex h-full items-center rounded-ui-sm',
                        compact ? 'w-full justify-center' : 'min-w-0 flex-1 gap-2 pl-2 pr-1',
                        focusRing,
                      ].join(' ')}
                    >
                      <TabIcon tab={tab} active={active} size={compact ? 18 : 14} />
                      <span className={compact ? 'sr-only' : 'min-w-0 flex-1 truncate text-left'}>{title}</span>
                      {tab.spectating && <>{' '}<span className="sr-only">{t('TopBar.tabs.spectating')}</span></>}
                      <UnreadBadge
                        count={unread}
                        className={compact ? 'pointer-events-none absolute -bottom-1 -right-1 !h-4 !min-w-4 !text-[9px]' : ''}
                      />
                    </Link>
                    {tab.closeable && (
                      <button
                        type="button"
                        onClick={() => closeTab(tab)}
                        className={[
                          'inline-flex shrink-0 items-center justify-center rounded-ui-sm text-text-muted hover:text-text-primary',
                          compact
                            ? [
                              'absolute -right-1 -top-1 h-4 w-4 border border-border-subtle bg-bg-surface opacity-0',
                              'group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
                            ].join(' ')
                            : 'mr-1 h-5 w-5 hover:bg-bg-base/60',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                        ].join(' ')}
                        title={t('TopBar.tabs.close', { title })}
                        aria-label={t('TopBar.tabs.close', { title })}
                      >
                        <X size={compact ? 10 : 12} aria-hidden />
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
