import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { lookupCardsCached, type LookupResult } from '@app/services';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useCombat } from '../../hooks/useCombat';
import { useCombatPick } from '../../hooks/useCombatPick';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { parsePower } from './AttackSummary';
import { attackerHasDeathtouch } from './deathtouch';

const BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/**
 * The local defender's block panel: one row per attack aimed at them (click a row, then click your
 * creature, or select creatures first and then click the row), the blockers already assigned, what
 * they take if nothing changes, a deathtouch tag on attackers that visibly have it (printed, a counter,
 * or a server-granted keyword), and a one-line mention of attacks aimed at other defenders. Hints and
 * buttons only: clicking an attack never locks anything, and the server still refuses illegal blocks.
 */
export default function BlockPanel() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { enabled, canBlock, blockableAttacks, combat, confirmBlockers, removeBlock } = useCombat();
  const { blockPick, toggleBlockPick, blockSelected } = useCombatPick({ listen: true });
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const players = game?.players;
  const localPlayerId = game?.localPlayerId;

  const cardOf = (playerId: number, cardId: number) => players?.[playerId]?.zones[ZoneName.TABLE]?.byId[cardId];
  const nameOf = (playerId: number, cardId: number) => {
    const card = cardOf(playerId, cardId);
    return card && !card.faceDown && card.name ? card.name : t('BlockPanel.attackerFaceDown');
  };

  const attackerNames = useMemo(() => {
    const names = new Set<string>();
    for (const { attack } of blockableAttacks) {
      const card = players?.[attack.attackerPlayerId]?.zones[ZoneName.TABLE]?.byId[attack.attackerCardId];
      if (card && !card.faceDown && card.name) {
        names.add(card.name);
      }
    }
    return Array.from(names).sort().join('\n');
  }, [blockableAttacks, players]);
  const [printed, setPrinted] = useState<Map<string, LookupResult>>(() => new Map());
  useEffect(() => {
    if (!attackerNames) {
      return;
    }
    let cancelled = false;
    void lookupCardsCached(attackerNames.split('\n')).then((results) => {
      if (!cancelled) {
        setPrinted(results);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attackerNames]);
  const hasDeathtouch = (playerId: number, cardId: number) => {
    const card = cardOf(playerId, cardId);
    return !!card && !card.faceDown
      && attackerHasDeathtouch(card.name, card.counterList, printed.get(card.name), card.grantedKeywords);
  };

  const taking = useMemo(() => {
    let amount = 0;
    let unknown = false;
    for (const { attack } of blockableAttacks) {
      if (attack.blocker.length > 0) {
        continue;
      }
      const power = parsePower(players?.[attack.attackerPlayerId]?.zones[ZoneName.TABLE]?.byId[attack.attackerCardId]?.pt);
      if (power === undefined) {
        unknown = true;
      } else {
        amount += power;
      }
    }
    return { amount, unknown };
  }, [blockableAttacks, players]);

  if (!enabled || !canBlock || blockableAttacks.length === 0) {
    return null;
  }

  const others = (combat?.attack ?? []).filter((a) => a.defenderPlayerId !== localPlayerId);
  const myBlockerCount = blockableAttacks.reduce(
    (n, { attack }) => n + attack.blocker.filter((b) => b.playerId === localPlayerId).length,
    0,
  );
  const pickedName = blockPick ? nameOf(blockPick.attackerPlayerId, blockPick.attackerCardId) : '';

  return (
    <span data-testid="block-panel" className="flex basis-full flex-col gap-1 px-1" aria-label={t('BlockPanel.label')}>
      <span className="px-1 text-[12px] font-medium text-text-primary">{t('BlockPanel.title')}</span>
      {blockableAttacks.map(({ attack }) => {
        const picked = blockPick?.attackerPlayerId === attack.attackerPlayerId
          && blockPick.attackerCardId === attack.attackerCardId;
        const power = parsePower(cardOf(attack.attackerPlayerId, attack.attackerCardId)?.pt);
        const key = `${attack.attackerPlayerId}:${attack.attackerCardId}`;
        return (
          <span key={key} data-testid="block-row" className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="block-row-pick"
              aria-pressed={picked}
              className={cx(BUTTON_CLASS, picked && 'bg-blue-500/40 ring-1 ring-blue-400')}
              onClick={() => {
                if (!blockSelected(attack.attackerPlayerId, attack.attackerCardId)) {
                  toggleBlockPick(attack.attackerPlayerId, attack.attackerCardId);
                }
              }}
            >
              {t('BlockPanel.attacker', { name: nameOf(attack.attackerPlayerId, attack.attackerCardId) })}
              {' · '}
              {power === undefined ? t('BlockPanel.powerUnknown') : t('BlockPanel.power', { power })}
              {hasDeathtouch(attack.attackerPlayerId, attack.attackerCardId) && (
                <span data-testid="block-row-deathtouch" className="ml-1.5 font-semibold text-red-300">
                  {t('BlockPanel.deathtouch')}
                </span>
              )}
            </button>
            {attack.blocker.length === 0
              ? <span className="text-[12px] text-text-muted">{t('BlockPanel.unblocked')}</span>
              : attack.blocker.map((b) => (
                <button
                  key={`${b.playerId}:${b.cardId}`}
                  type="button"
                  data-testid="block-blocker-chip"
                  disabled={b.playerId !== localPlayerId}
                  title={t('BlockPanel.removeBlocker', { name: nameOf(b.playerId, b.cardId) })}
                  className={BUTTON_CLASS}
                  onClick={() => removeBlock(b.cardId)}
                >
                  {nameOf(b.playerId, b.cardId)}
                </button>
              ))}
            {picked && (
              <span data-testid="block-add-slot" className="text-[12px] text-blue-300">
                {t('BlockPanel.addBlocker')}
              </span>
            )}
          </span>
        );
      })}
      <span className="px-1 text-[12px] text-text-muted">
        {blockPick ? t('BlockPanel.pickedHint', { name: pickedName }) : t('BlockPanel.pickHint')}
      </span>
      <span data-testid="block-taking" className="px-1 text-[12px] text-text-primary">
        {taking.unknown
          ? t('BlockPanel.takingUnknown', { amount: taking.amount })
          : t('BlockPanel.taking', { amount: taking.amount })}
      </span>
      {others.length > 0 && (
        <span data-testid="block-also" className="px-1 text-[12px] text-text-muted">
          {others.map((a) => t('BlockPanel.also', {
            name: nameOf(a.attackerPlayerId, a.attackerCardId),
            defender: players?.[a.defenderPlayerId]?.properties.userInfo?.name ?? `#${a.defenderPlayerId}`,
          })).join('; ')}
        </span>
      )}
      <span className="flex items-center gap-1">
        {myBlockerCount === 0 && (
          <button type="button" data-testid="block-none" className={BUTTON_CLASS} onClick={() => confirmBlockers(false)}>
            {t('BlockPanel.noBlocks')}
          </button>
        )}
      </span>
    </span>
  );
}
