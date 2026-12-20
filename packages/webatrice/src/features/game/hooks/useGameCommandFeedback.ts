import { useCallback, useMemo } from 'react';
import { useStore } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Layers } from 'lucide-react';

import { games } from '@autotrice/data';
import { ZoneName, type WebClient } from '@autotrice/sockatrice';
import { usePushToast } from '@app/components';
import type { RootState } from '@app/store';

import { gameCommandErrorMessage } from './gameCommandErrorMessage';

export interface GameCommandFeedback {
  /** Toasts the reason a game command was refused. Pass as `onError`, or spread {@link commandOptions}. */
  reportRefused: (responseCode: number, what?: string) => void;
  /** `{ onError }` options for any `webClient.request.game.*` call that has no rollback of its own. */
  commandOptions: { onError: (responseCode: number) => void };
  /** Draws N cards for the local player: warns when the library is empty, and offers "Undo draw" afterwards. */
  drawCards: (gameId: number, count: number) => void;
  undoDraw: (gameId: number) => void;
}

/**
 * Shared feedback for `request.game.*` call sites: a refused command shows a toast with the server's reason
 * instead of failing silently. Outside a ToastProvider the toasts are no-ops.
 */
export function useGameCommandFeedback(webClient: WebClient): GameCommandFeedback {
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const store = useStore<RootState>();

  const reportRefused = useCallback(
    (responseCode: number, what?: string) => {
      const reason = gameCommandErrorMessage(t, responseCode);
      pushToast(what ? t('GameNoticeHost.commandRefused.withAction', { action: what, reason }) : reason, {
        severity: 'error',
        icon: AlertTriangle,
        sessionScoped: true,
      });
    },
    [pushToast, t],
  );

  const commandOptions = useMemo(
    () => ({ onError: (responseCode: number) => reportRefused(responseCode) }),
    [reportRefused],
  );

  const undoDraw = useCallback(
    (gameId: number) => {
      webClient.request.game.undoDraw(gameId, {
        onError: (code) => reportRefused(code, t('GameNoticeHost.action.undoDraw')),
      });
    },
    [webClient, reportRefused, t],
  );

  const drawCards = useCallback(
    (gameId: number, count: number) => {
      let libraryCount: number | undefined;
      try {
        const state = store.getState();
        const localPlayerId = games.Selectors.getLocalPlayerId(state, gameId);
        libraryCount =
          localPlayerId == null
            ? undefined
            : games.Selectors.getPlayer(state, gameId, localPlayerId)?.zones[ZoneName.DECK]?.cardCount;
      } catch {
        // Count unknown (store without a games slice): just send the draw.
      }
      if (libraryCount === 0) {
        // Still sent: the client's count can lag, and the server decides whether a draw does anything.
        pushToast(t('GameNoticeHost.libraryEmpty'), { severity: 'warning', icon: AlertTriangle, sessionScoped: true });
      }
      const drawn = libraryCount == null ? count : Math.min(count, libraryCount);
      webClient.request.game.drawCards(
        gameId,
        { number: count },
        {
          onSuccess: () =>
            pushToast(
              drawn < count
                ? t('GameNoticeHost.drewPartial', { count: drawn, requested: count })
                : t('GameNoticeHost.drew', { count: drawn }),
              {
                severity: drawn < count ? 'warning' : 'info',
                icon: Layers,
                sessionScoped: true,
                action: { label: t('GameNoticeHost.action.undoDraw'), onSelect: () => undoDraw(gameId) },
              },
            ),
          onError: (code) => reportRefused(code, t('GameNoticeHost.action.draw')),
        },
      );
    },
    [store, webClient, pushToast, reportRefused, undoDraw, t],
  );

  return { reportRefused, commandOptions, drawCards, undoDraw };
}
