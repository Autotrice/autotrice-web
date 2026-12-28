import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';

import { ScryfallImageSize, games } from '@autotrice/data';
import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';
import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName } from '@app/services';
import { useAppSelector } from '@app/store';

import { cx } from '@app/utils';

import { COMMAND_ZONE } from '../../components/ui/GameBoardCell/useCommanderCommands';
import { useGameId } from '../../components/ui/GameIdContext';
import UndercityCardMap from '../../components/ui/Undercity/UndercityCardMap';
import UndercityMap, { type UndercityChoiceRoom } from '../../components/ui/Undercity/UndercityMap';
import {
  UNDERCITY_CARD_NAME,
  UNDERCITY_OPTION_GROUP,
  getCurrentUndercityRoom,
  parseDungeonOptionLabel,
  roomIdFromName,
  type UndercityRoomId,
} from '../../components/ui/Undercity/undercityData';

export function isUndercityPrompt(prompt: ServerInfo_Prompt): boolean {
  if (prompt.options.some((o) => o.group === UNDERCITY_OPTION_GROUP)) {
    return true;
  }
  return prompt.text.toLowerCase().includes('undercity');
}

export interface UndercityPromptSectionProps {
  prompt: ServerInfo_Prompt;
  selected: readonly number[];
  hoveredOption: number | null;
  hoveredRoom?: UndercityRoomId | null;
  onToggleOption: (index: number) => void;
  onHoverRoom: (roomId: UndercityRoomId | null) => void;
}

export default function UndercityPromptSection({
  prompt,
  selected,
  hoveredOption,
  hoveredRoom = null,
  onToggleOption,
  onHoverRoom,
}: UndercityPromptSectionProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const artPacks = useArtPacks();
  const [showCard, setShowCard] = useState(true);
  const [artFailed, setArtFailed] = useState(false);

  const commandZone = useAppSelector((state) => (
    gameId != null
      ? games.Selectors.getGame(state, gameId)?.players[prompt.responderPlayerId]?.zones[COMMAND_ZONE]
      : undefined
  ));

  const activeCard = useMemo(() => {
    if (!commandZone) {
      return undefined;
    }
    for (const id of commandZone.order) {
      const card = commandZone.byId[id];
      if (card?.name === UNDERCITY_CARD_NAME) {
        return card;
      }
    }
    return undefined;
  }, [commandZone]);
  const currentRoom = useMemo(() => {
    if (!activeCard) {
      return null;
    }
    return getCurrentUndercityRoom({
      counters: activeCard.counterList,
      annotation: activeCard.annotation || undefined,
    });
  }, [activeCard]);

  const choices: UndercityChoiceRoom[] = useMemo(() => {
    const mapped: UndercityChoiceRoom[] = [];
    prompt.options.forEach((opt, index) => {
      const { roomName, description } = parseDungeonOptionLabel(opt.label);
      const roomId = roomIdFromName(roomName);
      if (roomId != null) {
        mapped.push({
          roomId,
          optionIndex: index,
          selected: selected.includes(index),
          description,
        });
      }
    });
    return mapped;
  }, [prompt.options, selected]);

  const hoveredOptionRoom = useMemo(() => {
    if (hoveredOption == null || hoveredOption < 0 || hoveredOption >= prompt.options.length) {
      return null;
    }
    const { roomName } = parseDungeonOptionLabel(prompt.options[hoveredOption].label);
    return roomIdFromName(roomName);
  }, [hoveredOption, prompt.options]);

  const cardSrc = cardImageUrlByIdOrExactName(
    { name: UNDERCITY_CARD_NAME, scryfallId: activeCard?.providerId ?? '' },
    ScryfallImageSize.Large,
    artPacks,
  );
  const optionByRoom = new Map<UndercityRoomId, number>(choices.map((c) => [c.roomId, c.optionIndex]));

  if (!artFailed) {
    return (
      <div
        className="flex flex-col gap-2 rounded-ui border border-accent/40 bg-bg-sunken/70 p-2.5"
        data-testid="undercity-prompt-section"
      >
        <span className="text-xs font-semibold text-accent">{t('ServerPromptDialog.undercityMapHint')}</span>
        <UndercityCardMap
          src={cardSrc}
          currentRoom={currentRoom}
          choosable={choices.map((c) => c.roomId)}
          selectedRooms={choices.filter((c) => c.selected).map((c) => c.roomId)}
          onChoose={(roomId) => {
            const index = optionByRoom.get(roomId);
            if (index != null) {
              onToggleOption(index);
            }
          }}
          onHoverRoom={onHoverRoom}
          onError={() => setArtFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-ui border border-accent/40 bg-bg-sunken/70 p-2.5"
      data-testid="undercity-prompt-section"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-accent">{t('ServerPromptDialog.undercityMapHint')}</span>
        <button
          type="button"
          onClick={() => setShowCard((prev) => !prev)}
          className={cx(
            'inline-flex items-center gap-1 rounded-ui-sm border border-border-subtle',
            'bg-bg-elevated px-2 py-0.5 text-[11px] font-medium text-text-secondary',
            'hover:border-accent/60 hover:text-text-primary',
          )}
        >
          {showCard ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
          {t(showCard ? 'Undercity.hideCard' : 'Undercity.showCard')}
        </button>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="min-w-0 flex-1">
          <UndercityMap
            variant="full"
            currentRoom={currentRoom}
            choices={choices}
            hoveredChoiceRoom={hoveredOptionRoom ?? hoveredRoom}
            onSelectChoice={onToggleOption}
            onHoverChoice={onHoverRoom}
          />
        </div>
        {showCard && (
          <div className="mx-auto w-[150px] shrink-0 sm:mx-0">
            <CardImage
              src={cardImageUrlByIdOrExactName(
                { name: UNDERCITY_CARD_NAME, scryfallId: activeCard?.providerId ?? '' },
                ScryfallImageSize.Normal,
                artPacks,
              )}
              name={UNDERCITY_CARD_NAME}
              className="w-full rounded-md border border-border-subtle shadow-sm"
            />
          </div>
        )}
      </div>
    </div>
  );
}
