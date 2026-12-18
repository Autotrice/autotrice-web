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
import { useConnectionState } from './hooks/useConnectionState';
import { useNavRailController } from './hooks/useNavRailController';
import { useNavRailHidden } from './hooks/useNavRailHidden';
import { useSessionTabs } from './hooks/useSessionTabs';
import { PLACE_LABEL_KEYS } from './navPlaces';
import { focusRailToggle, RAIL_TOGGLE_ID } from './railToggle';
import { UserMenuDialog } from './userMenuEntries';

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

/**
 * The app's sidebar: the places, the open tabs (rooms, games, decks,
 * replays, pages) and the app controls. Collapsed, it keeps the open
 * tabs as icons and the bug report and notifications at its foot.
 */
export default function NavRail() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useNavRailHidden();
  const { places, current, badges, account, openDialog, closeDialog } = useNavRailController();
  const connectionState = useConnectionState();
  const { groups, activeKey, close, unreadOf } = useSessionTabs();
  const { openBugReport } = useReportIssue();

  const toggle = (
    <IconButton
      id={RAIL_TOGGLE_ID}
      size="sm"
      label={hidden ? t('NavRail.toggle.show') : t('NavRail.toggle.hide')}
      onClick={() => setHidden(!hidden)}
    >
      {hidden ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
    </IconButton>
  );
  const reportIssue = (
    <IconButton size="sm" data-testid="rail-report-issue" label={t('TopBar.reportIssue')} onClick={() => openBugReport()}>
      <Bug size={16} aria-hidden />
    </IconButton>
  );

  return (
    <div
      className={[
        'flex min-h-0 shrink-0 flex-col border-r border-border-subtle bg-bg-surface py-2',
        hidden ? 'w-12 items-center gap-2' : 'w-56 gap-3',
      ].join(' ')}
    >
      <span role="status" className="sr-only">{t(`TopBar.connection.${connectionState}`)}</span>
      <div className={hidden ? 'flex justify-center' : 'flex items-center justify-between px-3 pt-0.5'}>
        {!hidden && (
          <NavLink end to={generatePath(RouteEnum.SERVER)} aria-label={t('NavRail.home')} className={`rounded-ui ${focusRing}`}>
            <img src={Images.Logo} alt="" className="h-[30px] w-[30px] rounded-ui-sm" />
          </NavLink>
        )}
        {toggle}
      </div>
      {!hidden && (
        <nav aria-label={t('NavRail.label')} className="px-2">
          <ul className="flex flex-col gap-0.5">
            {places.map(({ key, icon: Icon, to }) => {
              const active = current === key;
              return (
                <li key={key}>
                  <Link
                    to={to}
                    aria-current={active ? 'page' : undefined}
                    className={[
                      'relative flex h-9 items-center gap-3 rounded-ui px-2.5 text-[13px] font-semibold',
                      focusRing,
                      active
                        ? 'bg-accent/15 text-accent'
                        : 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                    ].join(' ')}
                  >
                    {active && <span aria-hidden className="absolute -left-2 top-1.5 h-6 w-[3px] rounded-full bg-accent" />}
                    <Icon size={18} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{t(PLACE_LABEL_KEYS[key])}</span>
                    <UnreadBadge count={badges[key] ?? 0} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
      <div
        className={[
          'min-h-0 flex-1 overflow-y-auto overflow-x-hidden',
          hidden ? 'w-full px-1.5 pt-1' : 'border-t border-border-subtle px-2 pt-3',
        ].join(' ')}
      >
        <TabList
          groups={groups}
          activeKey={activeKey}
          onClose={close}
          unreadOf={unreadOf}
          onLastClosed={focusRailToggle}
          compact={hidden}
        />
      </div>
      {hidden ? (
        <div className="flex flex-col items-center gap-1">
          {reportIssue}
          <NotificationBell />
        </div>
      ) : (
        <div className="flex items-center gap-1 border-t border-border-subtle px-2 pt-2">
          <UserMenu {...account} />
          <LatencyStatus />
          <div className="ml-auto flex items-center gap-0.5">
            {reportIssue}
            <NotificationBell />
          </div>
        </div>
      )}
      <CardImportDialog
        isOpen={openDialog === UserMenuDialog.CardImport}
        handleClose={closeDialog}
      />
      <DebugLogDialog isOpen={openDialog === UserMenuDialog.DebugLog} onClose={closeDialog} />
    </div>
  );
}
