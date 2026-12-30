import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { games, Phase } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useCombat } from '../../hooks/useCombat';
import { isLifeCounter } from '../../utils/wireMana';
import { classifyCommanderCounter } from '../ui/GameBoardCell/usePlayerSeatViewModel';
import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/** Power from a "3/4" P/T field; undefined when it is not a plain number ("*", "", "1+*"). */
export function parsePower(pt: string | undefined): number | undefined {
  const match = /^\s*(-?\d+)\s*(?:\/|$)/.exec(pt ?? '');
  return match ? Number(match[1]) : undefined;
}

interface Group {
  key: string;
  defenderPlayerId: number;
  defenderCardId: number;
  attackers: string[];
  power: number;
  powerUnknown: boolean;
}

/**
 * During the local player's declare attackers step: my attacks grouped by defender (player or
 * planeswalker) with attacker names, total power and commander damage already dealt, plus
 * Clear and Skip combat. Locking the attackers is the bar's single confirm button (in the action rail).
 */
export default function AttackSummary() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { enabled, canDeclare, combat, remove, confirmAttackers } = useCombat();
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const players = game?.players;
  const localPlayerId = game?.localPlayerId;
  const visible = enabled && canDeclare && game?.activePhase === Phase.DeclareAttackers;

  const mine = useMemo(
    () => (combat?.attack ?? []).filter((a) => a.attackerPlayerId === localPlayerId),
    [combat, localPlayerId],
  );

  const groups = useMemo<Group[]>(() => {
    const byKey = new Map<string, Group & { counts: Map<string, number> }>();
    for (const a of mine) {
      const key = `${a.defenderPlayerId}:${a.defenderCardId}`;
      let g = byKey.get(key);
      if (!g) {
        g = {
          key, defenderPlayerId: a.defenderPlayerId, defenderCardId: a.defenderCardId,
          attackers: [], power: 0, powerUnknown: false, counts: new Map(),
        };
        byKey.set(key, g);
      }
      const card = players?.[a.attackerPlayerId]?.zones[ZoneName.TABLE]?.byId[a.attackerCardId];
      const name = card && !card.faceDown && card.name ? card.name : t('AttackSummary.faceDown');
      g.counts.set(name, (g.counts.get(name) ?? 0) + 1);
      const power = card ? parsePower(card.pt) : undefined;
      if (power === undefined) {
        g.powerUnknown = true;
      } else {
        g.power += power;
      }
    }
    return [...byKey.values()].map(({ counts, ...g }) => ({
      ...g,
      attackers: [...counts].map(([name, count]) => (count > 1 ? t('AttackSummary.grouped', { name, count }) : name)),
    }));
  }, [mine, players, t]);

  if (!visible) {
    return null;
  }

  const myName = localPlayerId != null ? players?.[localPlayerId]?.properties.userInfo?.name : undefined;

  const describe = (g: Group) => {
    const defender = players?.[g.defenderPlayerId];
    const playerName = defender?.properties.userInfo?.name ?? `#${g.defenderPlayerId}`;
    let label: string;
    let commanderDamage = 0;
    if (g.defenderCardId >= 0) {
      const walker = defender?.zones[ZoneName.TABLE]?.byId[g.defenderCardId];
      label = t('AttackSummary.defenderWalker', {
        walker: walker && !walker.faceDown && walker.name ? walker.name : t('AttackSummary.faceDown'),
        player: playerName,
      });
    } else {
      const counters = Object.values(defender?.counters ?? {});
      const life = counters.find(isLifeCounter);
      label = life ? t('AttackSummary.defenderPlayer', { name: playerName, life: life.count })
        : t('AttackSummary.defenderPlayerNoLife', { name: playerName });
      if (myName) {
        for (const c of counters) {
          const cmd = classifyCommanderCounter(c);
          if (cmd?.kind === 'damage' && cmd.target.endsWith(` (${myName})`)) {
            commanderDamage += cmd.count;
          }
        }
      }
    }
    const parts = [
      ...g.attackers,
      g.powerUnknown ? t('AttackSummary.damageUnknown', { power: g.power }) : t('AttackSummary.damage', { power: g.power }),
    ];
    if (commanderDamage > 0) {
      parts.push(t('AttackSummary.commanderDamage', { amount: commanderDamage }));
    }
    return `${label}: ${parts.join(', ')}`;
  };

  return (
    <span data-testid="attack-summary" className="flex basis-full items-center gap-1 px-1">
      <span className="flex min-w-0 flex-1 flex-col px-1 text-[12px] text-text-primary" aria-label={t('AttackSummary.label')}>
        {groups.length === 0
          ? <span className="text-text-muted">{t('AttackSummary.noAttacks')}</span>
          : groups.map((g) => {
            const text = describe(g);
            return <span key={g.key} data-testid="attack-summary-row" title={text} className="block truncate">{text}</span>;
          })}
      </span>
      <button
        type="button"
        data-testid="attack-summary-clear"
        className={BUTTON_CLASS}
        disabled={mine.length === 0}
        onClick={() => mine.forEach((a) => remove(a.attackerCardId))}
      >
        {t('AttackSummary.clear')}
      </button>
      {mine.length === 0 && (
        <button
          type="button"
          data-testid="attack-summary-skip"
          className={BUTTON_CLASS}
          onClick={() => confirmAttackers(false)}
        >
          {t('AttackSummary.skip')}
        </button>
      )}
    </span>
  );
}
