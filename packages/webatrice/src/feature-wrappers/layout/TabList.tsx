import { useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BookOpen, Eye, FileText, Film, Flag, Home as HomeIcon, Inbox, Keyboard, Library, MessageSquare, Settings as SettingsIcon,
  ShieldCheck, Swords, UserCircle2, X, type LucideIcon,
} from 'lucide-react';

import UnreadBadge from './UnreadBadge';
import { tabTitle, type Tab, type TabType } from './topBarTabs';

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

function TabIcon({ tab, active, size }: { tab: Tab; active: boolean; size: number }) {
  const tone = `shrink-0 ${active ? 'text-accent' : 'text-text-muted'}`;
  const Icon = tab.spectating ? Eye : TYPE_ICON[tab.type];
  return <Icon size={size} aria-hidden className={tone} />;
}

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

export interface TabFocus {
  /** Ref callback for the link of the tab with this key. */
  register: (key: string) => (element: HTMLAnchorElement | null) => void;
  /** Closes the tab, first moving focus to the nearest tab still shown, or to `onLastClosed` when none is. */
  closeTab: (tab: Tab) => void;
}

/** Keeps focus on a tab when the focused one closes, across every drawer in the rail. */
export function useTabFocus(tabs: readonly Tab[], onClose: (tab: Tab) => void, onLastClosed?: () => void): TabFocus {
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const register = useCallback((key: string) => (element: HTMLAnchorElement | null) => {
    if (element) {
      links.current.set(key, element);
    } else {
      links.current.delete(key);
    }
  }, []);
  const closeTab = (tab: Tab) => {
    const index = tabs.indexOf(tab);
    const nearest = [...tabs.slice(index + 1), ...tabs.slice(0, Math.max(index, 0)).reverse()];
    const successor = nearest
      .map((other) => links.current.get(other.key))
      .find((link) => link && !link.closest('[hidden]'));
    if (successor) {
      successor.focus();
    } else {
      onLastClosed?.();
    }
    onClose(tab);
  };
  return { register, closeTab };
}

export interface TabListProps {
  id?: string;
  /** Names the list for screen readers. */
  label: string;
  tabs: readonly Tab[];
  activeKey: string;
  focus: TabFocus;
  unreadOf?: (tab: Tab) => number;
  hidden?: boolean;
}

/**
 * Open tabs as tiles in the narrow rail: an icon over a short title,
 * with the full title as a tooltip. Close shows on hover or focus.
 */
export default function TabList({ id, label, tabs, activeKey, focus, unreadOf = () => 0, hidden }: TabListProps) {
  const { t } = useTranslation();
  return (
    <ul
      id={id}
      role="list"
      aria-label={label}
      hidden={hidden}
      className={`${hidden ? 'hidden' : 'flex'} w-16 flex-col items-center gap-1 rounded-ui bg-bg-base/50 py-1`}
    >
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        const title = tabTitle(tab, t);
        return (
          <li
            key={tab.key}
            onAuxClick={(e) => {
              if (e.button === 1 && tab.closeable) {
                e.preventDefault();
                focus.closeTab(tab);
              }
            }}
            className="group relative select-none"
          >
            <Link
              ref={focus.register(tab.key)}
              data-rail-tab={tab.key}
              to={tab.route}
              title={title}
              aria-current={active ? 'page' : undefined}
              className={[
                'flex h-[46px] w-14 flex-col items-center justify-center gap-1 rounded-ui px-1 text-[10px] font-medium',
                'transition-colors',
                focusRing,
                active
                  ? 'bg-accent/15 text-accent'
                  : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
              ].join(' ')}
            >
              <TabIcon tab={tab} active={active} size={16} />
              <span className="max-w-full truncate">{title}</span>
              {tab.spectating && <>{' '}<span className="sr-only">{t('TopBar.tabs.spectating')}</span></>}
              <UnreadBadge count={unreadOf(tab)} className="pointer-events-none absolute -right-1 top-0.5 !h-4 !min-w-4 !text-[9px]" />
            </Link>
            {tab.closeable && (
              <button
                type="button"
                onClick={() => focus.closeTab(tab)}
                className={[
                  'absolute -left-1 top-0.5 inline-flex h-4 w-4 items-center justify-center rounded-ui-sm',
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
  );
}
