import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import {
  CardAttribute,
  Command_CreateToken_TargetMode,
  type ServerInfo_Card,
} from '@autotrice/sockatrice/generated';
import { usePushToast } from '@app/components';
import { useAppDispatch, type RootState } from '@app/store';

import { resolveCardTableRow, STACK_TABLE_ROW, tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import { readCardPlacement } from '../../battlefield/Battlefield/readCardPlacement';
import { useGameCommandFailure } from '../../../hooks/useGameCommandFailure';
import { quickUndoTarget } from '../../UndoHistory/quickUndoTarget';
import { useGameId } from '../GameIdContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import type { PlayerCardCommands } from '../PlayerBoard/playerBoard.types';
import { resolveOffer } from '../SharedStack/stackGroup';
import { sendResolveOnce } from './sendResolveOnce';

export function usePlayerCardCommands(playerId: number, isLocal: boolean): PlayerCardCommands | undefined {
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const reportFailure = useGameCommandFailure();
  const pushToast = usePushToast();
  const { t } = useTranslation();

  return useMemo(() => {
    if (gameId == null || readOnly) {
      return undefined;
    }
    const game = webClient.request.game;
    const setAttr = (cardId: number, attribute: CardAttribute, attrValue: string) =>
      game.setCardAttr(gameId, { zone: ZoneName.TABLE, cardId, attribute, attrValue });
    const patchCard = (cardId: number, fields: Partial<ServerInfo_Card>) =>
      dispatch(games.Actions.cardFieldsUpdated({ gameId, playerId, zoneName: ZoneName.TABLE, cardId, fields }));
    const tableCard = (cardId: number) =>
      games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.TABLE)?.byId[cardId];

    const setTapped = (cardIds: number[], tapped: boolean) => {
      const attrValue = tapped ? '1' : '0';
      const judgeTargetId = isLocal ? undefined : playerId;
      for (const cardId of cardIds) {
        const currentCard = tableCard(cardId);
        if (currentCard == null || currentCard.tapped === tapped) {
          if (judgeTargetId == null) {
            setAttr(cardId, CardAttribute.AttrTapped, attrValue);
          } else {
            game.setCardAttr(
              gameId,
              { zone: ZoneName.TABLE, cardId, attribute: CardAttribute.AttrTapped, attrValue },
              judgeTargetId,
            );
          }
          continue;
        }
        const previousTapped = currentCard.tapped;
        patchCard(cardId, { tapped });
        const opKey = games.attrOpKey(gameId, playerId, cardId, CardAttribute.AttrTapped);
        games.beginOptimistic(opKey, () => patchCard(cardId, { tapped: previousTapped }));
        game.setCardAttr(
          gameId,
          { zone: ZoneName.TABLE, cardId, attribute: CardAttribute.AttrTapped, attrValue },
          judgeTargetId,
          {
            onError: (responseCode, _raw, failure) => {
              reportFailure(failure, responseCode);
              games.rollbackOptimistic(opKey);
            },
          },
        );
      }
    };

    const commands: PlayerCardCommands = {
      setTapped,
      resolve: (cardId) => {
        const card = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.STACK)?.byId[cardId];
        sendResolveOnce(game, gameId, cardId, undefined, card && resolveOffer(card, isLocal ? undefined : playerId));
      },
      undoResolve: () => {
        const { toRecordId } = quickUndoTarget(games.Selectors.getResolveHistory(store.getState(), gameId));
        // A plain undo sends no record id, as before.
        if (toRecordId === undefined) {
          game.undoResolve(gameId);
        } else {
          game.undoResolve(gameId, toRecordId);
        }
      },
      untapAll: () => {
        const zone = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.TABLE);
        const tappedIds = zone?.order.filter((cardId) => zone.byId[cardId]?.tapped) ?? [];
        setAttr(-1, CardAttribute.AttrTapped, '0');
        if (tappedIds.length === 0) {
          return;
        }
        pushToast(t('Game.toast.untappedAll', { count: tappedIds.length }), {
          severity: 'info',
          action: {
            label: t('Game.toast.undoUntap'),
            onSelect: () => {
              // Only re-tap what is still on this table and still untapped: a card may have left
              // the zone or been tapped again by hand since the snapshot.
              const current = games.Selectors.getZone(store.getState(), gameId, playerId, ZoneName.TABLE);
              const toRetap = tappedIds.filter((cardId) => current?.byId[cardId]?.tapped === false);
              if (toRetap.length > 0) {
                setTapped(toRetap, true);
              }
            },
          },
        });
      },
      flip: (cardId, faceDown, options) => game.flipCard(gameId, {
        zone: ZoneName.TABLE,
        cardId,
        faceDown,
        ...(options?.payCost ? { payCost: true } : {}),
        ...(options?.pt ? { pt: options.pt } : {}),
      }),
      setDoesntUntap: (cardId, doesntUntap) => setAttr(cardId, CardAttribute.AttrDoesntUntap, doesntUntap ? '1' : '0'),
      setPhasedOut: (cardId, phasedOut) => setAttr(cardId, CardAttribute.AttrPhasedOut, phasedOut ? '1' : '0'),
      setAnnotation: (cardId, annotation) => setAttr(cardId, CardAttribute.AttrAnnotation, annotation),
      setPT: (items) => {
        for (const { cardId, pt } of items) {
          const previousPt = tableCard(cardId)?.pt ?? '';
          if (previousPt !== pt) {
            patchCard(cardId, { pt });
          }
          game.setCardAttr(
            gameId,
            { zone: ZoneName.TABLE, cardId, attribute: CardAttribute.AttrPT, attrValue: pt },
            undefined,
            {
              onError: (code, _raw, failure) => {
                reportFailure(failure, code);
                patchCard(cardId, { pt: previousPt });
              },
            },
          );
        }
      },
      setDamage: (items) => {
        for (const { cardId, damage } of items) {
          const previousDamage = tableCard(cardId)?.damage ?? 0;
          if (previousDamage !== damage) {
            patchCard(cardId, { damage });
          }
          game.setCardAttr(
            gameId,
            { zone: ZoneName.TABLE, cardId, attribute: CardAttribute.AttrDamage, attrValue: String(damage) },
            undefined,
            {
              onError: (code, _raw, failure) => {
                reportFailure(failure, code);
                patchCard(cardId, { damage: previousDamage });
              },
            },
          );
        }
      },
      clone: (source) => {
        // Never send a face-down source's name or art: the copy is a nameless face-down 2/2 (CR 707.2, 708.2).
        const faceDown = !!source.faceDown;
        game.createToken(gameId, {
          zone: ZoneName.TABLE,
          cardName: faceDown ? '' : source.name,
          cardProviderId: faceDown ? '' : source.providerId,
          color: faceDown ? '' : source.color,
          pt: faceDown ? '2/2' : source.pt,
          annotation: faceDown ? '' : source.annotation,
          destroyOnZoneChange: true,
          ...(faceDown ? { faceDown: true } : {}),
          ...(source.tokenScript && !faceDown ? { tokenScript: source.tokenScript } : {}),
          x: -1,
          y: source.y,
        });
      },
      createToken: async (request) => {
        // A script token's own types say which row it belongs on; a name lookup could pick another token.
        const scriptTypes = request.tokenScript && !request.faceDown ? request.types?.trim() : undefined;
        const tableRow = request.faceDown
          ? 2
          : scriptTypes
            ? resolveCardTableRow({ typeLine: scriptTypes })
            : resolveCardTableRow(await readCardPlacement(request.name));
        const visualY = tableRowToGridY(tableRow);
        const isTransform = request.targetCardId != null && request.targetMode === 'transform_into';
        const zone = request.zone
          ?? (isTransform && request.targetZone === ZoneName.HAND && !request.faceDown && tableRow === STACK_TABLE_ROW
            ? ZoneName.STACK
            : ZoneName.TABLE);
        const trimmedTypes = request.types?.trim();
        game.createToken(gameId, {
          zone,
          cardName: request.name,
          cardProviderId: request.providerId ?? '',
          color: request.color,
          pt: request.pt,
          annotation: request.annotation,
          destroyOnZoneChange: request.destroyOnZoneChange,
          faceDown: request.faceDown,
          x: -1,
          y: visualY,
          ...(trimmedTypes && !request.faceDown ? { types: trimmedTypes } : {}),
          ...(request.tokenScript && !request.faceDown ? { tokenScript: request.tokenScript } : {}),
          ...(isTransform
            ? {
              targetZone: request.targetZone ?? ZoneName.TABLE,
              targetCardId: request.targetCardId,
              targetMode: Command_CreateToken_TargetMode.TRANSFORM_INTO,
            }
            : {}),
        });
      },
    };

    if (isLocal) {
      commands.peek = (cardIds) => {
        if (cardIds.length === 0) {
          return;
        }
        const targets = cardIds.map((id) => ({
          ownerPlayerId: playerId,
          zone: ZoneName.TABLE,
          card: { id } as ServerInfo_Card,
        }));
        game.bulkPeek(gameId, targets, playerId);
      };
    }
    return commands;
  }, [gameId, readOnly, webClient, dispatch, store, playerId, isLocal, reportFailure, pushToast, t]);
}
