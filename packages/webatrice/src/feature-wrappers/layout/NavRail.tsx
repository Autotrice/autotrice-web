import { useEffect, useId, useRef } from 'react';
import { generatePath, Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bug, ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { IconButton } from '@app/components';
import { Images } from '@app/images';
import { DebugLogDialog, useReportIssue } from '@app/dialogs';
import { RouteEnum } from '@app/types';
import { CardImportDialog } from '@app/feature-widgets/card-import';
import { NotificationBell } from '@app/feature-widgets/notifications';

import LatencyStatus from './LatencyStatus';
import TabList, { useTabFocus, type TabFocus } from './TabList';
import { SiteTierBadge } from './SiteTierMarker';
import UnreadBadge from './UnreadBadge';
import UserMenu from './UserMenu';
import { CONNECTION_KEYS, useConnectionState } from './hooks/useConnectionState';
import { useNavRailController } from './hooks/useNavRailController';
import { useNavRailHidden } from './hooks/useNavRailHidden';
import { useRailDrawers } from './hooks/useRailDrawers';
import { useSessionTabs } from './hooks/useSessionTabs';
import { PLACE_LABEL_KEYS, type PlaceKey } from './navPlaces';
import { railTabs, type DrawerPlaceKey, type Tab } from './topBarTabs';
import { focusRailToggle, RAIL_TOGGLE_ID } from './railToggle';
import { UserMenuDialog } from './userMenuEntries';

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

const isDrawerPlace = (key: PlaceKey): key is DrawerPlaceKey => key === 'play' || key === 'decks' || key === 'replays';

interface PlaceDrawerProps {
  place: string;
  tabs: Tab[];
  open: boolean;
  onToggle: () => void;
  activeKey: string;
  focus: TabFocus;
  unreadOf: (tab: Tab) => number;
}

/** A place's open tabs, in a drawer that opens and closes beneath the place; closed, it shows the tab count. */
function PlaceDrawer({ place, tabs, open, onToggle, activeKey, focus, unreadOf }: PlaceDrawerProps) {
  const { t } = useTranslation();
  const listId = useId();
  const count = tabs.length;
  const unread = tabs.some((tab) => unreadOf(tab) > 0);
  const label = t(open ? 'NavRail.drawer.hide' : 'NavRail.drawer.show', { count, place });
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        title={label}
        onClick={onToggle}
        className={[
          'flex h-5 w-16 items-center justify-center gap-0.5 rounded-ui-sm text-[10px] font-semibold tabular-nums',
          'text-text-muted hover:bg-bg-elevated hover:text-text-primary',
          focusRing,
        ].join(' ')}
      >
        <ChevronDown size={12} aria-hidden className={`transition-transform ${open ? '' : '-rotate-90'}`} />
        <span
          aria-hidden
          className={!open && unread ? 'rounded-full bg-accent px-1 text-on-accent' : undefined}
        >
          {count}
        </span>
        {!open && unread && <span className="sr-only">{t('NavRail.drawer.unread')}</span>}
      </button>
      <TabList
        id={listId}
        hidden={!open}
        label={t('NavRail.drawer.list', { place })}
        tabs={tabs}
        activeKey={activeKey}
        focus={focus}
        unreadOf={unreadOf}
      />
    </>
  );
}

/**
 * The app's sidebar: the places, each with its open tabs in a drawer
 * beneath it (rooms and games under Play, decks under Decks, replays
 * under Replays), other open pages after them, and at its foot the ping,
 * bug report, notifications and, last, the account menu. Hidden, it
 * leaves only its show button.
 */
export default function NavRail() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useNavRailHidden();
  const { places, current, badges, account, openDialog, closeDialog } = useNavRailController();
  const connectionState = useConnectionState();
  const { groups, activeKey, close, unreadOf } = useSessionTabs();
  const drawers = useRailDrawers();
  const { drawers: drawerTabs, pages } = railTabs(groups);
  const allTabs = groups.flatMap((group) => group.tabs);
  const focus = useTabFocus(allTabs, close, focusRailToggle);
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (scrolledTo.current === activeKey) {
      return;
    }
    scrolledTo.current = activeKey;
    document.querySelector(`[data-rail-tab="${CSS.escape(activeKey)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeKey]);
  const { openBugReport } = useReportIssue();

  return (
    <div
      className={[
        'flex min-h-0 shrink-0 flex-col items-center border-r border-border-subtle bg-bg-surface',
        hidden ? 'w-10 pt-2' : 'w-[76px] gap-3 pb-2 pt-2.5',
      ].join(' ')}
    >
      <span role="status" className="sr-only">{t(CONNECTION_KEYS[connectionState])}</span>
      <div className="flex flex-col items-center gap-2">
        {!hidden && (
          <NavLink end to={generatePath(RouteEnum.SERVER)} aria-label={t('NavRail.home')} className={`rounded-ui ${focusRing}`}>
            <img src={Images.Logo} alt="" className="h-[34px] w-[34px] rounded-ui-sm" />
          </NavLink>
        )}
        {!hidden && <SiteTierBadge />}
        <IconButton
          id={RAIL_TOGGLE_ID}
          size="sm"
          label={hidden ? t('NavRail.toggle.show') : t('NavRail.toggle.hide')}
          onClick={() => setHidden(!hidden)}
        >
          {hidden ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
        </IconButton>
      </div>
      {!hidden && (
        <>
          <nav aria-label={t('NavRail.label')} className="min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
            <ul className="flex flex-col items-center gap-1">
              {places.map(({ key, icon: Icon, to }) => {
                const active = current === key;
                const label = t(PLACE_LABEL_KEYS[key]);
                const tabs = isDrawerPlace(key) ? drawerTabs[key] : undefined;
                return (
                  <li key={key} className="flex flex-col items-center gap-0.5">
                    <Link
                      to={to}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'relative flex h-[58px] w-16 flex-col items-center justify-center gap-1 rounded-ui text-[11px] font-semibold',
                        focusRing,
                        active
                          ? 'bg-accent/15 text-accent'
                          : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                      ].join(' ')}
                    >
                      {active && <span aria-hidden className="absolute -left-1.5 top-3 h-8 w-[3px] rounded-full bg-accent" />}
                      <Icon size={20} aria-hidden />
                      {label}
                      <UnreadBadge count={badges[key] ?? 0} className="absolute right-2 top-1.5" />
                    </Link>
                    {isDrawerPlace(key) && tabs && (
                      <PlaceDrawer
                        place={label}
                        tabs={tabs}
                        open={drawers.isOpen(key)}
                        onToggle={() => drawers.toggle(key)}
                        activeKey={activeKey}
                        focus={focus}
                        unreadOf={unreadOf}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            {pages.length > 0 && (
              <div className="mt-2 flex flex-col items-center gap-1 border-t border-border-subtle pt-2">
                <TabList label={t('TopBar.group.pages')} tabs={pages} activeKey={activeKey} focus={focus} unreadOf={unreadOf} />
              </div>
            )}
          </nav>
          <div className="flex w-full flex-col items-center gap-1.5 border-t border-border-subtle pt-2">
            <LatencyStatus />
            <div className="flex items-center">
              <IconButton size="sm" data-testid="rail-report-issue" label={t('TopBar.reportIssue')} onClick={() => openBugReport()}>
                <Bug size={16} aria-hidden />
              </IconButton>
              <NotificationBell />
            </div>
            <UserMenu {...account} />
          </div>
        </>
      )}
      <CardImportDialog
        isOpen={openDialog === UserMenuDialog.CardImport}
        handleClose={closeDialog}
      />
      <DebugLogDialog isOpen={openDialog === UserMenuDialog.DebugLog} onClose={closeDialog} />
    </div>
  );
}
