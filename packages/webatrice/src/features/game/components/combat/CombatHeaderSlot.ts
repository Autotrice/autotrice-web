import { createContext } from 'react';

/**
 * The combat bar's header row end slot. `undefined` outside a bar (panels render their header items inline);
 * `null` while the bar has not mounted the slot yet; otherwise the element panels portal their header items into.
 */
export const CombatHeaderSlotContext = createContext<HTMLElement | null | undefined>(undefined);
