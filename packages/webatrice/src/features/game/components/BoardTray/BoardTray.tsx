import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { games } from '@cockatrice/datatrice';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';
import { useGameId } from '../ui/GameIdContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

export const TRAY_CARD_HEIGHT_VAR = '--tray-card-height';
export const TRAY_CARD_WIDTH_VAR = '--tray-card-width';
export const TRAY_CHROME_PX = 62;
/** The hide-hand button and its gap stacked above the hand on the mobile tier. */
export const TRAY_MOBILE_TOGGLE_PX = 32;

export function trayCardSize(trayHeight: number, extraChrome = 0): { height: number; width: number } {
  const height = Math.max(0, trayHeight - TRAY_CHROME_PX - extraChrome);
  return { height, width: Math.round((height * 72) / 102) };
}

export const TRAY_FLEX_ATTRIBUTE = 'data-tray-flex';
export const TRAY_HAND_MIN_PX = 160;
export const TRAY_DOCK_GAP_PX = 16;

export function trayKeepPx({ trayWidth, paddingRight, flexWidth, hasHand }: {
  trayWidth: number;
  paddingRight: number;
  flexWidth: number;
  hasHand: boolean;
}): number {
  return Math.ceil(trayWidth - paddingRight - flexWidth + (hasHand ? TRAY_HAND_MIN_PX : 0) + TRAY_DOCK_GAP_PX);
}

function measureTrayKeep(tray: HTMLElement, host: HTMLElement | null): number {
  const hand = tray.querySelector<HTMLElement>(`[${TRAY_FLEX_ATTRIBUTE}]`);
  const flex = hand ?? host;
  return trayKeepPx({
    trayWidth: tray.getBoundingClientRect().width,
    paddingRight: parseFloat(getComputedStyle(tray).paddingRight) || 0,
    flexWidth: flex?.getBoundingClientRect().width ?? 0,
    hasHand: hand !== null,
  });
}

const TRAY_STYLE = { paddingRight: 'calc(0.5rem + var(--chat-dock-footprint, 0px))' };

interface BoardTrayProps {
  hostRef: (el: HTMLDivElement | null) => void;
  onMouseDown?: (e: MouseEvent<HTMLDivElement>) => void;
  children?: ReactNode;
}

export default function BoardTray({ hostRef, onMouseDown, children }: BoardTrayProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const isLocalTurn = useAppSelector((state) => {
    if (gameId == null) {
      return false;
    }
    const activeId = games.Selectors.getActivePlayerId(state, gameId);
    const localId = games.Selectors.getLocalPlayerId(state, gameId);
    return localId != null && localId >= 0 && activeId === localId;
  });
  const { isMobile } = useGameViewportContext();
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const seatRef = useRef<HTMLDivElement | null>(null);
  const collapsed = isMobile && mobileCollapsed;
  const setHost = useCallback((el: HTMLDivElement | null) => {
    seatRef.current = el;
    hostRef(el);
  }, [hostRef]);

  useEffect(() => {
    const tray = trayRef.current;
    if (!tray || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const publish = () => tray.setAttribute('data-chat-dock-keep', String(measureTrayKeep(tray, seatRef.current)));
    publish();
    const resize = new ResizeObserver(publish);
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(tray);
      tray.querySelectorAll<HTMLElement>(`:scope > *, [${TRAY_FLEX_ATTRIBUTE}]`).forEach((el) => resize.observe(el));
      publish();
    };
    observeChildren();
    const children = new MutationObserver(observeChildren);
    children.observe(tray, { childList: true, subtree: true });
    return () => {
      resize.disconnect();
      children.disconnect();
    };
  }, []);

  useEffect(() => {
    const tray = trayRef.current;
    if (!tray) {
      return;
    }
    const root = document.documentElement;
    const apply = () => {
      const { height, width } = trayCardSize(tray.offsetHeight, isMobile ? TRAY_MOBILE_TOGGLE_PX : 0);
      root.style.setProperty(TRAY_CARD_HEIGHT_VAR, `${height}px`);
      root.style.setProperty(TRAY_CARD_WIDTH_VAR, `${width}px`);
    };
    apply();
    const clear = () => {
      root.style.removeProperty(TRAY_CARD_HEIGHT_VAR);
      root.style.removeProperty(TRAY_CARD_WIDTH_VAR);
    };
    if (typeof ResizeObserver === 'undefined') {
      return clear;
    }
    const ro = new ResizeObserver(apply);
    ro.observe(tray);
    return () => {
      ro.disconnect();
      clear();
    };
  }, [isMobile]);

  return (
    <div
      ref={trayRef}
      data-testid="board-tray"
      data-local-turn={isLocalTurn ? 'true' : undefined}
      data-mobile-hand-collapsed={collapsed || undefined}
      aria-label={t('BoardTray.label')}
      role="region"
      onMouseDown={onMouseDown}
      className={cx(
        'game__tray flex shrink-0 bg-bg-surface board-motion transition-colors',
        isLocalTurn ? 'border-t-2 border-t-accent' : 'border-t border-border-subtle',
        isMobile ? 'flex-col gap-1 px-2 py-1.5' : 'gap-2 p-2',
      )}
      style={TRAY_STYLE}
    >
      {isMobile && (
        <button
          type="button"
          data-testid="mobile-hand-toggle"
          aria-expanded={!collapsed}
          onClick={() => setMobileCollapsed((prev) => !prev)}
          className={cx(
            'flex h-7 w-full shrink-0 items-center justify-center gap-1.5 rounded-md border border-border-subtle',
            'bg-bg-elevated/80 px-2 text-xs font-semibold text-text-secondary hover:text-text-primary touch-manipulation',
            GAME_FOCUS_RING,
          )}
        >
          {collapsed
            ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{collapsed ? t('BoardTray.showHand') : t('BoardTray.hideHand')}</span>
        </button>
      )}
      <div
        ref={setHost}
        className={cx('flex min-h-0 min-w-0 flex-1', collapsed && 'hidden')}
        data-testid="board-tray-seat"
      />
      {!collapsed && children}
    </div>
  );
}
