import { useCallback, useRef } from 'react';

import type { RadialPoint } from '../radialGeometry';
import type { RadialBoundsGetter, RadialCommitResult, RadialOffer, RadialOption, RadialStep } from '../radialMenu.types';
import { asRadialStep } from '../radialPaging';
import { useRadialMenu } from '../useRadialMenu';
import { cardSelector, rectOf, type CardHit, type OpenedBy } from './radialGestureDom';
import type { RadialCardRef, RadialSource, ResolvedRadialSource, RadialSourceRegistry } from './radialSources';

/** How long deferred options may take to arrive before the loading chip is dropped. */
export const RADIAL_LOAD_TIMEOUT_MS = 5000;

interface UseRadialOpenerArgs {
  registry: RadialSourceRegistry;
  moreLabel: string;
  getBounds?: RadialBoundsGetter;
}

/** The menu itself and the one way it opens on a card: who opened it, what it offered, and where its picks go. */
export function useRadialOpener({ registry, moreLabel, getBounds }: UseRadialOpenerArgs) {
  // The source that offered the open menu's options, so a commit goes back to it.
  const openSourceRef = useRef<RadialSource | null>(null);
  const openedByRef = useRef<OpenedBy | null>(null);
  // What the last open resolved, and the ids of the options its deferred source loaded (they commit to that source).
  const openResolvedRef = useRef<ResolvedRadialSource | null>(null);
  const deferredIdsRef = useRef<Set<string>>(new Set());
  const menuTapRef = useRef(false);

  const provider = useCallback((card: RadialCardRef): RadialOffer | null => {
    const resolved = registry.resolve(card);
    openResolvedRef.current = resolved;
    // The deferred source's lead options (Tap/Untap) commit to it, like the options it loads.
    deferredIdsRef.current = new Set(resolved?.lead?.map((o) => o.id) ?? []);
    if (resolved) {
      openSourceRef.current = resolved.source;
    }
    if (!resolved) {
      return null;
    }
    return resolved.caption ? { options: resolved.options, caption: resolved.caption } : resolved.options;
  }, [registry]);
  // A step returned by a commit is asked in the same pop-out, and a press-and-release menu that asks more is answered
  // by clicking from then on: it behaves as a left-click menu (closes on a press outside it).
  const onCommit = useCallback((card: RadialCardRef, option: RadialOption): RadialCommitResult => {
    // The menu's own Tap chip taps through the same entry points: that tap must not ask again.
    menuTapRef.current = true;
    let next: RadialCommitResult;
    try {
      next = deferredIdsRef.current.has(option.id)
        ? openResolvedRef.current?.deferred?.onCommit(card, option)
        : openSourceRef.current?.onCommit(card, option);
    } finally {
      menuTapRef.current = false;
    }
    if (next && next.options.length > 0) {
      openedByRef.current = 'click';
    }
    return next;
  }, []);
  // The card left the board (or turned face down and lost its options): the menu goes.
  const isCardPresent = useCallback((card: RadialCardRef) => !!document.querySelector(cardSelector(card)), []);
  const controller = useRadialMenu<RadialCardRef>({ provider, onCommit, isCardPresent, moreLabel, getBounds });
  const { open, cancel, getSession, replaceOptions } = controller;

  const openAt = useCallback((
    hit: CardHit,
    by: OpenedBy,
    pointer: RadialPoint,
    takeFocus: boolean,
    initial?: RadialStep,
    tapNow?: () => void,
  ) => {
    const opened = open(hit.card, rectOf(hit.element), { pointer, takeFocus, ...(initial ? { initial } : {}) });
    openedByRef.current = opened ? by : null;
    const resolved = openResolvedRef.current;
    const session = getSession();
    if (opened && !initial && resolved?.deferred && session) {
      // The query fires here, once, for this card: never per rendered card and never before the pop-out opens.
      const { deferred, options } = resolved;
      const lead = resolved.lead ?? [];
      const primary = [...options.slice(0, resolved.primaryCount), ...lead];
      // Opened by a left click only for the deferred options: if none of them turns out usable, the pop-out closes and
      // the source does what a plain click does (nothing more, when the player taps by double-click).
      const clickFallback = by === 'click' && resolved.primaryCount === 0;
      const { openId } = session;
      // A query that never answers is dropped after a while: the loading chip goes (the pop-out closes if it held only that).
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (getSession()?.openId === openId) {
            replaceOptions(openId, primary);
          }
        }
      }, RADIAL_LOAD_TIMEOUT_MS);
      const loaded = deferred.load(hit.card).catch(() => null);
      void loaded.then((offer) => {
        clearTimeout(timer);
        if (settled) {
          return;
        }
        settled = true;
        const step = offer ? asRadialStep(offer) : null;
        const extra = step?.options ?? [];
        const current = getSession();
        if (current?.openId !== openId) {
          return;
        }
        if (clickFallback && current.history.length === 0 && extra.every((o) => o.disabled)) {
          cancel();
          menuTapRef.current = true;
          try {
            if (tapNow) {
              tapNow();
            } else {
              deferred.fallback?.(hit.card);
            }
          } finally {
            menuTapRef.current = false;
          }
          return;
        }
        deferredIdsRef.current = new Set([...lead, ...extra].map((o) => o.id));
        replaceOptions(openId, [...primary, ...extra]);
      });
    }
    return opened;
  }, [open, getSession, replaceOptions, cancel]);

  return { controller, openAt, openSourceRef, openedByRef, menuTapRef };
}

export type RadialOpener = ReturnType<typeof useRadialOpener>;
