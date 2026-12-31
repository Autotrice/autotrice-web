import type { ListenerMiddlewareInstance } from '@reduxjs/toolkit';

import { registerCardsListeners } from './game.listeners.cards';
import { registerOptimisticListeners } from './game.listeners.optimistic';
import { registerZonesListeners } from './game.listeners.zones';

// Event reducers change state and append their log line themselves, so each server event notifies subscribers
// once (web#852). Listeners are left only for side effects outside the store: settling optimistic commands.
export function registerGameListeners(mw: ListenerMiddlewareInstance<unknown>): void {
  registerZonesListeners(mw);
  registerCardsListeners(mw);
  registerOptimisticListeners(mw);
}
