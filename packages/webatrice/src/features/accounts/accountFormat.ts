import type { ChipTone } from '@app/components';
import { ServerInfo_Account_Status } from '@autotrice/sockatrice/generated';

export const STATUS_TONE: Record<ServerInfo_Account_Status, ChipTone> = {
  [ServerInfo_Account_Status.ACTIVE]: 'success',
  [ServerInfo_Account_Status.PENDING_ACTIVATION]: 'warning',
  [ServerInfo_Account_Status.NO_EMAIL]: 'info',
  [ServerInfo_Account_Status.BANNED]: 'danger',
  [ServerInfo_Account_Status.DISABLED]: 'neutral',
};

export const STATUS_LABEL_KEYS: Record<ServerInfo_Account_Status, string> = {
  [ServerInfo_Account_Status.ACTIVE]: 'Accounts.status.active',
  [ServerInfo_Account_Status.PENDING_ACTIVATION]: 'Accounts.status.pending',
  [ServerInfo_Account_Status.NO_EMAIL]: 'Accounts.status.noEmail',
  [ServerInfo_Account_Status.BANNED]: 'Accounts.status.banned',
  [ServerInfo_Account_Status.DISABLED]: 'Accounts.status.disabled',
};

const pad = (value: number): string => String(value).padStart(2, '0');

export function formatAccountDate(seconds: bigint | number | undefined, never: string): string {
  const value = Number(seconds ?? 0);
  if (!value) {
    return never;
  }
  const date = new Date(value * 1000);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

