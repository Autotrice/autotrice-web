import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Menu, MenuItem, type MenuAnchor } from '@app/components';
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
import { CombatHeaderSlotContext } from './CombatHeaderSlot';
import { attackerHasDeathtouch } from './deathtouch';

const BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/** The header's help icon: tap, click or Enter opens a small menu-popover with the hint (Escape or an outside click closes). */
function HintButton({ hint }: { hint: string }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid="block-hint"
        title={hint}
        aria-label={hint}
        aria-haspopup="menu"
        aria-expanded={anchor != null}
        className={cx(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-ui-sm text-text-muted hover:bg-accent/15 coarse:h-10 coarse:w-10',
          GAME_FOCUS_RING,
        )}
        onClick={(e) => setAnchor(anchor ? null : {
          rect: e.currentTarget.getBoundingClientRect(), placement: 'below', align: 'end',
        })}
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {anchor && (
        <Menu anchor={anchor} label={hint} onClose={() => setAnchor(null)} triggerRef={ref} className="w-[260px]">
          <MenuItem onSelect={() => undefined}>
            <span data-testid="block-hint-text" className="whitespace-normal">{hint}</span>
          </MenuItem>
        </Menu>
      )}
    </>
  );
}

interface BlockerRef { playerId: number; cardId: number }

/**
 * An attacker's blockers on its one-line row: a lone blocker is a chip; with several, the first chip plus a "+N"
 * button whose menu lists every blocker, so each stays removable (mouse, keyboard, touch) however narrow the bar.
 */
function BlockerChips({ blockers, localPlayerId, nameOf, onRemove }: {
  blockers: BlockerRef[];
  localPlayerId: number | undefined;
  nameOf: (playerId: number, cardId: number) => string;
  onRemove: (cardId: number) => void;
}) {
  const { t } = useTranslation();
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [first, ...rest] = blockers;
  return (
    <span
      title={blockers.map((b) => nameOf(b.playerId, b.cardId)).join(', ')}
      className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden"
    >
      <button
        type="button"
        data-testid="block-blocker-chip"
        disabled={first.playerId !== localPlayerId}
        title={t('BlockPanel.removeBlocker', { name: nameOf(first.playerId, first.cardId) })}
        className={cx(BUTTON_CLASS, 'min-w-[4.5rem] shrink')}
        onClick={() => onRemove(first.cardId)}
      >
        <span className="truncate">{nameOf(first.playerId, first.cardId)}</span>
      </button>
      {rest.length > 0 && (
        <button
          ref={moreRef}
          type="button"
          data-testid="block-blockers-more"
          aria-haspopup="menu"
          aria-expanded={anchor != null}
          aria-label={t('BlockPanel.moreBlockers', { count: rest.length })}
          title={t('BlockPanel.moreBlockers', { count: rest.length })}
          className={cx(BUTTON_CLASS, 'shrink-0 whitespace-nowrap')}
          onClick={(e) => setAnchor(anchor ? null : { rect: e.currentTarget.getBoundingClientRect(), placement: 'below' })}
        >
          {`+${rest.length}`}
        </button>
      )}
      {anchor && rest.length > 0 && (
        <Menu
          anchor={anchor}
          label={t('BlockPanel.blockersMenu')}
          onClose={() => setAnchor(null)}
          triggerRef={moreRef}
          className="min-w-[200px]"
        >
          {blockers.map((b) => (
            <MenuItem key={`${b.playerId}:${b.cardId}`} disabled={b.playerId !== localPlayerId} onSelect={() => onRemove(b.cardId)}>
              {t('BlockPanel.removeBlocker', { name: nameOf(b.playerId, b.cardId) })}
            </MenuItem>
          ))}
        </Menu>
      )}
    </span>
  );
}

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
  const headerSlot = useContext(CombatHeaderSlotContext);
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

  const hint = blockPick ? t('BlockPanel.pickedHint', { name: pickedName }) : t('BlockPanel.pickHint');
  const takingFull = taking.unknown
    ? t('BlockPanel.takingUnknown', { amount: taking.amount })
    : t('BlockPanel.taking', { amount: taking.amount });
  // Summary, help and the no-blocks shortcut live in the combat bar's header row (inline when there is no bar).
  const headerItems = (
    <>
      <span data-testid="block-taking" title={takingFull} className="whitespace-nowrap px-1 text-[12px] font-medium text-text-primary">
        {taking.unknown
          ? t('BlockPanel.takingShortUnknown', { amount: taking.amount })
          : t('BlockPanel.takingShort', { amount: taking.amount })}
      </span>
      {myBlockerCount === 0 && (
        <button
          type="button"
          data-testid="block-none"
          className={cx(BUTTON_CLASS, 'whitespace-nowrap')}
          onClick={() => confirmBlockers(false)}
        >
          {t('BlockPanel.noBlocks')}
        </button>
      )}
      <HintButton hint={hint} />
    </>
  );

  return (
    <span
      data-testid="block-panel"
      className="flex basis-full flex-col gap-1 px-1"
      aria-label={t('BlockPanel.label')}
      title={t('BlockPanel.title')}
    >
      {headerSlot === undefined && <span className="flex items-center justify-end gap-1">{headerItems}</span>}
      {headerSlot && createPortal(headerItems, headerSlot)}
      <span data-testid="block-rows" className="flex max-h-[5.75rem] flex-col gap-1 overflow-y-auto coarse:max-h-[8.5rem]">
        {blockableAttacks.map(({ attack }) => {
          const picked = blockPick?.attackerPlayerId === attack.attackerPlayerId
            && blockPick.attackerCardId === attack.attackerCardId;
          const power = parsePower(cardOf(attack.attackerPlayerId, attack.attackerCardId)?.pt);
          const key = `${attack.attackerPlayerId}:${attack.attackerCardId}`;
          const attackerText = `${t('BlockPanel.attacker', { name: nameOf(attack.attackerPlayerId, attack.attackerCardId) })} · ${
            power === undefined ? t('BlockPanel.powerUnknown') : t('BlockPanel.power', { power })}`;
          return (
            <span key={key} data-testid="block-row" className="flex flex-nowrap items-center gap-1">
              <button
                type="button"
                data-testid="block-row-pick"
                aria-pressed={picked}
                title={attackerText}
                className={cx(BUTTON_CLASS, 'min-w-0 max-w-[60%] shrink-0 basis-auto', picked && 'bg-blue-500/40 ring-1 ring-blue-400')}
                onClick={() => {
                  if (!blockSelected(attack.attackerPlayerId, attack.attackerCardId)) {
                    toggleBlockPick(attack.attackerPlayerId, attack.attackerCardId);
                  }
                }}
              >
                <span className="truncate">
                  {t('BlockPanel.attacker', { name: nameOf(attack.attackerPlayerId, attack.attackerCardId) })}
                  {' · '}
                  {power === undefined ? t('BlockPanel.powerUnknown') : t('BlockPanel.power', { power })}
                </span>
                {hasDeathtouch(attack.attackerPlayerId, attack.attackerCardId) && (
                  <span data-testid="block-row-deathtouch" className="ml-1.5 shrink-0 font-semibold text-red-300">
                    {t('BlockPanel.deathtouch')}
                  </span>
                )}
              </button>
              {attack.blocker.length === 0
                ? <span className="shrink-0 whitespace-nowrap text-[12px] text-text-muted">{t('BlockPanel.unblocked')}</span>
                : <BlockerChips blockers={attack.blocker} localPlayerId={localPlayerId} nameOf={nameOf} onRemove={removeBlock} />}
              {picked && (
                <span data-testid="block-add-slot" className="shrink-0 whitespace-nowrap text-[12px] text-blue-300">
                  {t('BlockPanel.addBlocker')}
                </span>
              )}
            </span>
          );
        })}
      </span>
      {others.length > 0 && (
        <span data-testid="block-also" className="px-1 text-[12px] text-text-muted">
          {others.map((a) => t('BlockPanel.also', {
            name: nameOf(a.attackerPlayerId, a.attackerCardId),
            defender: players?.[a.defenderPlayerId]?.properties.userInfo?.name ?? `#${a.defenderPlayerId}`,
          })).join('; ')}
        </span>
      )}
    </span>
  );
}
