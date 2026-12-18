import { generatePath, Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bug, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { IconButton } from '@app/components';
import { Images } from '@app/images';
import { DebugLogDialog, useReportIssue } from '@app/dialogs';
import { RouteEnum } from '@app/types';
import { CardImportDialog } from '@app/feature-widgets/card-import';
import { NotificationBell } from '@app/feature-widgets/notifications';

import LatencyStatus from './LatencyStatus';
import TabList from './TabList';
import UnreadBadge from './UnreadBadge';
import UserMenu from './UserMenu';
import { CONNECTION_KEYS, useConnectionState } from './hooks/useConnectionState';
import { useNavRailController } from './hooks/useNavRailController';
import { useNavRailHidden } from './hooks/useNavRailHidden';
import { useSessionTabs } from './hooks/useSessionTabs';
import { PLACE_LABEL_KEYS } from './navPlaces';
import { focusRailToggle, RAIL_TOGGLE_ID } from './railToggle';
import { UserMenuDialog } from './userMenuEntries';

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

/**
 * The app's sidebar: the places, the open tabs (rooms, games, decks,
 * replays, pages) as tiles, and at its foot the ping, bug report,
 * notifications and, last, the account menu. Hidden, it leaves only
 * its show button.
 */
export default function NavRail() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useNavRailHidden();
  const { places, current, badges, account, openDialog, closeDialog } = useNavRailController();
  const connectionState = useConnectionState();
  const { groups, activeKey, close, unreadOf } = useSessionTabs();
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
          <nav aria-label={t('NavRail.label')}>
            <ul className="flex flex-col items-center gap-1">
              {places.map(({ key, icon: Icon, to }) => {
                const active = current === key;
                return (
                  <li key={key}>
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
                      {t(PLACE_LABEL_KEYS[key])}
                      <UnreadBadge count={badges[key] ?? 0} className="absolute right-2 top-1.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="min-h-0 w-full flex-1 overflow-y-auto overflow-x-hidden border-t border-border-subtle pt-3">
            <TabList groups={groups} activeKey={activeKey} onClose={close} unreadOf={unreadOf} onLastClosed={focusRailToggle} />
          </div>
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
