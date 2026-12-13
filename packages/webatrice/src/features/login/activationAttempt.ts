import { useSyncExternalStore } from 'react';
import type { WebsocketTypes } from '@cockatrice/sockatrice/types';

/** Waiting time after each "send the e-mail again", matching the server's limit of a few an hour. */
export const RESEND_COOLDOWN_MS = 60_000;

/** How the last resend went; the dialog maps each outcome to the line under the button. */
export type ActivationResendOutcome = 'sent' | 'tooMany' | 'unsupported' | 'failed';

export interface ActivationResendState {
  status: 'idle' | 'sending' | 'sent' | 'failed';
  outcome: ActivationResendOutcome | null;
  /** Epoch milliseconds before which the button stays disabled. */
  cooldownUntil: number;
}

export interface ActivationAttemptState {
  dialogOpen: boolean;
  pending: WebsocketTypes.PendingActivationContext | null;
  password: string | undefined;
  error: string | null;
  resend: ActivationResendState;
}

const RESEND_IDLE: ActivationResendState = { status: 'idle', outcome: null, cooldownUntil: 0 };

const CLOSED: ActivationAttemptState = {
  dialogOpen: false,
  pending: null,
  password: undefined,
  error: null,
  resend: RESEND_IDLE,
};

let state: ActivationAttemptState = CLOSED;
const listeners = new Set<() => void>();

function set(next: ActivationAttemptState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

/**
 * The account activation dialog's state, kept outside React.
 *
 * Servatrice answers `RespRegistrationAcceptedNeedsActivation`,
 * `RespAccountNotActivated`, and `RespActivationFailed` and then the client
 * disconnects. That disconnect increments `sessionEpoch` and `SessionScope`
 * remounts `<Login />`, which would immediately wipe React `useState`/`useRef`
 * and close the activation dialog before the user can enter their email token.
 */
export const activationAttempt = {
  open(pending: WebsocketTypes.PendingActivationContext, password?: string): void {
    set({
      dialogOpen: true,
      pending,
      password: password || undefined,
      error: null,
      // A cooldown outlives the dialog reopening after the resend's own disconnect remounts <Login />.
      resend: state.pending?.userName === pending.userName ? state.resend : RESEND_IDLE,
    });
  },
  close(): void {
    set(CLOSED);
  },
  submitted(): void {
    if (state.error !== null) {
      set({ ...state, error: null });
    }
  },
  failed(message: string): void {
    set({ ...state, error: message });
  },
  resendStarted(now: number = Date.now()): void {
    set({ ...state, resend: { status: 'sending', outcome: null, cooldownUntil: now + RESEND_COOLDOWN_MS } });
  },
  resendSucceeded(): void {
    set({ ...state, resend: { ...state.resend, status: 'sent', outcome: 'sent' } });
  },
  resendFailed(outcome: ActivationResendOutcome): void {
    set({ ...state, resend: { ...state.resend, status: 'failed', outcome } });
  },
  get(): ActivationAttemptState {
    return state;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useActivationAttempt(): ActivationAttemptState {
  return useSyncExternalStore(activationAttempt.subscribe, activationAttempt.get);
}
