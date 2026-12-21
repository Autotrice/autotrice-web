import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';

import { server } from '@autotrice/data';
import { WebClientContext } from '@autotrice/data/react';
import {
  getArtPacks,
  proxyArtSnapshot,
  setArtPacksFolder,
  setProxyArtFetcher,
  subscribeProxyArt,
  type ArtPackIndex,
} from '@app/services';
import { useAppSelector } from '@app/store';

import { useNameImages } from './useNameImages';
import { createSharedStore, useSharedStore } from './useSharedStore';

/** ART-PACKS: the deployment's art packs, loaded once per page (see services/artPacks). */
export const artPackStore = createSharedStore<ArtPackIndex>(() => getArtPacks());

/** Starts loading the packs at boot, so they are in before a game draws its first card. */
export function preloadArtPacks(): void {
  artPackStore.whenReady().catch(() => undefined);
}

/**
 * ART-PACKS: loads the packs from the folder the server announces at login ([artpacks] url), so a client hosted
 * apart from its server (Cloudflare Pages) still shows them. Mounted once, in AppShell.
 */
export function useServerArtPacks(): void {
  const url = useAppSelector(server.Selectors.getArtPacksUrl);
  useEffect(() => {
    if (setArtPacksFolder(url)) {
      artPackStore.reset();
      artPackStore.whenReady().catch(() => undefined);
    }
  }, [url]);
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
 * Every component that draws a card picture calls this, so it also subscribes them to names resolving to a picture
 * (useNameImages): one render per resolved batch.
 */
export function useArtPacks(): ArtPackIndex | undefined {
  useNameImages();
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
