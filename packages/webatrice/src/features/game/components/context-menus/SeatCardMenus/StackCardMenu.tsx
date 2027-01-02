import { useEffect } from 'react';
import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { usePreference } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { useTranslation } from 'react-i18next';

import { mayResolveForController } from '../../TurnBar/stackSummary';
import { isRemovableStackItem } from '../../ui/SharedStack/SharedStackPanel';
import { isServerAbilityToken } from '../../ui/ClientStackResolverContext';
import { useIsResolveLocked } from '../../ui/SharedStack/resolveLock';
import { useGameId } from '../../ui/GameIdContext';
import { useManaCommands } from '../../ui/GameBoardCell/useManaCommands';
import PayCostDialog from '../../ui/PlayerBoard/PayCostDialog';
import { useCardSupportQuery } from '../../ui/GameBoardCell/useCardSupportCommands';
import { fetchAdvertisedAltCosts, kickerOptionsFromText, withAdvertisedAltCost } from '../../ui/PlayerBoard/kickerOptions';
import { usePayCost } from '../../ui/PlayerBoard/usePayCost';
import { faceDownCloneSource, printedCopySource } from '../../ui/PlayerBoard/battlefieldSelectionOps';
import type { CardCloneSource, SeatMoveDestination } from '../../ui/PlayerBoard/playerBoard.types';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from '../../ui/PlayerBoard/PlayerSeatContext';
import { describeLandSearchTarget, resolveLandRampSpellSpec } from '../../ui/SeatCard/landSearchRules';
import { queryClientRuleSupport } from '../../ui/SeatCard/clientCardRules';
import { useCardSupportTokens } from './useCardSupportTokens';
import { buildRelatedTokenItems, buildTransformItems } from '../CardContextMenu/relatedCardActions';
import { metaForFace } from '../CardContextMenu/castFaces';
import { ContextMenuPopup, type ContextMenuItem } from '../ContextMenu/ContextMenu';

export default function StackCardMenu() {
  const { t } = useTranslation();
  const {
    cardMetaByName,
    isSelf,
    seatId,
    stackDisplayList,
    tokenMetaByName,
  } = useSeatZonesContext();
  const {
    cardCommands,
    closeSeatCardMenu,
    menuShortcut,
    relatedViewItemsFor,
    startAttach,
    startDrawArrow,
    zoneCommands,
  } = useSeatCommandsContext();
  const {
    landSearch,
    selection,
    setSelection,
    stackCardMenu,
  } = useSeatInteractionContext();
  const annotateTokens = usePreference('annotateTokens');
  const gameId = useGameId();
  const resolveLocked = useIsResolveLocked(gameId);
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );

  // Who controls the open card, when it is another player's trigger that is about this player.
  const resolvesFor = useAppSelector((state) => {
    if (gameId == null || !stackCardMenu || !automateCardEffects) {
      return undefined;
    }
    const ref = games.Selectors.getStackOrder(state, gameId)
      .find((r) => r.playerId === stackCardMenu.playerId && r.cardId === Number(stackCardMenu.cardId));
    return ref && mayResolveForController(ref, games.Selectors.getLocalPlayerId(state, gameId))
      ? games.Selectors.getPlayer(state, gameId, ref.playerId)?.properties.userInfo?.name
        ?? t('GameLog.player.number', { id: ref.playerId })
      : undefined;
  });

  // The server refuses an opponent's resolve, without a word, while anybody has a question to answer.
  const questionOpen = useAppSelector((state) => gameId != null && games.Selectors.getServerPrompt(state, gameId) != null);

  const manaCommands = useManaCommands(gameId);
  const payCost = usePayCost(automateCardEffects ? manaCommands : undefined, {
    playerId: isSelf ? seatId : null,
  });
  const queryCardSupport = useCardSupportQuery();
  const stackCard = stackCardMenu ? stackDisplayList.find((sc) => sc.id === stackCardMenu.cardId) : undefined;
  const stackCardName = stackCard?.name;
  const supportTokens = useCardSupportTokens(stackCardName);
  // An ability token carries its card's name but is never a spell: no client land-ramp rule applies.
  const ownRampSpec = stackCardMenu != null && isSelf && automateCardEffects && stackCard && !isServerAbilityToken(stackCard)
    ? resolveLandRampSpellSpec(
      stackCard.name,
      metaForFace(cardMetaByName.get(stackCard.name), stackCard.activeFace, stackCard.name),
      gameId,
    )
    : null;
  const rampCardName = ownRampSpec && stackCard ? stackCard.name : null;
  useEffect(() => {
    if (rampCardName) {
      queryClientRuleSupport(rampCardName, gameId);
    }
  }, [rampCardName, gameId]);

  return (
    <>
      {payCost.active && (
        <PayCostDialog
          cardName={payCost.active.cardName}
          plan={payCost.active.plan}
          error={payCost.active.error}
          kickerOptions={payCost.active.kickerOptions}
          kickerChoice={payCost.active.kickerChoice}
          onKickerChange={payCost.chooseKicker}
          altCostRefused={payCost.active.altCostRefused}
          hasX={payCost.active.hasX}
          x={payCost.active.x}
          onXChange={payCost.chooseX}
          sourcePicks={payCost.active.sourceChoices}
          onSourceChoose={payCost.chooseSource}
          autoTapEnabled={payCost.autoTapEnabled}
          autoTapStale={payCost.previewInFlight}
          excludedSourceIds={payCost.excludedSourceIds}
          onToggleExcludeSource={payCost.toggleExcludeSource}
          onClearExcludedSources={payCost.clearExcludedSources}
          onAutoTapAndPay={payCost.confirmAutoTap}
          onConfirm={payCost.confirm}
          onPayByHand={payCost.dismiss}
          onCancel={payCost.dismiss}
        />
      )}
      {stackCardMenu &&
      (() => {
        const cardIdNum = Number(stackCardMenu.cardId);
        const card = stackDisplayList.find((sc) => sc.id === stackCardMenu.cardId);
        const numeric = Number.isFinite(cardIdNum) && card != null;
        const close = closeSeatCardMenu;
        // Selection scope: same rule as the battlefield menu — the
        // right-clicked card acts on the whole selection when part
        // of a ≥2 selection on THIS box's stack, else just itself.
        const targets = card
          && selection?.zone === 'stack'
          && selection.ids.has(card.id)
          ? stackDisplayList.filter((sc) => selection.ids.has(sc.id))
          : card
            ? [card]
            : [];
        const targetIds = targets
          .map((sc) => Number(sc.id))
          .filter((n) => Number.isFinite(n));
        // An ability on the stack is not a card: no copy (Clone), no related-card/token items, no name-keyed resolvers.
        const abilityToken = isServerAbilityToken(card);
        const removable = card != null && (abilityToken || isRemovableStackItem(card));
        const makeTokens = (sourceOf: (sc: (typeof targets)[number]) => CardCloneSource) => {
          for (const sc of targets) {
            if (Number.isFinite(Number(sc.id)) && !isServerAbilityToken(sc)) {
              cardCommands.clone(sourceOf(sc));
            }
          }
          close();
        };
        const cloneItems: ContextMenuItem[] = abilityToken ? [] : [
          {
            label: t('CardMenu.clone'),
            ...menuShortcut('game.cloneCard'),
            // A face-down spell's copy is a nameless face-down 2/2; never send the hidden card (#644).
            onClick: () => makeTokens((sc) => (sc.faceDown ? faceDownCloneSource(0) : {
              name: sc.name,
              providerId: sc.scryfallId,
              color: '',
              pt: '',
              annotation: sc.annotation ?? '',
              y: 0,
            })),
          },
          {
            label: t('CardMenu.copy'),
            ...menuShortcut('game.copyCard'),
            onClick: () => makeTokens((sc) => printedCopySource(sc, (name) => cardMetaByName.get(name))),
          },
        ];
        const resolveLockProps = resolveLocked ? { disabled: true, disabledReason: t('SharedStack.resolveLocked') } : {};
        if (!isSelf) {
          // Opponent stack — Draw arrow / Clone / Copy / Select All only, and Resolve for a trigger about this player.
          const opponentItems: ContextMenuItem[] = [
            ...(resolvesFor != null && numeric
              ? [{
                label: t('SharedStack.resolveFor', { name: resolvesFor }),
                ...resolveLockProps,
                ...(questionOpen ? { disabled: true, disabledReason: t('SharedStack.resolveQuestionOpen') } : {}),
                onClick: () => {
                  cardCommands.resolve(cardIdNum);
                  close();
                },
              } as ContextMenuItem, { divider: true } as ContextMenuItem]
              : []),
            {
              label: t('CardMenu.drawArrow'),
              ...menuShortcut('game.drawArrow'),
              onClick: () => {
                if (numeric && card) {
                  startDrawArrow({
                    sourceCardId: cardIdNum,
                    sourceCardName: card.name,
                    sourceZone: ZoneName.STACK,
                  });
                }
                close();
              },
            },
            { divider: true },
            ...cloneItems,
            { divider: true },
            {
              label: t('CardMenu.selectAll'),
              ...menuShortcut('game.selectAllBattlefield'),
              onClick: () => {
                const ids = new Set(stackDisplayList.map((sc) => sc.id));
                if (ids.size > 0) {
                  setSelection({ zone: 'stack', ids });
                }
                close();
              },
            },
            ...(card && !abilityToken ? relatedViewItemsFor(card.name) : []),
            // Related "Token: …" items — same as the battlefield
            // menu. Fires as the LOCAL player so the token lands on
            // OUR side even when right-clicking an opponent's stack
            // card, matching Cockatrice's cross-player Clone rule.
            ...(() => {
              if (!card || abilityToken) {
                return [];
              }
              const tokens = [
                ...buildRelatedTokenItems(
                  t,
                  cardMetaByName.get(card.name)?.related ?? [],
                  tokenMetaByName,
                  cardCommands.createToken,
                  annotateTokens,
                  supportTokens,
                ),
                ...buildTransformItems(
                  t,
                  cardMetaByName.get(card.name),
                  Number.isFinite(cardIdNum) ? cardIdNum : undefined,
                  card.name,
                  cardCommands.createToken,
                  annotateTokens,
                ),
              ];
              return tokens.length > 0
                ? [{ divider: true } as ContextMenuItem, ...tokens]
                : [];
            })(),
          ];
          return (
            <ContextMenuPopup
              items={opponentItems}
              anchor={{ x: stackCardMenu.x, y: stackCardMenu.y }}
              label={card?.name ?? ''}
              onClose={closeSeatCardMenu}
            />
          );
        }
        // Own stack — full menu.
        const moveFromStack = (to: SeatMoveDestination) => {
          if (targetIds.length === 0) {
            return;
          }
          zoneCommands.moveCards(ZoneName.STACK, targetIds, { reversed: false, ...to });
        };
        const rampSpec = ownRampSpec;
        const items: ContextMenuItem[] = [
          ...(rampSpec && card
            ? [{
              label: t('LandSearchBanner.menuSearchRamp', { target: describeLandSearchTarget(rampSpec) }),
              ...resolveLockProps,
              onClick: () => {
                landSearch.startRampFromStack(card);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(automateCardEffects && !rampSpec && !card?.faceDown && gameId != null && numeric
            ? [{
              label: t('CardMenu.resolve'),
              ...resolveLockProps,
              onClick: () => {
                cardCommands.resolve(cardIdNum);
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          ...(automateCardEffects && gameId != null && numeric && card
            ? [{
              label: t('CardMenu.payCost'),
              onClick: () => {
                const kicker = kickerOptionsFromText(cardMetaByName?.get(card.name)?.text);
                const name = card.name;
                close();
                // The alternative cost comes from the server's list for the card, never from its rules text.
                if (!queryCardSupport) {
                  payCost.offer(cardIdNum, name, kicker);
                } else {
                  void fetchAdvertisedAltCosts(queryCardSupport, gameId, name).then((altCosts) => {
                    payCost.offer(cardIdNum, name, withAdvertisedAltCost(kicker, altCosts));
                  });
                }
              },
            } as ContextMenuItem]
            : []),
          ...(removable
            ? [{
              label: t('CardMenu.removeFromStack'),
              onClick: () => {
                // The server destroys an ability/trigger token that leaves the stack.
                moveFromStack({ zone: ZoneName.GRAVE });
                close();
              },
            } as ContextMenuItem, { divider: true } as ContextMenuItem]
            : []),
          // An ability is never a card on the battlefield: no Play, Play face down or Clone for it.
          ...(abilityToken ? [] : [{
            label: t('CardMenu.play'),
            onClick: () => {
              moveFromStack({ zone: ZoneName.TABLE, index: 'end' });
              close();
            },
          } as ContextMenuItem]),
          ...(abilityToken ? [] : [{
            label: t('CardMenu.playFaceDown'),
            onClick: () => {
              if (targetIds.length === 0) {
                close();
                return;
              }
              zoneCommands.moveCards(
                ZoneName.STACK,
                targetIds.map((id) => ({ id, faceDown: true as const })),
                { zone: ZoneName.TABLE, index: 'end' },
              );
              close();
            },
          } as ContextMenuItem]),
          { divider: true },
          ...cloneItems,
          {
            label: t('CardMenu.moveTo'),
            submenu: [
              {
                label: t('ZoneLabel.title.hand'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.HAND, index: 'end' });
                  close();
                },
              },
              ...(abilityToken ? [] : [{
                label: t('CardMenu.table'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.TABLE, index: 'end' });
                  close();
                },
              }]),
              {
                label: t('ZoneLabel.title.grave'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.GRAVE });
                  close();
                },
              },
              {
                label: t('ZoneLabel.title.rfg'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.EXILE });
                  close();
                },
              },
              { divider: true },
              {
                label: t('HandMenu.topLibrary'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.DECK });
                  close();
                },
              },
              {
                label: t('HandMenu.bottomLibrary'),
                onClick: () => {
                  moveFromStack({ zone: ZoneName.DECK, index: 'end' });
                  close();
                },
              },
            ],
          },
          { divider: true },
          {
            label: t('CardMenu.attach'),
            ...menuShortcut('game.attachCard'),
            onClick: () => {
              if (numeric && card) {
                const extras = targets
                  .filter((sc) => Number(sc.id) !== cardIdNum)
                  .map((sc) => Number(sc.id))
                  .filter((n) => Number.isFinite(n));
                startAttach([cardIdNum, ...extras], card.name, ZoneName.STACK);
              }
              close();
            },
          },
          {
            label: t('CardMenu.drawArrow'),
            ...menuShortcut('game.drawArrow'),
            onClick: () => {
              if (numeric && card) {
                startDrawArrow({
                  sourceCardId: cardIdNum,
                  sourceCardName: card.name,
                  sourceZone: ZoneName.STACK,
                });
              }
              close();
            },
          },
          { divider: true },
          {
            label: t('CardMenu.selectAll'),
            ...menuShortcut('game.selectAllBattlefield'),
            onClick: () => {
              const ids = new Set(stackDisplayList.map((sc) => sc.id));
              if (ids.size > 0) {
                setSelection({ zone: 'stack', ids });
              }
              close();
            },
          },
          ...(card && !abilityToken ? relatedViewItemsFor(card.name) : []),
          // Related "Token: …" items — same block as the battlefield
          // menu. Divider prefix when non-empty, otherwise omitted so
          // there's no dangling separator at the bottom of the menu.
          ...(() => {
            if (!card || abilityToken) {
              return [];
            }
            const tokens = [
              ...buildRelatedTokenItems(
                t,
                cardMetaByName.get(card.name)?.related ?? [],
                tokenMetaByName,
                cardCommands.createToken,
                annotateTokens,
                supportTokens,
              ),
              ...buildTransformItems(
                t,
                cardMetaByName.get(card.name),
                Number.isFinite(cardIdNum) ? cardIdNum : undefined,
                card.name,
                cardCommands.createToken,
                annotateTokens,
                { targetZone: ZoneName.STACK, zone: ZoneName.STACK },
              ),
            ];
            return tokens.length > 0
              ? [{ divider: true } as ContextMenuItem, ...tokens]
              : [];
          })(),
        ];
        return (
          <ContextMenuPopup
            items={items}
            anchor={{ x: stackCardMenu.x, y: stackCardMenu.y }}
            label={card?.name ?? ''}
            onClose={closeSeatCardMenu}
          />
        );
      })()}
    </>
  );
}
