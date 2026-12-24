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
} from '@app/services';
import { useAppSelector } from '@app/store';

import { useAppIcon } from './useAppIcon';

/**
 * Points the page's icon links at the server's icon, or back at the built-in ones index.html declares. Their `type`
 * and `sizes` describe the built-in files, so they are off while another image is shown.
 */
function syncHeadIconLinks(href: string): void {
  const links = document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]');
  links.forEach((link) => {
    for (const name of ['href', 'type', 'sizes']) {
      const key = `default-${name}`;
      if (!link.hasAttribute(`data-${key}`)) {
        link.setAttribute(`data-${key}`, link.getAttribute(name) ?? '');
      }
      const value = href ? (name === 'href' ? href : '') : link.getAttribute(`data-${key}`);
      if (value) {
        link.setAttribute(name, value);
      } else {
        link.removeAttribute(name);
      }
    }
  });
}

export function useAppIconSync(): void {
  const serverName = useAppSelector(server.Selectors.getName);
  const supportsServerIcon = useAppSelector(server.Selectors.getSupportsServerIcon);
  const serverIconHash = useAppSelector(server.Selectors.getServerIconHash);
  const liveServerIcon = useAppSelector(server.Selectors.getServerIcon);
  const webClient = useWebClient();
  const endpoint = webClient.socket?.connectedEndpoint;
  const src = useAppIcon();

  // A layout effect so the logo (AppLogo) paints the cached server icon on the first frame, not the built-in icon
  // and then a swap.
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
    syncHeadIconLinks(src);
  }, [src]);
}
