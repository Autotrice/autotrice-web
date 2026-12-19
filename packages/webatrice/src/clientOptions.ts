import type { WebsocketTypes } from '@autotrice/sockatrice/types';

export const CLIENT_OPTIONS: WebsocketTypes.ClientOptions = {
  autojoinrooms: true,
  keepalive: 5000,
};
