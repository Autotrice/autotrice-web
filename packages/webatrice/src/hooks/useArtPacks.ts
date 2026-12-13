import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';

import { WebClientContext } from '@cockatrice/datatrice/react';
import {
  getArtPacks,
  proxyArtSnapshot,
  setProxyArtFetcher,
  subscribeProxyArt,
  type ArtPackIndex,
} from '@app/services';

import { createSharedStore, useSharedStore } from './useSharedStore';

/** ART-PACKS: the deployment's art packs, loaded once per page (see services/artPacks). */
export const artPackStore = createSharedStore<ArtPackIndex>(() => getArtPacks());

/** Starts loading the packs at boot, so they are in before a game draws its first card. */
export function preloadArtPacks(): void {
  artPackStore.whenReady().catch(() => undefined);
}

const NO_PRINTINGS: ArtPackIndex['printingsByName'] = new Map();

/** The packs' images plus the players' proxy art fetched so far, as one id → URL index. */
export function withProxyArt(
  packs: ArtPackIndex | undefined,
  proxies: ReadonlyMap<string, string>,
): ArtPackIndex | undefined {
  if (proxies.size === 0) {
    return packs;
  }
  const merged = new Map<string, string>(packs ?? []);
  proxies.forEach((url, id) => merged.set(id, url));
  return Object.assign(merged, { printingsByName: packs?.printingsByName ?? NO_PRINTINGS });
}

/**
 * The loaded packs (undefined while they load) with proxy art merged in; a component re-renders when either arrives.
 * PROXY-ART: also lets the store fetch uploads through the signed-in session.
 */
export function useArtPacks(): ArtPackIndex | undefined {
  const packs = useSharedStore(artPackStore).value;
  const proxies = useSyncExternalStore(subscribeProxyArt, proxyArtSnapshot, proxyArtSnapshot);
  const client = useContext(WebClientContext);
  useEffect(() => {
    if (client) {
      setProxyArtFetcher((id) => client.request.session.getProxyArt(id));
    }
  }, [client]);
  return useMemo(() => withProxyArt(packs, proxies), [packs, proxies]);
}
