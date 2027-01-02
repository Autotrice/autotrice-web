import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { usePreference } from '@app/hooks';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { usePushToast } from '@app/components';
import { useReportIssue } from '@app/dialogs';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useCombat } from '../../../hooks/useCombat';
import { useGameId } from '../../ui/GameIdContext';
import { useGameActionsLocked } from '../../ui/GameReadOnlyContext';
import { useActivateAbilityCommands } from '../../ui/GameBoardCell/useActivateAbilityCommands';
import { COMMAND_ZONE } from '../../ui/GameBoardCell/useCommanderCommands';
import type { BattlefieldCardOps } from '../../ui/PlayerBoard/useBattlefieldCardOps';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from '../../ui/PlayerBoard/PlayerSeatContext';
import {
  describeLandSearchTarget,
  resolveFetchlandSpec,
} from '../../ui/SeatCard/landSearchRules';
import { queryClientRuleSupport } from '../../ui/SeatCard/clientCardRules';
import { isLethalDamage } from '../../ui/SeatCard/damage';
import { changeArtStore } from '../../../dialogs/ChangeArtDialog/changeArtStore';
import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { ignoreSearchBanCost } from './ignoreEffectCost';
import { useActivateEntries } from './useActivateEntries';
import { buildCardContextMenu, buildOpponentCardMenu } from '../CardContextMenu/cardContextMenu.model';
import { faceBasePT, metaForFace } from '../CardContextMenu/castFaces';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';
import { useCardSupportTokens } from './useCardSupportTokens';
import { buildRelatedActionItems } from '../CardContextMenu/relatedCardActions';

export default function BattlefieldCardMenu() {
  const { t } = useTranslation();
  const {
    battlefieldDisplayList,
    cardMetaByName,
    isSelf,
    playerId,
    seat,
    tokenMetaByName,
  } = useSeatZonesContext();
  const {
    cardCommands,
    closeSeatCardMenu,
    menuShortcut,
    relatedViewItemsFor,
    tapsForManaOnServer,
  } = useSeatCommandsContext();
  const {
    cardContextMenu,
    cardOps,
    landSearch,
  } = useSeatInteractionContext();
  const annotateTokens = usePreference('annotateTokens');
  const combat = useCombat();
  const { openBugReport } = useReportIssue();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const pushToast = usePushToast();
  const activateAbilityCommands = useActivateAbilityCommands(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const spectator = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.spectator ?? false : false,
  );
  const card = cardContextMenu ? battlefieldDisplayList.find((bc) => boardCardKey(bc, playerId) === cardContextMenu.cardId) : undefined;
  // Another player's card attached here gets no id: sent from this board, it would name one of this player's cards.
  const ownCard = card && isOwnBoardCard(card, playerId) ? card : undefined;
  const cardIdNum = ownCard ? Number(ownCard.id) : NaN;
  const activateTarget = useMemo(
    () => (ownCard
      ? { cardId: cardIdNum, name: ownCard.name, faceDown: ownCard.faceDown ?? false, counters: ownCard.counters }
      : undefined),
    [ownCard, cardIdNum],
  );
  const supportTokens = useCardSupportTokens(card && !card.faceDown ? card.name : undefined);
  const activateEntries = useActivateEntries({
    gameId,
    enabled: isSelf && automateCardEffects && !readOnly && cardContextMenu != null,
    target: activateTarget,
    onDone: closeSeatCardMenu,
  });
  const fetchSpec = cardContextMenu != null && isSelf && automateCardEffects && ownCard && !ownCard.faceDown && activateEntries.length === 0
    ? resolveFetchlandSpec(ownCard.name, cardMetaByName.get(ownCard.name), gameId)
    : null;
  const fetchCardName = fetchSpec && ownCard ? ownCard.name : null;
  useEffect(() => {
    if (fetchCardName) {
      queryClientRuleSupport(fetchCardName, gameId);
    }
  }, [fetchCardName, gameId]);

  if (!cardContextMenu) {
    return null;
  }
  const ops = cardOps.forCard(cardContextMenu.cardId);
  const run = (op: (cardOps: BattlefieldCardOps) => void) => () => {
    if (ops) {
      op(ops);
    }
    closeSeatCardMenu();
  };
  const selectAll = () => {
    cardOps.selectAll();
    closeSeatCardMenu();
  };

  const tokenItems: ContextMenuItem[] = card
    ? buildRelatedActionItems(
      t,
      {
        related: cardMetaByName.get(card.name)?.related ?? [],
        tokenMeta: tokenMetaByName,
        parentMeta: cardMetaByName.get(card.name),
        sourceCardId: Number.isFinite(cardIdNum) ? cardIdNum : undefined,
        parentName: card.name,
        annotate: annotateTokens,
        supportTokens,
      },
      cardCommands.createToken,
      menuShortcut('game.createRelatedTokens'),
      run((o) => o.createRelatedTokens()),
    )
    : [];
  const relatedViewItems = card ? relatedViewItemsFor(card.name) : [];
  // Generic entries from the server's ability list; name-keyed entries below stay until DH-D5 removes them.
  const abilityItems: ContextMenuItem[] = [...activateEntries];
  if (
    isSelf
    && automateCardEffects
    && !readOnly
    && card
    && !card.faceDown
    && card.prepared
    && Number.isFinite(cardIdNum)
    && activateAbilityCommands
  ) {
    const cardName = card.name;
    abilityItems.unshift({
      label: t('CardMenu.castPrepared'),
      ...(targetingLocked ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') } : {}),
      onClick: () => {
        if (isTargetingStackLocked(gameId)) {
          return;
        }
        activateAbilityCommands.activateAbility(
          { cardId: cardIdNum, abilityIndex: 0, castPrepared: true, payCost: true },
          (result) => {
            if (result.status === 'activated') {
              return;
            }
            if (result.status === 'unsupported' || result.failure !== undefined) {
              pushToast(t('CardMenu.activateFailed', { card: cardName }), {
                severity: 'warning',
                icon: AlertTriangle,
                sessionScoped: true,
              });
            }
          },
        );
        closeSeatCardMenu();
      },
    });
  }
  // Any player may pay this, so it is also offered on another player's card.
  const ignoreCost = card && !card.faceDown
    ? ignoreSearchBanCost(metaForFace(cardMetaByName.get(card.name), card.activeFace, card.name)?.text)
    : null;
  if (card && ignoreCost && automateCardEffects && !readOnly && !spectator && activateAbilityCommands) {
    const cardName = card.name;
    const params = {
      cardId: Number(card.id), abilityIndex: 0, playerId: card.ownerPlayerId ?? playerId, ignoreEffect: true,
    };
    abilityItems.push({
      label: t('CardMenu.payToIgnore', { cost: ignoreCost }),
      ...(targetingLocked ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') } : {}),
      onClick: () => {
        if (isTargetingStackLocked(gameId)) {
          return;
        }
        activateAbilityCommands.activateAbility(params, (result) => {
          if (result.status === 'activated') {
            pushToast(t('CardMenu.payToIgnoreDone', { card: cardName }), { severity: 'success', sessionScoped: true });
          } else if (result.status === 'unsupported' || result.failure !== undefined) {
            // Any other refusal comes with the server's own notice, which says why (not enough mana, already paid).
            pushToast(t('CardMenu.payToIgnoreFailed', { card: cardName }), {
              severity: 'warning',
              icon: AlertTriangle,
              sessionScoped: true,
            });
          }
        });
        closeSeatCardMenu();
      },
    });
  }
  if (isSelf && ownCard && !ownCard.faceDown) {
    const card = ownCard;
    if (fetchSpec) {
      abilityItems.push({
        label: t('LandSearchBanner.menuCrackFetch', { target: describeLandSearchTarget(fetchSpec) }),
        ...(targetingLocked ? { disabled: true, disabledReason: t('CardMenu.targetingLocked') } : {}),
        onClick: () => {
          if (isTargetingStackLocked(gameId)) {
            return;
          }
          landSearch.crackFetchland(card);
          closeSeatCardMenu();
        },
      });
    }
  }

  if (isSelf && card && !Number.isNaN(cardIdNum) && combat.canDeclare && combat.opponents.length > 0) {
    const attack = combat.attackOf(cardIdNum);
    abilityItems.push({
      label: t('CombatBar.attack'),
      submenu: combat.opponents.flatMap((opponent) => [
        {
          label: opponent.name,
          checked: attack?.defenderPlayerId === opponent.id && attack.defenderCardId < 0,
          onClick: () => {
            combat.declare(cardIdNum, opponent.id);
            closeSeatCardMenu();
          },
        },
        ...combat.attackablePermanents
          .filter((perm) => perm.playerId === opponent.id)
          .map((perm) => ({
            label: `${perm.cardName} (${opponent.name})`,
            checked: attack?.defenderPlayerId === opponent.id && attack.defenderCardId === perm.cardId,
            onClick: () => {
              combat.declare(cardIdNum, opponent.id, perm.cardId);
              closeSeatCardMenu();
            },
          })),
      ]),
    });
    if (attack) {
      abilityItems.push({
        label: t('CombatBar.removeFromCombat'),
        onClick: () => {
          combat.remove(cardIdNum);
          closeSeatCardMenu();
        },
      });
    }
  }

  if (isSelf && card && !Number.isNaN(cardIdNum) && combat.canBlock && combat.blockableAttacks.length > 0) {
    const blocked = combat.blockOf(cardIdNum);
    abilityItems.push({
      label: t('CombatBar.block'),
      submenu: combat.blockableAttacks.map(({ attack, attackerName }) => ({
        label: attackerName || t('CombatBar.hiddenAttacker', { id: attack.attackerCardId }),
        checked: blocked?.attackerPlayerId === attack.attackerPlayerId && blocked.attackerCardId === attack.attackerCardId,
        onClick: () => {
          combat.block(cardIdNum, attack.attackerPlayerId, attack.attackerCardId);
          closeSeatCardMenu();
        },
      })),
    });
    if (blocked) {
      abilityItems.push({
        label: t('CombatBar.removeFromCombat'),
        onClick: () => {
          combat.removeBlock(cardIdNum);
          closeSeatCardMenu();
        },
      });
    }
  }

  const reportIssue = () => {
    openBugReport({ gameId, defaultKind: 'card-effects', cardName: card?.name });
    closeSeatCardMenu();
  };

  // Another player's card attached here gets the menu it has on its own board.
  const items = isSelf && (!card || ownCard)
    ? buildCardContextMenu({
      t,
      menuShortcut,
      faceDown: card?.faceDown ?? false,
      doesntUntap: card?.doesntUntap ?? false,
      phasedOut: card?.phasedOut ?? false,
      onTogglePhasedOut: run((o) => o.togglePhasedOut()),
      isAttached: card?.attachTargetCardId != null && card.attachTargetCardId >= 0,
      onTapUntap: run((o) => o.toggleTapped()),
      onTapWithoutMana: ownCard && !ownCard.tapped && tapsForManaOnServer(ownCard)
        ? run((o) => o.tapWithoutMana())
        : undefined,
      onFlip: run((o) => o.toggleFaceDown()),
      onTurnFaceUpPaid: automateCardEffects && !readOnly ? run((o) => o.turnFaceUpPaid()) : undefined,
      onPeek: run((o) => o.peek()),
      onSkipUntapping: run((o) => o.toggleDoesntUntap()),
      onClone: run((o) => o.clone()),
      onCopy: run((o) => o.copy()),
      onSetAnnotation: run((o) => o.promptAnnotation()),
      onChangeArt: card && Number.isFinite(cardIdNum) && !readOnly && gameId != null
        ? () => {
          changeArtStore.open({
            gameId, zone: ZoneName.TABLE, cardId: cardIdNum, cardName: card.name, providerId: card.scryfallId ?? '',
          });
          closeSeatCardMenu();
        }
        : undefined,
      onSetDamage: run((o) => o.promptDamage()),
      onClearDamage: run((o) => o.setDamage(0)),
      onDestroy: run((o) => o.move({ zone: ZoneName.GRAVE })),
      damage: card?.damage,
      lethalDamage: card
        ? isLethalDamage(
          card.damage,
          card.pt || faceBasePT(cardMetaByName.get(card.name), !card.faceDown ? card.activeFace : undefined),
        )
        : false,
      onMoveToTop: run((o) => o.move({ zone: ZoneName.DECK })),
      onMoveToBottom: run((o) => o.move({ zone: ZoneName.DECK, reversed: true })),
      onMoveToXCardsFromTop: run((o) => o.promptMoveXFromTop()),
      onMoveToTable: run((o) => o.move({ zone: ZoneName.TABLE })),
      onMoveToHand: run((o) => o.move({ zone: ZoneName.HAND })),
      onMoveToGrave: run((o) => o.move({ zone: ZoneName.GRAVE })),
      onMoveToExile: run((o) => o.move({ zone: ZoneName.EXILE })),
      onMoveToCommand: seat.commanderRules ? run((o) => o.move({ zone: COMMAND_ZONE })) : undefined,
      onIncP: run((o) => o.changePT(1, 0)),
      onDecP: run((o) => o.changePT(-1, 0)),
      onFlowP: run((o) => o.changePT(1, -1)),
      onIncT: run((o) => o.changePT(0, 1)),
      onDecT: run((o) => o.changePT(0, -1)),
      onFlowT: run((o) => o.changePT(-1, 1)),
      onIncPT: run((o) => o.changePT(1, 1)),
      onDecPT: run((o) => o.changePT(-1, -1)),
      onSetPT: run((o) => o.promptPT()),
      onResetPT: run((o) => o.resetPT()),
      onAttachToCard: run((o) => o.attach()),
      onUnattach: run((o) => o.unattach()),
      onDrawArrow: run((o) => o.drawArrow()),
      onReduceLifeByPower: run((o) => o.reduceLifeByPower()),
      onSelectAll: selectAll,
      onSelectAllTapped: run((o) => o.selectAllTapped()),
      onSelectRow: run((o) => o.selectRow()),
      onSelectSameName: run((o) => o.selectSameName()),
      onAddCardCounter: (counterId) => run((o) => o.stepCounter(counterId, 1))(),
      onRemoveCardCounter: (counterId) => run((o) => o.stepCounter(counterId, -1))(),
      onSetCardCounter: (counterId) => run((o) => o.promptCounter(counterId))(),
      onAddCardCounters: (counterId, counterName) => run((o) => o.promptAddCounters(counterId, counterName))(),
      existingCounters: card?.counters,
      onReportIssue: reportIssue,
      tokenItems,
      relatedViewItems,
      abilityItems,
    })
    : buildOpponentCardMenu({
      t,
      menuShortcut,
      onDrawArrow: run((o) => o.drawArrow()),
      onClone: run((o) => o.clone()),
      onCopy: run((o) => o.copy()),
      onReduceLifeByPower: run((o) => o.reduceLifeByPower()),
      onSelectAll: selectAll,
      onSelectRow: run((o) => o.selectRow()),
      onReportIssue: reportIssue,
      tokenItems,
      relatedViewItems,
      abilityItems,
    });

  return (
    <ContextMenuPopup
      items={items}
      anchor={{ x: cardContextMenu.x, y: cardContextMenu.y }}
      label={card?.name ?? ''}
      onClose={closeSeatCardMenu}
    />
  );
}
