import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { usePromptCountdown, useServerPrompt } from '../../dialogs/ServerPromptDialog/useServerPrompt';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

/**
 * Board-bottom notice shown to everyone who is not answering the pending server prompt: who the resolve is
 * waiting on, how long is left, and a cancel for the caster, responder or a judge.
 */
export default function ServerPromptBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { prompt, timeReceived, canAnswer, canCancel, commands } = useServerPrompt();
  const secondsLeft = usePromptCountdown(prompt?.secondsLeft, timeReceived);
  const responderName = useAppSelector((state) =>
    gameId != null && prompt != null
      ? games.Selectors.getPlayer(state, gameId, prompt.responderPlayerId)?.properties.userInfo?.name
      : undefined,
  );

  // The responder has the dialog; the banner is for everyone else.
  if (prompt == null || commands == null || canAnswer) {
    return null;
  }

  const label = prompt.sourceCardName
    ? t('ServerPromptBanner.waitingCard', { player: responderName ?? '', card: prompt.sourceCardName })
    : t('ServerPromptBanner.waiting', { player: responderName ?? '' });

  const pill = (
    <span
      data-testid="server-prompt-banner"
      className={cx(
        'pointer-events-auto flex flex-wrap items-center gap-2 rounded-ui-md border border-accent/70',
        'bg-bg-surface/95 p-1 pl-2.5 shadow-lg backdrop-blur-sm text-[12px] font-medium text-text-primary',
      )}
    >
      <span className="truncate max-w-[440px]" title={label}>{label}</span>
      {secondsLeft != null && (
        <span className="text-text-muted">{t('ServerPromptBanner.secondsLeft', { count: secondsLeft })}</span>
      )}
      {canCancel && (
        <button
          type="button"
          className={cx(
            'h-7 rounded-ui-sm bg-accent/15 px-2.5 hover:bg-accent/25 board-motion transition-colors',
            GAME_FOCUS_RING,
          )}
          onClick={commands.cancel}
        >
          {t('ServerPromptBanner.cancel')}
        </button>
      )}
    </span>
  );

  if (inline) {
    return pill;
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap justify-start gap-2 max-sm:left-3"
    >
      {pill}
    </div>
  );
}
