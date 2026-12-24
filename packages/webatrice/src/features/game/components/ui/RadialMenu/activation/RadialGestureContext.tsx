import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import RadialMenu from '../RadialMenu';
import type { RadialOption } from '../radialMenu.types';
import type { RadialActivationMode } from './radialModes';
import RequiredDecisionPopOuts from './RequiredDecisionPopOuts';
import { createRequiredDecisionStore, RequiredDecisionContext } from './requiredDecisions';
import { createSeatDecisionStore, SeatDecisionContext } from './seatDecisions';
import type { RadialCardRef, RadialSource } from './radialSources';
import { useRadialGestures, type RadialGestures, type UseRadialGesturesArgs } from './useRadialGestures';

/**
 * What card surfaces and menus need. Leaves out the open menu's session, which changes on every highlight: seats
 * consume this, and must not re-render while a menu is being dragged around.
 */
export type RadialGestureApi = Pick<RadialGestures, 'mode' | 'registry' | 'claimCardClick' | 'claimCardDoubleClick' | 'requestTap'
  | 'isMenuTap' | 'closeOwnMenu'
>;

const RadialGestureContext = createContext<RadialGestureApi | null>(null);

export interface RadialGestureProviderProps extends Omit<UseRadialGesturesArgs, 'isBlocked' | 'moreLabel'> {
  /** A target pick is pending: it owns card presses, so no menu opens. */
  blocked: boolean;
  /**
   * Filled with the live gestures, for the board's own listeners above this provider (its mousedown runs the radial
   * gesture before the arrow drag; the touch context menu skips presses the radial gesture took).
   */
  bridge: MutableRefObject<RadialGestures | null>;
  children: ReactNode;
}

/**
 * Owns the board's radial gestures and renders the menu. The open menu's state lives here, not in GameBoard, so a
 * highlight change re-renders only this provider and the ring (its children are unchanged elements). Outside a game
 * there is no provider: the hooks below fall back to "no radial menu" so seats and menus render as before.
 */
export function RadialGestureProvider({ blocked, bridge, children, ...args }: RadialGestureProviderProps) {
  const { t } = useTranslation();
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const isBlocked = useCallback(() => blockedRef.current, []);
  const value = useRadialGestures({ ...args, isBlocked, moreLabel: t('RadialMenu.more') });
  bridge.current = value;
  // Again after commit: StrictMode's simulated unmount clears it, and nothing renders before the next gesture.
  useLayoutEffect(() => {
    bridge.current = value;
    return () => {
      bridge.current = null;
    };
  }, [bridge, value]);
  const { mode, registry, claimCardClick, claimCardDoubleClick, requestTap, isMenuTap, closeOwnMenu } = value;
  const api = useMemo<RadialGestureApi>(
    () => ({ mode, registry, claimCardClick, claimCardDoubleClick, requestTap, isMenuTap, closeOwnMenu }),
    [mode, registry, claimCardClick, claimCardDoubleClick, requestTap, isMenuTap, closeOwnMenu],
  );
  const [decisionStore] = useState(createRequiredDecisionStore);
  const [seatStore] = useState(createSeatDecisionStore);
  const { open, dismiss, session } = value.controller;
  const gestureMenuOpen = session !== null && !session.required;
  return (
    <RadialGestureContext.Provider value={api}>
      <RequiredDecisionContext.Provider value={decisionStore}>
        <SeatDecisionContext.Provider value={seatStore}>
          {children}
        </SeatDecisionContext.Provider>
        <RequiredDecisionPopOuts
          store={decisionStore}
          seatStore={seatStore}
          open={open}
          dismiss={dismiss}
          busy={gestureMenuOpen}
        />
      </RequiredDecisionContext.Provider>
      <RadialMenu controller={value.controller} label={t('RadialMenu.label')} backLabel={t('RadialMenu.back')} />
    </RadialGestureContext.Provider>
  );
}

/** The gesture layer's card-facing half, or null outside a game. */
export function useRadialGestureContext(): RadialGestureApi | null {
  return useContext(RadialGestureContext);
}

/** The gesture that opens the pop-out; null outside a game. */
export function useRadialActivationMode(): RadialActivationMode | null {
  return useContext(RadialGestureContext)?.mode ?? null;
}

/**
 * Offers radial options for cards while the calling component is mounted (pass null to offer none). The latest
 * `source` is always the one asked, so it may close over fresh state without re-registering. Earlier registrations
 * win when two sources both have options for a card.
 */
export function useRegisterRadialSource(source: RadialSource | null): void {
  const gestures = useContext(RadialGestureContext);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const registry = gestures?.registry;
  const offering = source !== null;
  useEffect(() => {
    if (!registry || !offering) {
      return undefined;
    }
    return registry.register({
      options: (card: RadialCardRef) => sourceRef.current?.options(card) ?? null,
      ...(offering ? { deferred: {
        applies: (card: RadialCardRef) => sourceRef.current?.deferred?.applies(card) ?? false,
        asksOnTap: (card: RadialCardRef) => sourceRef.current?.deferred?.asksOnTap?.(card) ?? true,
        get loadingLabel() {
          return sourceRef.current?.deferred?.loadingLabel ?? '';
        },
        load: async (card: RadialCardRef) => sourceRef.current?.deferred?.load(card) ?? null,
        lead: (card: RadialCardRef) => sourceRef.current?.deferred?.lead?.(card) ?? [],
        fallback: (card: RadialCardRef) => sourceRef.current?.deferred?.fallback?.(card),
        onCommit: (card: RadialCardRef, option: RadialOption) => sourceRef.current?.deferred?.onCommit(card, option),
      } } : {}),
      onCommit: (card, option) => sourceRef.current?.onCommit(card, option),
      confirmOption: (option) => sourceRef.current?.confirmOption?.(option) ?? false,
    });
  }, [registry, offering]);
}
