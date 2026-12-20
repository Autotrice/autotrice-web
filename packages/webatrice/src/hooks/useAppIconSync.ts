import { useEffect, useLayoutEffect } from 'react';

import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import {
  clearCachedServerIcon,
  loadCachedServerIcon,
  loadLastServerIconScope,
  pngBytesToDataUrl,
  saveCachedServerIcon,
  serverIconScope,
  setServerDefaultIcon,
  setUserCustomIcon,
} from '@app/services';
import { useAppSelector } from '@app/store';

import { useAppIcon } from './useAppIcon';
import { usePreference } from './useSettings';

const DEFAULT_FAVICON_HREF = '/favicon.ico';
const DEFAULT_APPLE_TOUCH_HREF = 'logo192.png';

function syncHeadIconLinks(href: string, defaultFallback: string, relSelector: string): void {
  if (typeof document === 'undefined' || !document.head) {
    return;
  }
  const links = document.head.querySelectorAll<HTMLLinkElement>(relSelector);
  links.forEach((link) => {
    if (!link.dataset.defaultHref) {
      link.dataset.defaultHref = link.getAttribute('href') ?? defaultFallback;
    }
    link.href = href || link.dataset.defaultHref;
  });
}

export function useAppIconSync(): void {
  const customIcon = usePreference('customIcon');
  const serverName = useAppSelector(server.Selectors.getName);
  const supportsServerIcon = useAppSelector(server.Selectors.getSupportsServerIcon);
  const serverIconHash = useAppSelector(server.Selectors.getServerIconHash);
  const liveServerIcon = useAppSelector(server.Selectors.getServerIcon);
  const webClient = useWebClient();
  const endpoint = webClient.socket?.connectedEndpoint;
  const { src, source } = useAppIcon();

  // Layout effects so the logo (AppLogo) paints the custom or cached server icon on the first frame, not the
  // built-in logo and then a swap.
  useLayoutEffect(() => {
    setUserCustomIcon(customIcon ?? '');
  }, [customIcon]);

  useLayoutEffect(() => {
    const scope = endpoint ? serverIconScope(endpoint) : loadLastServerIconScope();
    const cached = loadCachedServerIcon(scope);
    if (cached && (!serverIconHash || cached.hash === serverIconHash)) {
      setServerDefaultIcon(cached.url);
    }
  }, [endpoint, serverIconHash]);

  useEffect(() => {
    if (!supportsServerIcon) {
      if (serverName !== null) {
        setServerDefaultIcon('');
      }
      return;
    }

    const scope = serverIconScope(endpoint);
    if (!serverIconHash) {
      clearCachedServerIcon(scope);
      setServerDefaultIcon('');
      return;
    }

    if (liveServerIcon && liveServerIcon.hash === serverIconHash) {
      saveCachedServerIcon(scope, liveServerIcon.hash, liveServerIcon.dataUrl);
      setServerDefaultIcon(liveServerIcon.dataUrl);
      return;
    }

    const cached = loadCachedServerIcon(scope);
    if (cached && cached.hash === serverIconHash) {
      setServerDefaultIcon(cached.url);
      return;
    }

    let cancelled = false;
    void webClient.request.session.getServerIcon().then((result) => {
      if (cancelled || result.kind !== 'ok') {
        return;
      }
      const resolvedUrl = result.image?.length ? pngBytesToDataUrl(result.image) : (result.url ?? '');
      if (result.hash && resolvedUrl) {
        saveCachedServerIcon(scope, result.hash, resolvedUrl);
        setServerDefaultIcon(resolvedUrl);
      } else {
        clearCachedServerIcon(scope);
        setServerDefaultIcon('');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [endpoint, liveServerIcon, serverIconHash, serverName, supportsServerIcon, webClient]);

  useEffect(() => {
    const nextHref = source === 'builtin' ? '' : src;
    syncHeadIconLinks(nextHref, DEFAULT_FAVICON_HREF, 'link[rel="icon"]');
    syncHeadIconLinks(nextHref, DEFAULT_APPLE_TOUCH_HREF, 'link[rel="apple-touch-icon"]');
  }, [source, src]);
}
