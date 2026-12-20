import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { Avatar } from '@app/components';
import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import { useGameId } from '../../components/ui/GameIdContext';
import { avatarSrc } from '../../utils/avatarSrc';
import { ZoneCardCell } from '../shared/ZoneCardCell';
import { usePromptSelection } from './promptSelection';
import PromptActions from './PromptActions';
import { PROMPT_PRIMARY_BUTTON } from './promptStyles';

/** A PICK_CARDS option that names a player (player_id set, no card). */
const isPlayerOption = (option: ServerInfo_Prompt['options'][number]) => option.card == null && option.playerId >= 0
  && option.cardId < 0;

/**
 * PICK_CARDS: the server-listed cards and players, selected by click, within the prompt's min/max (both kinds
 * count). While the prompt is open a click on a listed player's life block also picks that player.
 */
export default function CardPickBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  const { t } = useTranslation();
  const { selected, toggle, valid, limits } = usePromptSelection(prompt.min, prompt.max);
  const gameId = useGameId();
  const players = useAppSelector((state) => (gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined));

  const playerIndexes = useMemo(() => {
    const map = new Map<number, number>();
    prompt.options.forEach((option, index) => {
      if (isPlayerOption(option) && !map.has(option.playerId)) {
        map.set(option.playerId, index);
      }
    });
    return map;
  }, [prompt.options]);

  // Seat picking: the life block carries data-arrow-target-player-id (the same hook arrows aim with). Capture the
  // click so it picks the player instead of, say, adding life.
  useEffect(() => {
    if (playerIndexes.size === 0) {
      return undefined;
    }
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element
        ? e.target.closest('[data-arrow-target-kind="player"]')
        : null;
      const index = target ? playerIndexes.get(Number(target.getAttribute('data-arrow-target-player-id'))) : undefined;
      if (index != null) {
        e.preventDefault();
        e.stopPropagation();
        toggle(index);
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  });

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-cards">
      <p className="text-xs text-text-muted">
        {t('ServerPromptDialog.chooseRange', { min: limits.min, max: limits.max, count: selected.length })}
      </p>
      <div className="flex flex-wrap gap-2">
        {prompt.options.map((option, index) => {
          if (isPlayerOption(option)) {
            const player = players?.[option.playerId];
            const name = player?.properties.userInfo?.name || option.label || String(option.playerId);
            const picked = selected.includes(index);
            return (
              <button
                key={index}
                type="button"
                data-testid={`server-prompt-player-${option.playerId}`}
                aria-label={name}
                aria-pressed={picked}
                onClick={() => toggle(index)}
                className={[
                  'flex shrink-0 items-center gap-2 rounded-md border px-3 py-2 text-sm text-text-primary',
                  picked ? 'border-accent bg-accent/10 ring-2 ring-accent' : 'border-border-subtle hover:bg-bg-elevated',
                ].join(' ')}
              >
                <Avatar name={name} size={28} src={avatarSrc(player?.properties.userInfo?.avatarBmp) ?? undefined} />
                <span>{name}</span>
              </button>
            );
          }
          const name = option.card?.name || option.label;
          const card = { id: String(option.card?.id ?? option.cardId), name, scryfallId: option.card?.providerId ?? '' };
          return (
            <ZoneCardCell
              key={index}
              card={card}
              className="shrink-0"
              selected={selected.includes(index)}
              interaction={{
                role: 'button',
                tabIndex: 0,
                'aria-label': name,
                'aria-pressed': selected.includes(index),
                onClick: () => toggle(index),
                onKeyDown: (e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggle(index);
                  }
                },
              }}
            />
          );
        })}
      </div>
      <PromptActions>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!valid} onClick={() => onAnswer([...selected])}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
