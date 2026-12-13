import { useEffect, useState } from 'react';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';

import { DialogShell } from '@app/dialogs';

import AccountActivationForm, { AccountActivationFormValues } from '../../forms/AccountActivationForm/AccountActivationForm';
import type { ActivationResendOutcome, ActivationResendState } from '../../activationAttempt';

import './AccountActivationDialog.css';

interface AccountActivationDialogProps {
  isOpen: boolean;
  handleClose?: () => void;
  onSubmit: (values: AccountActivationFormValues) => void;
  /** Resend state; without it (or onResend) the "send it again" row is hidden. */
  resend?: ActivationResendState;
  onResend?: () => void;
}

const RESEND_OUTCOME_KEYS = {
  sent: 'AccountActivationDialog.resend.sent',
  tooMany: 'AccountActivationDialog.resend.tooMany',
  unsupported: 'AccountActivationDialog.resend.unsupported',
  failed: 'AccountActivationDialog.resend.failed',
} as const satisfies Record<ActivationResendOutcome, string>;

/** Seconds left until @p until, re-rendering once a second while there are any. */
function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) {
      return undefined;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

const AccountActivationDialog = ({ handleClose, isOpen, onSubmit, resend, onResend }: AccountActivationDialogProps) => {
  const { t } = useTranslation();
  const secondsLeft = useSecondsLeft(resend?.cooldownUntil ?? 0);
  const sending = resend?.status === 'sending';

  return (
    <DialogShell
      isOpen={isOpen}
      handleClose={handleClose}
      title={t('AccountActivationDialog.title')}
    >
      <div className="content">
        <Typography variant='subtitle1'>{ t('AccountActivationDialog.subtitle1') }</Typography>
        <Typography variant='subtitle1'>{ t('AccountActivationDialog.subtitle2') }</Typography>
      </div>

      <AccountActivationForm onSubmit={onSubmit} />

      {resend && onResend && (
        <div className="AccountActivationDialog-resend">
          <Button variant="text" size="small" onClick={onResend} disabled={sending || secondsLeft > 0}>
            {sending
              ? t('AccountActivationDialog.resend.sending')
              : secondsLeft > 0
                ? t('AccountActivationDialog.resend.wait', { seconds: secondsLeft })
                : t('AccountActivationDialog.resend.button')}
          </Button>
          {resend.outcome && (
            <Typography
              variant="body2"
              role="status"
              color={resend.status === 'failed' ? 'error' : 'textSecondary'}
            >
              {t(RESEND_OUTCOME_KEYS[resend.outcome])}
            </Typography>
          )}
        </div>
      )}
    </DialogShell>
  );
};

export default AccountActivationDialog;
