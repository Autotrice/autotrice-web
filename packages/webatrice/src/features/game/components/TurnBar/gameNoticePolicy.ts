import { Event_GameLogNotice_NoticeType } from '@autotrice/sockatrice/generated';

import type { ToastSeverity } from '../../../../components/Toast/Toast';

export type NoticeTier = 'lethal' | 'prompt' | 'toast' | 'log';
export type NoticeAudience = 'all' | 'actor';

export interface NoticePolicyEntry {
  tier: NoticeTier;
  audience: NoticeAudience;
  toastSeverity?: ToastSeverity;
}

/**
 * Single declarative routing table for server `Event_GameLogNotice` events:
 * - `lethal`: Tier 1 persistent crimson board banner + seat badge (LethalAlertBanner)
 * - `prompt`: Tier 2 sticky bottom-left action tray (CommanderReturnBanner / HandSizeBanner / UndoResolveBanner)
 * - `toast`:  Tier 3 ephemeral feedback toast (GameNoticeHost via ToastProvider)
 * - `log`:    Tier 4 game log only (or paired with a low-profile Undo pill)
 */
export const GAME_NOTICE_POLICY: Partial<Record<Event_GameLogNotice_NoticeType, NoticePolicyEntry>> = {
  [Event_GameLogNotice_NoticeType.LIFE_LETHAL]: { tier: 'lethal', audience: 'all' },
  [Event_GameLogNotice_NoticeType.POISON_LETHAL]: { tier: 'lethal', audience: 'all' },
  [Event_GameLogNotice_NoticeType.COMMANDER_DAMAGE_LETHAL]: { tier: 'lethal', audience: 'all' },
  [Event_GameLogNotice_NoticeType.EMPTY_LIBRARY_DRAW]: { tier: 'lethal', audience: 'all' },

  [Event_GameLogNotice_NoticeType.COMMANDER_ZONE_CHANGE]: { tier: 'prompt', audience: 'actor' },
  [Event_GameLogNotice_NoticeType.HAND_SIZE_EXCEEDED]: { tier: 'prompt', audience: 'actor' },

  [Event_GameLogNotice_NoticeType.RESOLVE_REFUSED]: { tier: 'toast', audience: 'actor', toastSeverity: 'warning' },
  [Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED]: { tier: 'toast', audience: 'actor', toastSeverity: 'warning' },
  [Event_GameLogNotice_NoticeType.UNDO_DRAW_FAILED]: { tier: 'toast', audience: 'actor', toastSeverity: 'warning' },
  [Event_GameLogNotice_NoticeType.MANA_REFUSED]: { tier: 'toast', audience: 'actor', toastSeverity: 'warning' },
  [Event_GameLogNotice_NoticeType.UNDO_MANA_FAILED]: { tier: 'toast', audience: 'actor', toastSeverity: 'warning' },
  [Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED]: { tier: 'toast', audience: 'all', toastSeverity: 'info' },
  [Event_GameLogNotice_NoticeType.MONARCH_DRAW]: { tier: 'toast', audience: 'all', toastSeverity: 'info' },
  [Event_GameLogNotice_NoticeType.RESOLVE_UNDONE]: { tier: 'toast', audience: 'all', toastSeverity: 'info' },
  // Sent only to the stopper and the active player; nothing waits on it, so it is a plain info toast.
  [Event_GameLogNotice_NoticeType.PHASE_STOP]: { tier: 'toast', audience: 'all', toastSeverity: 'info' },

  [Event_GameLogNotice_NoticeType.CARD_RESOLVED]: { tier: 'log', audience: 'all' },
};

export function policyForGameNotice(noticeType: Event_GameLogNotice_NoticeType): NoticePolicyEntry {
  return GAME_NOTICE_POLICY[noticeType] ?? { tier: 'log', audience: 'all' };
}
