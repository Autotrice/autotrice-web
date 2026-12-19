import { useEffect } from 'react';

import { setScryfallSharedAddressCount } from '../services/scryfall/scheduler';

/**
 * Scryfall limits requests per address, and every client behind one address shares that
 * limit. The server reports how many participants share this client's address
 * (ServerInfo_PlayerProperties.shared_address_count); stretch the request spacing by
 * that factor while the game is open, and put it back when it closes.
 */
export function useScryfallRateShare(sharedAddressCount: number | undefined): void {
  const count = sharedAddressCount != null && sharedAddressCount > 1 ? sharedAddressCount : 1;
  useEffect(() => {
    setScryfallSharedAddressCount(count);
    return () => setScryfallSharedAddressCount(1);
  }, [count]);
}
