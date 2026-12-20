import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Eye, Lock, RefreshCw, X } from 'lucide-react';

import { server } from '@autotrice/data';
import { ServerInfo_Account_Status } from '@autotrice/sockatrice/generated';
import { Button, Chip, IconButton } from '@app/components';
import { ConfirmDialog } from '@app/dialogs';
import { fieldClass, labelClass, StaffConsole, StaffHeader, StaffToolGuard } from '@app/feature-wrappers/staff';
import { useAppSelector } from '@app/store';
import { RouteEnum, type DeckCategory } from '@app/types';

import { formatAccountDate, STATUS_LABEL_KEYS, STATUS_TONE } from './accountFormat';
import { useAccountDetail, type AccountDetailState } from './useAccountDetail';

const DECK_SECTIONS: DeckCategory[] = ['main', 'sideboard'];
const sectionClass = 'flex flex-col gap-2 rounded-ui border border-border-subtle p-4';
const headingClass = 'text-[12px] font-semibold uppercase tracking-[0.06em] text-text-muted';
const cellClass = 'px-2 py-1 text-left align-top';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={sectionClass} aria-label={title}>
    <h2 className={headingClass}>{title}</h2>
    {children}
  </section>
);

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col">
    <dt className="text-[11px] text-text-muted">{label}</dt>
    <dd className="text-[13px] text-text-primary">{children}</dd>
  </div>
);

type Pending = { kind: 'email'; email: string } | { kind: 'disable'; reason: string } | { kind: 'enable' } | null;

function Actions({ state, status }: { state: AccountDetailState; status: ServerInfo_Account_Status }) {
  const { t } = useTranslation();
  const ids = { email: useId(), reason: useId() };
  const [email, setEmailField] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<Pending>(null);
  const disabled = status === ServerInfo_Account_Status.DISABLED;
  const unactivated = status === ServerInfo_Account_Status.PENDING_ACTIVATION;

  return (
    <Section title={t('Accounts.detail.section.actions')}>
      {unactivated && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" disabled={state.busy !== null} onClick={state.resendActivation}>
            {t('Accounts.detail.action.resend')}
          </Button>
          <Button size="sm" variant="ghost" disabled={state.busy !== null} onClick={state.forceActivate}>
            {t('Accounts.detail.action.activate')}
          </Button>
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) {
            setConfirm({ kind: 'email', email: email.trim() });
          }
        }}
      >
        <div className="flex min-w-[220px] flex-1 flex-col gap-1">
          <label htmlFor={ids.email} className={labelClass}>{t('Accounts.detail.label.newEmail')}</label>
          <input id={ids.email} type="email" className={fieldClass} value={email} onChange={(e) => setEmailField(e.target.value)} />
        </div>
        <Button size="sm" type="submit" disabled={state.busy !== null || !email.trim()}>
          {t('Accounts.detail.action.email')}
        </Button>
      </form>
      {disabled ? (
        <div>
          <Button size="sm" variant="ghost" disabled={state.busy !== null} onClick={() => setConfirm({ kind: 'enable' })}>
            {t('Accounts.detail.action.enable')}
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setConfirm({ kind: 'disable', reason });
          }}
        >
          <div className="flex min-w-[220px] flex-1 flex-col gap-1">
            <label htmlFor={ids.reason} className={labelClass}>{t('Accounts.detail.label.reason')}</label>
            <input id={ids.reason} className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button size="sm" type="submit" variant="danger" disabled={state.busy !== null}>
            {t('Accounts.detail.action.disable')}
          </Button>
        </form>
      )}
      <ConfirmDialog
        isOpen={confirm !== null}
        title={t('Accounts.detail.confirm.title')}
        message={confirm?.kind === 'email'
          ? t('Accounts.detail.confirm.email', { email: confirm.email })
          : confirm?.kind === 'disable'
            ? t('Accounts.detail.confirm.disable')
            : t('Accounts.detail.confirm.enable')}
        destructive={confirm?.kind === 'disable'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm?.kind === 'email') {
            state.setEmail(confirm.email);
            setEmailField('');
          } else if (confirm?.kind === 'disable') {
            state.setDisabled(true, confirm.reason);
            setReason('');
          } else if (confirm?.kind === 'enable') {
            state.setDisabled(false, '');
          }
          setConfirm(null);
        }}
      />
    </Section>
  );
}

function OpenedDeckView({ state }: { state: AccountDetailState }) {
  const { t } = useTranslation();
  const opened = state.openedDeck;
  if (opened.status === 'closed' || opened.status === 'loading') {
    return null;
  }
  if (opened.status === 'failed') {
    return <p role="alert" className="text-[13px] text-danger">{t('Accounts.detail.deckFailed')}</p>;
  }
  const { deck } = opened;
  return (
    <section aria-label={deck.name} className="rounded-ui border border-border-subtle">
      <header className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
        <span className="flex-1 font-semibold">{deck.name}</span>
        <span className="flex items-center gap-1 text-[12px] text-text-muted">
          <Lock size={11} aria-hidden /> {t('Accounts.detail.readOnly')}
        </span>
        <IconButton size="sm" label={t('Accounts.detail.closeDeck')} onClick={state.closeDeck}>
          <X size={14} aria-hidden />
        </IconButton>
      </header>
      <div className="grid gap-4 px-3 py-2 sm:grid-cols-2">
        {DECK_SECTIONS.map((category) => {
          const cards = deck.cards.filter((card) => card.category === category);
          return cards.length === 0 ? null : (
            <div key={category}>
              <h3 className={headingClass}>
                {category === 'main' ? t('Accounts.detail.main') : t('Accounts.detail.sideboard')}
              </h3>
              <ul className="text-[13px]">
                {cards.map((card) => <li key={`${category}-${card.name}`}>{card.quantity} {card.name}</li>)}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AccountDetailContent() {
  const { t } = useTranslation();
  const { name = '' } = useParams<{ name: string }>();
  const ownName = useAppSelector((s) => server.Selectors.getUser(s)?.name ?? '');
  const state = useAccountDetail(name, ownName);
  const account = state.detail?.account;
  const never = t('Accounts.value.never');

  return (
    <>
      <StaffHeader
        title={name}
        subtitle={account ? t(STATUS_LABEL_KEYS[account.status] ?? 'Accounts.status.unknown') : undefined}
        actions={(
          <>
            <Link to={RouteEnum.ACCOUNTS} className="flex items-center gap-1 text-[13px] text-text-secondary hover:text-text-primary">
              <ArrowLeft size={14} aria-hidden /> {t('Accounts.detail.back')}
            </Link>
            <IconButton label={t('Accounts.button.refresh')} onClick={state.reload}>
              <RefreshCw size={15} aria-hidden />
            </IconButton>
          </>
        )}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-t border-border-subtle px-5 py-4">
        {state.error && (
          <div role="alert" className="flex items-center gap-2 text-[13px] text-danger">
            <AlertTriangle size={15} aria-hidden /> {state.error}
          </div>
        )}
        {state.notice && (
          <div
            role="status"
            className={`flex items-center gap-2 text-[13px] ${state.notice.tone === 'danger' ? 'text-danger' : 'text-success'}`}
          >
            <span className="flex-1">{state.notice.text}</span>
            <IconButton size="sm" label={t('Accounts.detail.dismiss')} onClick={state.dismissNotice}>
              <X size={14} aria-hidden />
            </IconButton>
          </div>
        )}
        {state.pending && !state.detail && !state.error && <p className="text-[13px] text-text-muted">{t('Accounts.loading')}</p>}
        {account && state.detail && (
          <>
            <Section title={t('Accounts.detail.section.account')}>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Fact label={t('Accounts.column.status')}>
                  <Chip tone={STATUS_TONE[account.status] ?? 'neutral'}>
                    {t(STATUS_LABEL_KEYS[account.status] ?? 'Accounts.status.unknown')}
                  </Chip>
                </Fact>
                <Fact label={t('Accounts.column.email')}>{account.email || t('Accounts.value.none')}</Fact>
                <Fact label={t('Accounts.column.registered')}>
                  {formatAccountDate(account.registrationDate, t('Accounts.value.unknown'))}
                </Fact>
                <Fact label={t('Accounts.column.lastLogin')}>{formatAccountDate(account.lastLogin, never)}</Fact>
                <Fact label={t('Accounts.column.decks')}>{account.deckCount}</Fact>
                <Fact label={t('Accounts.detail.replays')}>{state.detail.replayCount}</Fact>
              </dl>
            </Section>
            <Actions state={state} status={account.status} />
            <Section title={t('Accounts.detail.section.decks')}>
              {state.detail.decks.length === 0 ? <p className="text-[13px] text-text-muted">{t('Accounts.detail.noDecks')}</p> : (
                <ul className="flex flex-col gap-1">
                  {state.detail.decks.map((deck) => (
                    <li key={deck.id} className="flex items-center gap-2 text-[13px]">
                      <span className="flex-1 truncate">{deck.name}</span>
                      {deck.isPublic && <Chip>{t('Accounts.detail.public')}</Chip>}
                      <span className="tabular-nums text-text-muted">
                        {formatAccountDate(deck.uploadTime, t('Accounts.value.unknown'))}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={state.openedDeck.status === 'loading'}
                        onClick={() => state.openDeck(deck.id)}
                        aria-label={t('Accounts.detail.openDeckNamed', { name: deck.name })}
                      >
                        <Eye size={13} aria-hidden /> {t('Accounts.detail.openDeck')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <OpenedDeckView state={state} />
            </Section>
            <Section title={t('Accounts.detail.section.sessions')}>
              {state.detail.sessions.length === 0 ? <p className="text-[13px] text-text-muted">{t('Accounts.detail.none')}</p> : (
                <table className="text-[13px]">
                  <thead>
                    <tr>
                      <th className={cellClass}>{t('Accounts.detail.started')}</th>
                      <th className={cellClass}>{t('Accounts.detail.ended')}</th>
                      <th className={cellClass}>{t('Accounts.detail.address')}</th>
                      <th className={cellClass}>{t('Accounts.detail.client')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.detail.sessions.map((s) => (
                      <tr key={`${s.startTime}-${s.ipAddress}`}>
                        <td className={cellClass}>{formatAccountDate(s.startTime, never)}</td>
                        <td className={cellClass}>{formatAccountDate(s.endTime, '—')}</td>
                        <td className={cellClass}>{s.ipAddress}</td>
                        <td className={cellClass}>{s.connectionType || s.clientid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>
            <Section title={t('Accounts.detail.section.discipline')}>
              {state.detail.bans.length === 0 && state.detail.warnings.length === 0
                ? <p className="text-[13px] text-text-muted">{t('Accounts.detail.none')}</p>
                : (
                  <ul className="flex flex-col gap-1 text-[13px]">
                    {state.detail.bans.map((b) => (
                      <li key={`ban-${b.banTime}`}>
                        {t('Accounts.detail.ban', { time: b.banTime, admin: b.adminName, length: b.banLength, reason: b.banReason })}
                      </li>
                    ))}
                    {state.detail.warnings.map((w) => (
                      <li key={`warn-${w.timeOf}`}>
                        {t('Accounts.detail.warning', { time: w.timeOf, admin: w.adminName, reason: w.reason })}
                      </li>
                    ))}
                  </ul>
                )}
            </Section>
          </>
        )}
        <Section title={t('Accounts.detail.section.log')}>
          {state.log.length === 0 ? <p className="text-[13px] text-text-muted">{t('Accounts.detail.none')}</p> : (
            <ul className="flex flex-col gap-1 text-[13px]">
              {state.log.map((entry) => (
                <li key={entry.id}>
                  <span className="tabular-nums text-text-muted">{formatAccountDate(entry.time, '')}</span>{' '}
                  <span className="font-medium">{entry.adminName}</span>{' '}
                  <span className="font-mono text-[12px]">{entry.action}</span>
                  {entry.details && <span className="text-text-secondary"> — {entry.details}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}

const AccountDetail = () => (
  <StaffConsole>
    <StaffToolGuard tool="accounts">
      <AccountDetailContent />
    </StaffToolGuard>
  </StaffConsole>
);

export default AccountDetail;
