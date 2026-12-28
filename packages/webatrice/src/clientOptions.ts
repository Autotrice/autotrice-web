import type { WebsocketTypes } from '@autotrice/sockatrice/types';

import { guestDeckStore } from './services/decks/localDeckStore';

export const CLIENT_OPTIONS: WebsocketTypes.ClientOptions = {
  autojoinrooms: true,
  keepalive: 5000,
  // Guests get no deck storage on the server; their decks are kept in this browser instead.
  localDeckStorage: guestDeckStore(),
};
