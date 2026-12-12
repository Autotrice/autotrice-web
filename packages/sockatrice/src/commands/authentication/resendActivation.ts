import { WebSocketConnectReason, type ResendActivationConnectOptions } from '../../types/ConnectOptions';
import { beginConnect } from './beginConnect';

/** Connects just long enough to ask for the activation e-mail again, then disconnects. */
export function resendActivation(options: Omit<ResendActivationConnectOptions, 'reason'>): void {
  beginConnect({ ...options, reason: WebSocketConnectReason.RESEND_ACTIVATION });
}
