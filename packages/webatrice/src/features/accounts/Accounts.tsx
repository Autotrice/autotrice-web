import { useId, useMemo } from 'react';
import { generatePath, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertTriangle, ArrowDownWideNarrow, ArrowUpNarrowWide, RefreshCw } from 'lucide-react';

import {
  Command_ListAccounts_SortKey,
  ServerInfo_Account_Status,
  ServerInfo_User_UserLevelFlag,
  type ServerInfo_Account,
} from '@autotrice/sockatrice/generated';
import { Button, Chip, IconButton } from '@app/components';
import {
  fieldClass,
  labelClass,
  StaffConsole,
  StaffHeader,
  StaffTable,
  StaffToolGuard,
  type StaffColumn,
} from '@app/feature-wrappers/staff';
import { RouteEnum } from '@app/types';

import { formatAccountDate, STATUS_LABEL_KEYS, STATUS_TONE } from './accountFormat';
import { ACCOUNTS_PAGE_SIZE, useAccountList } from './useAccountList';

const errorClass = 'mx-5 mb-3 flex items-center gap-2 rounded-ui border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger';

const SORT_LABEL_KEYS: Record<Command_ListAccounts_SortKey, string> = {
  [Command_ListAccounts_SortKey.REGISTRATION_DATE]: 'Accounts.sort.registered',
  [Command_ListAccounts_SortKey.LAST_LOGIN]: 'Accounts.sort.lastLogin',
  [Command_ListAccounts_SortKey.NAME]: 'Accounts.sort.name',
};

const STATUSES = Object.keys(STATUS_LABEL_KEYS).map(Number) as ServerInfo_Account_Status[];
const SORTS = Object.keys(SORT_LABEL_KEYS).map(Number) as Command_ListAccounts_SortKey[];

const ROLE_LABEL_KEYS: Record<'admin' | 'moderator', string> = {
  admin: 'Accounts.role.admin',
  moderator: 'Accounts.role.moderator',
};

function roleOf(userLevel: number): keyof typeof ROLE_LABEL_KEYS | null {
  if (userLevel & ServerInfo_User_UserLevelFlag.IsAdmin) {
    return 'admin';
  }
  if (userLevel & ServerInfo_User_UserLevelFlag.IsModerator) {
    return 'moderator';
  }
  return null;
}

const buildColumns = (t: TFunction): StaffColumn<ServerInfo_Account>[] => [
  {
    id: 'name', header: t('Accounts.column.name'),
    render: (a) => {
      const role = roleOf(a.userLevel);
      return (
        <span className="flex items-center gap-2">
          <span className="font-medium">{a.name}</span>
          {role && <Chip tone="accent">{t(ROLE_LABEL_KEYS[role])}</Chip>}
        </span>
      );
    },
  },
  {
    id: 'email', header: t('Accounts.column.email'),
    render: (a) => (a.email
      ? <span className="text-text-secondary">{a.email}</span>
      : <span className="text-text-muted">{t('Accounts.value.none')}</span>),
  },
  {
    id: 'status', header: t('Accounts.column.status'), width: 'w-[150px]',
    render: (a) => (
      <Chip tone={STATUS_TONE[a.status] ?? 'neutral'}>
        {t(STATUS_LABEL_KEYS[a.status] ?? 'Accounts.status.unknown')}
      </Chip>
    ),
  },
  {
    id: 'registered', header: t('Accounts.column.registered'), width: 'w-[120px]',
    render: (a) => (
      <span className="tabular-nums text-text-secondary">{formatAccountDate(a.registrationDate, t('Accounts.value.unknown'))}</span>
    ),
  },
  {
    id: 'lastLogin', header: t('Accounts.column.lastLogin'), width: 'w-[120px]',
    render: (a) => <span className="tabular-nums text-text-secondary">{formatAccountDate(a.lastLogin, t('Accounts.value.never'))}</span>,
  },
  {
    id: 'decks', header: t('Accounts.column.decks'), width: 'w-[80px]', align: 'right',
    render: (a) => <span className="tabular-nums">{a.deckCount}</span>,
  },
];

const AccountsContent = () => {
  const { t } = useTranslation();
  const list = useAccountList();
  const navigate = useNavigate();
  const { query, accounts, total } = list;
  const ids = { search: useId(), status: useId(), sort: useId() };
  const columns = useMemo(() => buildColumns(t), [t]);

  const first = total === 0 ? 0 : query.page * ACCOUNTS_PAGE_SIZE + 1;
  const last = Math.min(total, (query.page + 1) * ACCOUNTS_PAGE_SIZE);
  const lastPage = Math.max(0, Math.ceil(total / ACCOUNTS_PAGE_SIZE) - 1);

  return (
    <>
      <StaffHeader
        title={t('Accounts.title')}
        subtitle={t('Accounts.subtitle', { count: total })}
        actions={(
          <IconButton label={t('Accounts.button.refresh')} onClick={list.refresh}>
            <RefreshCw size={15} aria-hidden />
          </IconButton>
        )}
      />
      <div className="flex flex-wrap items-end gap-3 px-5 pb-3">
        <div className="flex min-w-[220px] flex-1 flex-col gap-1">
          <label htmlFor={ids.search} className={labelClass}>{t('Accounts.label.search')}</label>
          <input
            id={ids.search}
            type="search"
            className={fieldClass}
            value={query.search}
            placeholder={t('Accounts.placeholder.search')}
            onChange={(e) => list.setQuery({ search: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.status} className={labelClass}>{t('Accounts.label.status')}</label>
          <select
            id={ids.status}
            className={fieldClass}
            value={query.status ?? ''}
            onChange={(e) => list.setQuery({ status: e.target.value === '' ? null : Number(e.target.value) })}
          >
            <option value="">{t('Accounts.status.any')}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(STATUS_LABEL_KEYS[s])}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.sort} className={labelClass}>{t('Accounts.label.sort')}</label>
          <div className="flex items-center gap-1">
            <select
              id={ids.sort}
              className={fieldClass}
              value={query.sort}
              onChange={(e) => list.setQuery({ sort: Number(e.target.value) })}
            >
              {SORTS.map((s) => <option key={s} value={s}>{t(SORT_LABEL_KEYS[s])}</option>)}
            </select>
            <IconButton
              label={query.descending ? t('Accounts.button.descending') : t('Accounts.button.ascending')}
              onClick={() => list.setQuery({ descending: !query.descending })}
            >
              {query.descending ? <ArrowDownWideNarrow size={15} aria-hidden /> : <ArrowUpNarrowWide size={15} aria-hidden />}
            </IconButton>
          </div>
        </div>
      </div>
      {list.error && (
        <div role="alert" className={errorClass}>
          <AlertTriangle size={15} aria-hidden />
          <span className="flex-1">{list.error}</span>
        </div>
      )}
      <div className="flex min-h-0 flex-1 border-t border-border-subtle">
        <StaffTable
          label={t('Accounts.title')}
          columns={columns}
          rows={accounts}
          rowKey={(a) => a.name}
          onSelect={(name) => navigate(generatePath(RouteEnum.ACCOUNT_DETAIL, { name }))}
          status={list.pending && accounts.length === 0
            ? t('Accounts.loading')
            : (accounts.length === 0 ? t('Accounts.empty') : undefined)}
          footer={(
            <span className="flex w-full items-center gap-3">
              <span className="flex-1 tabular-nums">{t('Accounts.range', { first, last, total })}</span>
              <Button size="sm" variant="ghost" disabled={query.page === 0} onClick={() => list.setPage(query.page - 1)}>
                {t('Accounts.button.previous')}
              </Button>
              <Button size="sm" variant="ghost" disabled={query.page >= lastPage} onClick={() => list.setPage(query.page + 1)}>
                {t('Accounts.button.next')}
              </Button>
            </span>
          )}
        />
      </div>
    </>
  );
};

const Accounts = () => (
  <StaffConsole>
    <StaffToolGuard tool="accounts">
      <AccountsContent />
    </StaffToolGuard>
  </StaffConsole>
);

export default Accounts;
