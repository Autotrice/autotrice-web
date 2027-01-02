import { useStore } from 'react-redux';
import { AlertTriangle, ChessKing, Hand, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType } from '@autotrice/sockatrice/generated';
import { usePushToast } from '@app/components';
import { useReduxEffect } from '@app/hooks';
import { costTextInWords, phaseLabel } from '@app/utils';
import type { RootState } from '@app/store';

import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { policyForGameNotice } from './gameNoticePolicy';

interface GameLogNoticePayload {
  gameId: number;
  playerId: number;
  noticeType: Event_GameLogNotice_NoticeType;
  details?: {
    cardId: number;
    cardName: string;
    zoneName: string;
    value: number;
    reason: string;
    moveNotice?: boolean;
  };
}

/**
 * Tier 3 notification host: listens for `Event_GameLogNotice` actions on the active game and
 * pushes ephemeral toasts for notices classified as `tier: 'toast'` in `GAME_NOTICE_POLICY`.
 * Silent during read-only replay playback.
 */
export default function GameNoticeHost(): null {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const pushToast = usePushToast();
  const store = useStore<RootState>();

  useReduxEffect<GameLogNoticePayload>((action) => {
    if (readOnly || gameId == null || action.payload.gameId !== gameId) {
      return;
    }
    const { playerId, noticeType, details } = action.payload;
    const policy = policyForGameNotice(noticeType);
    if (policy.tier !== 'toast') {
      return;
    }
    const state = store.getState();
    const localPlayerId = games.Selectors.getLocalPlayerId(state, gameId);
    if (policy.audience === 'actor' && playerId !== localPlayerId) {
      return;
    }

    const actorName = games.Selectors.getPlayer(state, gameId, playerId)?.properties.userInfo?.name
      ?? t('GameLog.player.number', { id: playerId });
    const cardName = details?.cardName ?? '';
    const reason = costTextInWords(details?.reason ?? '', t, cardName);
    const severity = policy.toastSeverity ?? 'info';

    switch (noticeType) {
      case Event_GameLogNotice_NoticeType.RESOLVE_REFUSED:
        if (details?.moveNotice ?? games.isMoveNoticeReason(details?.reason ?? '')) {
          pushToast(
            cardName
              ? t('GameNoticeHost.moveNotice', { card: cardName, reason })
              : t('GameNoticeHost.moveNoticeHidden', { reason }),
            { severity, icon: AlertTriangle, sessionScoped: true },
          );
          break;
        }
        pushToast(
          cardName
            ? t('GameNoticeHost.resolveRefused', { card: cardName, reason })
            : t('GameNoticeHost.resolveRefusedGeneric', { reason }),
          { severity, icon: AlertTriangle, sessionScoped: true },
        );
        break;
      case Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED:
        pushToast(
          cardName
            ? t('GameNoticeHost.undoResolveFailed', { card: cardName, reason })
            : t('GameNoticeHost.undoResolveFailedGeneric', { reason }),
          { severity, icon: AlertTriangle, sessionScoped: true },
        );
        break;
      case Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED:
        pushToast(t('GameNoticeHost.undoDrawFailed'), {
          severity,
          icon: AlertTriangle,
          sessionScoped: true,
        });
        break;
      case Event_GameLogNotice_NoticeType.MONARCH_DRAW:
        pushToast(t('GameNoticeHost.monarchDraw', { actor: actorName }), {
          severity,
          icon: ChessKing,
          sessionScoped: true,
        });
        break;
      case Event_GameLogNotice_NoticeType.RESOLVE_UNDONE:
        pushToast(t('GameNoticeHost.resolveUndone', { actor: actorName, card: cardName }), {
          severity,
          icon: RotateCcw,
          sessionScoped: true,
        });
        break;
      case Event_GameLogNotice_NoticeType.MANA_REFUSED:
        pushToast(
          cardName
            ? t('GameNoticeHost.manaRefused', { card: cardName, reason })
            : t('GameNoticeHost.manaRefusedGeneric', { reason }),
          { severity, icon: AlertTriangle, sessionScoped: true },
        );
        break;
      case Event_GameLogNotice_NoticeType.UNDO_MANA_FAILED:
        pushToast(
          cardName
            ? t('GameNoticeHost.undoManaFailed', { card: cardName, reason })
            : t('GameNoticeHost.undoManaFailedGeneric', { reason }),
          { severity, icon: AlertTriangle, sessionScoped: true },
        );
        break;
      case Event_GameLogNotice_NoticeType.PHASE_STOP:
        pushToast(
          t('GameNoticeHost.phaseStop', {
            actor: actorName,
            phase: phaseLabel(t, details?.value ?? -1, 'title'),
          }),
          { severity, icon: Hand, sessionScoped: true },
        );
        break;
      case Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED:
        pushToast(t('GameNoticeHost.triggerFloodCapped', { count: details?.value ?? 0 }), {
          severity,
          icon: AlertTriangle,
          sessionScoped: true,
        });
        break;
      default:
        break;
    }
  }, games.Types.GAME_LOG_NOTICE, [gameId, readOnly, pushToast, store, t]);

  return null;
}
