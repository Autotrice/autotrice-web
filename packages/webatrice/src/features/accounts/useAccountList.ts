import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Command_ListAccounts_SortKey,
  Response_ResponseCode,
  type ServerInfo_Account,
  type ServerInfo_Account_Status,
} from '@autotrice/sockatrice/generated';
import { useWebClient } from '@autotrice/data/react';

export const ACCOUNTS_PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

export interface AccountListQuery {
  search: string;
  status: ServerInfo_Account_Status | null;
  sort: Command_ListAccounts_SortKey;
  descending: boolean;
  page: number;
}

export const DEFAULT_ACCOUNT_QUERY: AccountListQuery = {
  search: '',
  status: null,
  sort: Command_ListAccounts_SortKey.REGISTRATION_DATE,
  descending: true,
  page: 0,
};

export interface AccountList {
  query: AccountListQuery;
  accounts: ServerInfo_Account[];
  total: number;
  pending: boolean;
  error: string | null;
  /** Changing the search, filter or sort goes back to the first page. */
  setQuery: (change: Partial<Omit<AccountListQuery, 'page'>>) => void;
  setPage: (page: number) => void;
  refresh: () => void;
}

/** The admin account list (Command_ListAccounts): one server page at a time. */
export function useAccountList(): AccountList {
  const webClient = useWebClient();
  const { t } = useTranslation();
  const [query, setQueryState] = useState<AccountListQuery>(DEFAULT_ACCOUNT_QUERY);
  const [accounts, setAccounts] = useState<ServerInfo_Account[]>([]);
  const [total, setTotal] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  // Only the newest request's answer is shown: typing fires several in a row.
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    const send = () => {
      setPending(true);
      webClient.request.admin.listAccounts(
        {
          search: query.search,
          ...(query.status !== null ? { status: query.status } : {}),
          offset: query.page * ACCOUNTS_PAGE_SIZE,
          limit: ACCOUNTS_PAGE_SIZE,
          sort: query.sort,
          descending: query.descending,
        },
        (page, count) => {
          if (request !== latest.current) {
            return;
          }
          setAccounts(page);
          setTotal(count);
          setError(null);
          setPending(false);
        },
        (code) => {
          if (request !== latest.current) {
            return;
          }
          setPending(false);
          setError(
            code === Response_ResponseCode.RespInvalidCommand || code === Response_ResponseCode.RespFunctionNotAllowed
              ? t('Accounts.error.unsupported')
              : code === Response_ResponseCode.RespLoginNeeded
                ? t('Accounts.error.notAdmin')
                : t('Accounts.error.failed'),
          );
        },
      );
    };
    // Typing in the search waits for a pause; every other change asks straight away.
    const timer = setTimeout(send, query.search ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [webClient, t, query, reloads]);

  return {
    query,
    accounts,
    total,
    pending,
    error,
    setQuery: (change) => setQueryState((q) => ({ ...q, ...change, page: 0 })),
    setPage: (page) => setQueryState((q) => ({ ...q, page: Math.max(0, page) })),
    refresh: () => setReloads((n) => n + 1),
  };
}
