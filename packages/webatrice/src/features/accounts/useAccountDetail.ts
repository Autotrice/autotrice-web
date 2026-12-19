import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Response_ResponseCode, type Response_AccountDetail, type Response_AdminLog_Entry } from '@autotrice/sockatrice/generated';
import { useWebClient } from '@autotrice/data/react';
import { parseCod } from '@app/services';
import type { ParsedDeck } from '@app/types';

export type AccountAction = 'resend' | 'email' | 'disable' | 'enable' | 'activate';

export type OpenedDeck =
  | { status: 'closed' }
  | { status: 'loading'; id: number }
  | { status: 'open'; id: number; deck: ParsedDeck }
  | { status: 'failed'; id: number };

export interface AccountDetailState {
  detail: Response_AccountDetail | null;
  log: Response_AdminLog_Entry[];
  pending: boolean;
  /** Loading the account failed: not found, not allowed, or the server lacks the command. */
  error: string | null;
  /** The last action's outcome, for a status line. */
  notice: { tone: 'success' | 'danger'; text: string } | null;
  busy: AccountAction | null;
  openedDeck: OpenedDeck;
  reload: () => void;
  resendActivation: () => void;
  setEmail: (email: string) => void;
  setDisabled: (disabled: boolean, reason: string) => void;
  forceActivate: () => void;
  openDeck: (id: number) => void;
  closeDeck: () => void;
  dismissNotice: () => void;
}

const SUCCESS_NOTICE_KEYS: Record<AccountAction, string> = {
  resend: 'Accounts.detail.notice.resent',
  email: 'Accounts.detail.notice.emailChanged',
  disable: 'Accounts.detail.notice.disabled',
  enable: 'Accounts.detail.notice.enabled',
  activate: 'Accounts.detail.notice.activateSent',
};

// Force-activate is a moderator command that answers by event, not response: look again shortly after.
const FORCE_ACTIVATE_RELOAD_MS = 800;

/** One account for the admin account page: details, admin log, actions and read-only decks. */
export function useAccountDetail(userName: string, ownName: string): AccountDetailState {
  const webClient = useWebClient();
  const { t } = useTranslation();
  const [detail, setDetail] = useState<Response_AccountDetail | null>(null);
  const [log, setLog] = useState<Response_AdminLog_Entry[]>([]);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<AccountDetailState['notice']>(null);
  const [busy, setBusy] = useState<AccountAction | null>(null);
  const [openedDeck, setOpenedDeck] = useState<OpenedDeck>({ status: 'closed' });
  const [reloads, setReloads] = useState(0);
  const latest = useRef(0);
  const mounted = useRef(true);
  useEffect(() => () => {
    mounted.current = false;
  }, []);

  useEffect(() => {
    const request = ++latest.current;
    setPending(true);
    webClient.request.admin.getAccountDetail(
      userName,
      (next) => {
        if (request === latest.current) {
          setDetail(next);
          setError(null);
          setPending(false);
        }
      },
      (code) => {
        if (request !== latest.current) {
          return;
        }
        setPending(false);
        setError(code === Response_ResponseCode.RespNameNotFound
          ? t('Accounts.detail.error.notFound', { name: userName })
          : code === Response_ResponseCode.RespInvalidCommand || code === Response_ResponseCode.RespFunctionNotAllowed
            ? t('Accounts.error.unsupported')
            : t('Accounts.detail.error.failed'));
      },
    );
    // The log is a convenience: a failure here leaves it empty rather than blocking the page.
    webClient.request.admin.getAdminLog({ targetName: userName, limit: 50 }, (page) => {
      if (request === latest.current) {
        setLog(page.entries);
      }
    });
  }, [webClient, t, userName, reloads]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);

  const run = (action: AccountAction, send: (done: () => void, fail: (code: number) => void) => void) => {
    setBusy(action);
    setNotice(null);
    send(
      () => {
        setBusy(null);
        setNotice({ tone: 'success', text: t(SUCCESS_NOTICE_KEYS[action]) });
        reload();
      },
      (code) => {
        setBusy(null);
        setNotice({
          tone: 'danger',
          text: code === Response_ResponseCode.RespAccessDenied
            ? t('Accounts.detail.notice.denied')
            : code === Response_ResponseCode.RespContextError
              ? t('Accounts.detail.notice.notApplicable')
              : t('Accounts.detail.notice.failed'),
        });
      },
    );
  };

  return {
    detail,
    log,
    pending,
    error,
    notice,
    busy,
    openedDeck,
    reload,
    resendActivation: () => run('resend', (done, fail) => webClient.request.admin.resendAccountActivation(userName, done, fail)),
    setEmail: (email) => run('email', (done, fail) => webClient.request.admin.setAccountEmail(userName, email, done, fail)),
    setDisabled: (disabled, reason) => run(
      disabled ? 'disable' : 'enable',
      (done, fail) => webClient.request.admin.setAccountDisabled(userName, disabled, reason, done, fail),
    ),
    forceActivate: () => {
      webClient.request.moderator.forceActivateUser(userName, ownName);
      setNotice({ tone: 'success', text: t(SUCCESS_NOTICE_KEYS.activate) });
      setTimeout(() => {
        if (mounted.current) {
          reload();
        }
      }, FORCE_ACTIVATE_RELOAD_MS);
    },
    openDeck: (id) => {
      setOpenedDeck({ status: 'loading', id });
      webClient.request.admin.downloadAccountDeck(
        userName,
        id,
        (text) => {
          try {
            setOpenedDeck({ status: 'open', id, deck: parseCod(text) });
          } catch {
            setOpenedDeck({ status: 'failed', id });
          }
        },
        () => setOpenedDeck({ status: 'failed', id }),
      );
    },
    closeDeck: () => setOpenedDeck({ status: 'closed' }),
    dismissNotice: () => setNotice(null),
  };
}
