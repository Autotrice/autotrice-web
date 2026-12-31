import { useRef, useState } from 'react';
import { ChessKing, ChevronDown, Compass, Landmark } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { Command_SetDesignation_Designation } from '@autotrice/sockatrice/generated';
import { useAppSelector } from '@app/store';
import { type MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { useCommanderCommands } from '../ui/GameBoardCell/useCommanderCommands';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { ContextMenuPopup, type ContextMenuItem } from '../context-menus/ContextMenu/ContextMenu';

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] text-text-primary',
);
const actionClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-accent/50 bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] font-medium text-text-primary hover:border-accent board-motion transition-colors',
  GAME_FOCUS_RING,
);

/**
 * Commander-rules / automation designation status in the turn bar: compact icon chips showing who
 * holds the monarch, the initiative, and the city's blessing. Claim and clear actions share one
 * Designations menu so the bar stays narrow as more designations are added (#146).
 */
export default function CommanderStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const { localPlayerId, isSpectator, isJudge } = useLocalIdentity();
  const commands = useCommanderCommands(localPlayerId);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const commanderRules = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.commanderRules ?? false : false,
  );
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false,
  );
  const activePlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActivePlayerId(state, gameId) : undefined,
  );
  // What is on top of the stack is resolving, and so is an effect still waiting on an answer.
  const resolvingIsMine = useAppSelector((state) => gameId != null
    && (games.Selectors.getStackOrder(state, gameId)?.at(-1)?.playerId === localPlayerId
      || games.Selectors.getServerPrompt(state, gameId)?.prompt.casterPlayerId === localPlayerId));
  const seated = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined,
  );
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );

  if (gameId == null || (!commanderRules && !automateCardEffects)) {
    return null;
  }
  const canAct = !readOnly && !isSpectator && started && !localConceded && commands != null;
  const nameOf = (playerId: number) => {
    const player = seated?.find((p) => p.properties.playerId === playerId);
    return player?.properties.userInfo?.name ?? t('GameLog.player.number', { id: playerId });
  };
  const monarch = seated?.find((p) => p.properties.monarch)?.properties.playerId;
  const initiative = seated?.find((p) => p.properties.initiative)?.properties.playerId;
  const blessedIds = seated
    ?.filter((p) => p.properties.citysBlessing)
    .map((p) => p.properties.playerId) ?? [];
  const localHasBlessing = localPlayerId != null && blessedIds.includes(localPlayerId);

  const designations = commanderRules
    ? [
      {
        key: 'monarch',
        Icon: ChessKing,
        holder: monarch,
        designation: Command_SetDesignation_Designation.MONARCH,
        name: t('CommanderStatus.monarch'),
        claimLabel: t('CommanderStatus.claim.monarch'),
        clearLabel: t('CommanderStatus.clear.monarch'),
      },
      {
        key: 'initiative',
        Icon: Compass,
        holder: initiative,
        designation: Command_SetDesignation_Designation.INITIATIVE,
        name: t('CommanderStatus.initiative'),
        claimLabel: t('CommanderStatus.claim.initiative'),
        clearLabel: t('CommanderStatus.clear.initiative'),
      },
    ]
    : [];

  const blessingName = t('CommanderStatus.blessing');
  // The server's rule for monarch and initiative (`cmdSetDesignation`): the active player, the holder or a judge; a
  // player may also take it for themselves while something they control is resolving.
  const actsOnDesignations = isJudge || activePlayerId === localPlayerId;
  const menuItems: ContextMenuItem[] = canAct
    ? [
      ...designations.flatMap(({ holder, designation, claimLabel, clearLabel }) => [
        ...((actsOnDesignations || resolvingIsMine) && holder !== localPlayerId
          ? [{ label: claimLabel, onClick: () => commands.claim(designation) }]
          : []),
        ...(holder != null && (actsOnDesignations || holder === localPlayerId)
          ? [{ label: clearLabel, onClick: () => commands.clear(designation) }]
          : []),
      ]),
      ...(localHasBlessing
        ? [{
          label: t('CommanderStatus.clear.blessing'),
          onClick: () => commands.clearSelf(Command_SetDesignation_Designation.CITYS_BLESSING),
        }]
        : [{
          label: t('CommanderStatus.claim.blessing'),
          onClick: () => commands.claim(Command_SetDesignation_Designation.CITYS_BLESSING),
        }]),
    ]
    : [];

  return (
    <div
      className="flex min-w-0 shrink-0 items-center gap-1.5"
      role="group"
      aria-label={t('CommanderStatus.label')}
    >
      {designations.map(({ key, Icon, holder, name }) => holder != null && (
        <span
          key={key}
          className={chipClass}
          title={`${name}: ${nameOf(holder)}`}
          data-testid={`commander-status-${key}`}
        >
          <Icon className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="sr-only">{`${name} `}</span>
          <span className="max-w-[76px] truncate font-medium">{nameOf(holder)}</span>
        </span>
      ))}
      {blessedIds.length > 0 && (
        <span
          className={chipClass}
          title={`${blessingName}: ${blessedIds.map(nameOf).join(', ')}`}
          data-testid="commander-status-blessing"
        >
          <Landmark className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="sr-only">{`${blessingName} `}</span>
          <span className="max-w-[92px] truncate font-medium">
            {blessedIds.length === 1 ? nameOf(blessedIds[0]) : `${nameOf(blessedIds[0])} +${blessedIds.length - 1}`}
          </span>
        </span>
      )}
      {menuItems.length > 0 && (
        <button
          ref={menuButtonRef}
          type="button"
          className={actionClass}
          aria-haspopup="menu"
          aria-expanded={menuAnchor != null}
          aria-label={t('CommanderStatus.menu')}
          title={t('CommanderStatus.menu')}
          data-testid="commander-status-menu"
          onClick={(event) => setMenuAnchor({ rect: event.currentTarget.getBoundingClientRect(), placement: 'below' })}
        >
          {commanderRules
            ? <ChessKing className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            : <Landmark className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
          <ChevronDown className="h-3 w-3 shrink-0 text-text-muted" aria-hidden="true" />
        </button>
      )}
      {menuAnchor != null && (
        <ContextMenuPopup
          items={menuItems}
          anchor={menuAnchor}
          label={t('CommanderStatus.menu')}
          onClose={() => setMenuAnchor(null)}
          triggerRef={menuButtonRef}
        />
      )}
    </div>
  );
}
