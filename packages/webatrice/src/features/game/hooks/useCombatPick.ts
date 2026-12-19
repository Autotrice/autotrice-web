import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { games } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';
import { useAppSelector } from '@app/store';

import { useGameId } from '../components/ui/GameIdContext';
import { useGameSelectionState } from '../components/ui/GameSelectionContext';
import { parseCardKey } from '../utils/CardRegistry/CardRegistryContext';
import { isSummoningSick } from './combatHints';
import {
  getArmedDefender,
  getBlockPick,
  setArmedDefender,
  setBlockPick,
  subscribeArmedDefender,
  type ArmedDefender,
  type BlockPick,
} from './combatPickStore';
import { getBoardMode } from './boardInteractionMode';
import { useCombat } from './useCombat';
import { arrowCardAt, arrowTargetAt } from './useArrowDrag';
import { useGameAccess } from './useGameAccess';
import { TOUCH_SLOP_PX } from './touchGesture';

/** How far a mouse may move between press and click before the click counts as a drag. */
const DRAG_SLOP_PX = 4;

/**
 * Whether the pointer moved too far between press and click for the click to count. A finger drifts a few pixels
 * on a plain tap, so touch uses GamePointerSensor's box (TOUCH_SLOP_PX each way): a tap the sensor lets through as
 * a tap (it selects the card) also declares or blocks, instead of being dropped as a drag.
 */
export function movedPastClickSlop(
  down: { x: number; y: number; touch: boolean },
  up: { clientX: number; clientY: number },
): boolean {
  const dx = Math.abs(up.clientX - down.x);
  const dy = Math.abs(up.clientY - down.y);
  return down.touch ? dx > TOUCH_SLOP_PX || dy > TOUCH_SLOP_PX : Math.hypot(dx, dy) > DRAG_SLOP_PX;
}

export interface CombatPick {
  armed: ArmedDefender | null;
  /** Arm a defender, or disarm it when it is already armed. */
  toggleArm(playerId: number, cardId?: number): void;
  /** Declare every selected own battlefield card at the defender; false when none are selected. */
  declareSelected(playerId: number, cardId?: number): boolean;
  disarm(): void;
  /** The attack the local defender picked in the block panel, if any. */
  blockPick: BlockPick | null;
  /** Pick an attack (click your creature next to block it), or unpick it when already picked. */
  toggleBlockPick(attackerPlayerId: number, attackerCardId: number): void;
  /** Block the attacker with every selected own battlefield card; false when none are selected. */
  blockSelected(attackerPlayerId: number, attackerCardId: number): boolean;
  clearBlockPick(): void;
}

/**
 * Armed-defender click-to-declare. While a defender is armed, clicking one of the local player's
 * battlefield creatures toggles it attacking that defender. Pass `listen` from exactly one mounted
 * component to install the click and Escape handlers; other callers only read and change the state.
 */
export function useCombatPick({ listen = false }: { listen?: boolean } = {}): CombatPick {
  const gameId = useGameId();
  const { localPlayerId } = useGameAccess(gameId);
  const combat = useCombat();
  const selection = useGameSelectionState();
  const players = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  );
  const armed = useSyncExternalStore(
    subscribeArmedDefender,
    () => getArmedDefender(gameId),
  );
  const blockPick = useSyncExternalStore(
    subscribeArmedDefender,
    () => getBlockPick(gameId),
  );
  const active = combat.enabled && combat.canDeclare;
  const blockActive = combat.enabled && combat.canBlock;

  const latest = useRef({ combat, localPlayerId, selectedCardKeys: selection?.selectedCardKeys, players });
  latest.current = { combat, localPlayerId, selectedCardKeys: selection?.selectedCardKeys, players };

  const disarm = useCallback(() => setArmedDefender(gameId, null), [gameId]);

  const clearBlockPick = useCallback(() => setBlockPick(gameId, null), [gameId]);

  useEffect(() => {
    if (!active) {
      disarm();
    }
  }, [active, disarm]);

  useEffect(() => {
    if (!blockActive) {
      clearBlockPick();
    }
  }, [blockActive, clearBlockPick]);

  const selectedOwnIds = useCallback((): number[] => {
    const { localPlayerId: local, selectedCardKeys } = latest.current;
    const ids: number[] = [];
    if (local == null || !selectedCardKeys) {
      return ids;
    }
    selectedCardKeys.forEach((key) => {
      const parsed = parseCardKey(key);
      if (parsed && parsed.playerId === local && parsed.zone === ZoneName.TABLE) {
        ids.push(parsed.cardId);
      }
    });
    return ids;
  }, []);

  const blockSelected = useCallback((attackerPlayerId: number, attackerCardId: number): boolean => {
    const ids = selectedOwnIds();
    if (ids.length === 0) {
      return false;
    }
    ids.forEach((id) => latest.current.combat.block(id, attackerPlayerId, attackerCardId));
    return true;
  }, [selectedOwnIds]);

  const toggleBlockPick = useCallback((attackerPlayerId: number, attackerCardId: number) => {
    const { localPlayerId: local } = latest.current;
    const current = getBlockPick(gameId);
    if (local == null || (current && current.attackerPlayerId === attackerPlayerId
      && current.attackerCardId === attackerCardId)) {
      setBlockPick(gameId, null);
      return;
    }
    setBlockPick(gameId, { attackerPlayerId, attackerCardId, owner: local });
  }, [gameId]);

  const declareSelected = useCallback((playerId: number, cardId?: number): boolean => {
    const { combat: api, localPlayerId: local, selectedCardKeys, players: seated } = latest.current;
    if (local == null || !selectedCardKeys) {
      return false;
    }
    const table = seated?.[local]?.zones[ZoneName.TABLE]?.byId;
    const ids: number[] = [];
    selectedCardKeys.forEach((key) => {
      const parsed = parseCardKey(key);
      if (parsed && parsed.playerId === local && parsed.zone === ZoneName.TABLE) {
        // Summoning sickness is tracked on every permanent, so skip a sick permanent
        // without haste here exactly as the single-card hints dim it (#1763).
        if (isSummoningSick(table?.[parsed.cardId] ?? {})) {
          return;
        }
        ids.push(parsed.cardId);
      }
    });
    if (ids.length === 0) {
      return false;
    }
    ids.forEach((id) => api.declare(id, playerId, cardId ?? -1));
    return true;
  }, []);

  const toggleArm = useCallback((playerId: number, cardId?: number) => {
    const { localPlayerId: local } = latest.current;
    const current = getArmedDefender(gameId);
    if (local == null || (current && current.playerId === playerId && current.cardId === cardId)) {
      setArmedDefender(gameId, null);
      return;
    }
    setArmedDefender(gameId, { playerId, cardId, owner: local });
  }, [gameId]);

  // The listening component is the one that owns the armed state: leaving takes it down too.
  useEffect(() => {
    if (!listen) {
      return undefined;
    }
    return () => {
      setArmedDefender(gameId, null);
      setBlockPick(gameId, null);
    };
  }, [listen, gameId]);

  const isArmed = armed != null;
  const isPicked = blockPick != null;
  useEffect(() => {
    if (!listen || (!isArmed && !isPicked)) {
      return undefined;
    }
    let down: { x: number; y: number; touch: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
    };
    const onClick = (e: MouseEvent) => {
      const current = getArmedDefender(gameId);
      const picked = getBlockPick(gameId);
      const { combat: api, localPlayerId: local } = latest.current;
      if ((!current && !picked) || e.button !== 0 || local == null) {
        return;
      }
      // An arrow / attach pick or an open prompt owns the click (see boardInteractionMode).
      const mode = getBoardMode(gameId);
      if (mode.kind === 'targeting' || mode.kind === 'prompt') {
        return;
      }
      if (down && movedPastClickSlop(down, e)) {
        return;
      }
      const el = e.target instanceof Element ? e.target : null;
      const card = arrowCardAt(el);
      if (card) {
        if (current && card.zone === ZoneName.TABLE && api.isAttackablePermanent(card.playerId, card.cardId)) {
          e.preventDefault();
          e.stopPropagation();
          if (!declareSelected(card.playerId, card.cardId)) {
            setArmedDefender(gameId, { playerId: card.playerId, cardId: card.cardId, owner: local });
          }
          return;
        }
        if (card.zone !== ZoneName.TABLE || card.playerId !== local) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (!current && picked) {
          const blocked = api.blockOf(card.cardId);
          if (blocked && blocked.attackerPlayerId === picked.attackerPlayerId
            && blocked.attackerCardId === picked.attackerCardId) {
            api.removeBlock(card.cardId);
          } else {
            api.block(card.cardId, picked.attackerPlayerId, picked.attackerCardId);
          }
          return;
        }
        if (!current) {
          return;
        }
        const defenderCardId = current.cardId ?? -1;
        const attack = api.attackOf(card.cardId);
        if (attack && attack.defenderPlayerId === current.playerId && attack.defenderCardId === defenderCardId) {
          api.remove(card.cardId);
        } else {
          api.declare(card.cardId, current.playerId, defenderCardId);
        }
        return;
      }
      const target = arrowTargetAt(el);
      if (current && target?.kind === 'player' && api.opponents.some((o) => o.id === target.playerId)) {
        e.preventDefault();
        e.stopPropagation();
        if (!declareSelected(target.playerId)) {
          setArmedDefender(gameId, { playerId: target.playerId, owner: local });
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.MuiDialog-root[role="dialog"]')) {
        e.preventDefault();
        setArmedDefender(gameId, null);
        setBlockPick(gameId, null);
      }
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('click', onClick, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('click', onClick, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [listen, isArmed, isPicked, gameId, declareSelected]);

  return { armed, toggleArm, declareSelected, disarm, blockPick, toggleBlockPick, blockSelected, clearBlockPick };
}
