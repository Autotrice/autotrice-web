import { useEffect, useMemo, useRef, useState } from 'react';

import { games, Phase, type Enriched } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import type { ServerInfo_Combat, ServerInfo_Combat_Attack } from '@autotrice/sockatrice/generated';
import { lookupCardsCached, type LookupResult } from '@app/services';
import { useAppDispatch, useAppSelector } from '@app/store';

import {
  clearCombatForceRetry,
  hasCombatForceRetry,
  runCombatForceRetry,
  syncCombatForceRetries,
  useCombatCommands,
  type CombatCommands,
} from '../components/ui/GameBoardCell/useCombatCommands';
import { useGameId } from '../components/ui/GameIdContext';
import { useGameReadOnly } from '../components/ui/GameReadOnlyContext';

export interface CombatOpponent {
  id: number;
  name: string;
}

export interface CombatAttackablePermanent {
  playerId: number;
  playerName: string;
  cardId: number;
  cardName: string;
}

const ATTACKABLE_PERMANENT_RE = /\b(?:Planeswalker|Battle)\b/i;

function isAttackableTypeLine(
  activeFace: string | undefined,
  lookup: LookupResult | undefined,
): boolean {
  if (!lookup?.found) {
    return false;
  }
  const faces = lookup.faces;
  if (faces && faces.length > 0) {
    const face = activeFace
      ? faces.find((f) => f.name.trim().toLowerCase() === activeFace.trim().toLowerCase())
      : faces[0];
    if (face?.typeLine) {
      return ATTACKABLE_PERMANENT_RE.test(face.typeLine);
    }
  }
  return ATTACKABLE_PERMANENT_RE.test(lookup.typeLine ?? '');
}

/** An attack on the local player (or a permanent they control), with the attacker's display name. */
export interface BlockableAttack {
  attack: ServerInfo_Combat_Attack;
  /** Empty when the attacker is face down or no longer visible. */
  attackerName: string;
}

export interface CombatApi {
  /** Combat tracking applies: automated card effects, started game, not a replay or spectator. */
  enabled: boolean;
  /** The local player may declare attackers right now (their declare attackers step, not yet confirmed). */
  canDeclare: boolean;
  /** The local player is attacked (directly or through a permanent they control). */
  isDefending: boolean;
  /** The local player may declare blockers right now (declare blockers step, attackers confirmed, their own blocks not yet confirmed). */
  canBlock: boolean;
  /** The local player has locked their own blocks. Each defending player confirms separately. */
  blocksConfirmedByMe: boolean;
  /** How many defending players there are, and how many of them have locked their blocks. */
  defenderCount: number;
  blocksConfirmedCount: number;
  combat: ServerInfo_Combat | undefined;
  opponents: CombatOpponent[];
  /** Face-up opponent planeswalkers and battles on the battlefield that may be attacked. */
  attackablePermanents: CombatAttackablePermanent[];
  /** True when (@p playerId, @p cardId) is an attackable opponent planeswalker or battle. */
  isAttackablePermanent(playerId: number, cardId: number): boolean;
  /** Attacks the local player may block, in declaration order. */
  blockableAttacks: BlockableAttack[];
  attackOf(cardId: number): ServerInfo_Combat_Attack | undefined;
  /** The attack a local creature blocks, if any. */
  blockOf(cardId: number): ServerInfo_Combat_Attack | undefined;
  isBlockableAttacker(playerId: number, cardId: number): boolean;
  declare(cardId: number, defenderPlayerId: number, defenderCardId?: number, force?: boolean): void;
  remove(cardId: number): void;
  confirmAttackers(unconfirm?: boolean): void;
  block(cardId: number, attackerPlayerId: number, attackerCardId: number, force?: boolean): void;
  removeBlock(cardId: number): void;
  confirmBlockers(unconfirm?: boolean, force?: boolean): void;
  /** The local player may deal combat damage now (active player, combat damage step, attacks declared). */
  canDealDamage: boolean;
  previewDamage: CombatCommands['previewDamage'];
  dealDamage: CombatCommands['dealDamage'];
  undoDamage(): void;
  /** The server's last refusal of one of the local player's combat commands. */
  refusal: Enriched.CombatRefusal | undefined;
  /** The refused command can be sent again with `force` ("Declare anyway"). */
  canForce: boolean;
  forceRefused(): void;
  dismissRefusal(): void;
}

export interface UseCombatOptions {
  /** Defaults to the GameIdContext value; pass it where the hook runs above the provider. */
  gameId?: number;
  /** Defaults to the GameReadOnlyContext value. */
  readOnly?: boolean;
}

export function useCombat(options: UseCombatOptions = {}): CombatApi {
  const contextGameId = useGameId();
  const contextReadOnly = useGameReadOnly();
  const gameId = options.gameId ?? contextGameId;
  const readOnly = options.readOnly ?? contextReadOnly;
  const commands = useCombatCommands(gameId);
  const dispatch = useAppDispatch();

  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const automate = game?.info.automateCardEffects ?? false;
  const started = game?.started ?? false;
  const phase = game?.activePhase;
  const activePlayerId = game?.activePlayerId;
  const combat = game?.combat;
  const refusal = game?.combatRefusal;
  const players = game?.players;
  const localPlayerId = game?.localPlayerId;
  const isSpectator = game?.spectator ?? false;
  const turnNumber = game?.turnNumber;

  // A new step, damage step or turn starts a new set of declarations, so the pending force retries
  // of the old one must not ride along on the next "Declare anyway". The old refusal goes too: with no retry
  // left its "Declare anyway" would do nothing, and dismissing it re-renders so canForce is read
  // again. Only a change clears them: a component mounting mid-step (a context menu) must keep a
  // retry the player is about to pick.
  const stepKey = `${phase}:${activePlayerId}:${turnNumber}:${combat?.damageStep ?? ''}`;
  const lastStepKey = useRef(stepKey);
  useEffect(() => {
    if (lastStepKey.current !== stepKey) {
      lastStepKey.current = stepKey;
      clearCombatForceRetry(gameId);
      if (gameId != null) {
        dispatch(games.Actions.combatRefusalDismissed({ gameId }));
      }
    }
  }, [gameId, stepKey, dispatch]);

  const enabled = gameId != null && automate && started && !readOnly && !isSpectator && localPlayerId != null;
  const canDeclare = enabled
    && phase === Phase.DeclareAttackers
    && activePlayerId === localPlayerId
    && !combat?.attackersConfirmed;
  const isDefending = enabled && (combat?.attack.some((a) => a.defenderPlayerId === localPlayerId) ?? false);
  // blockersConfirmed means every defender has confirmed, so it covers the local player too.
  const blocksConfirmedByMe = isDefending
    && (!!combat?.blockersConfirmed
      || (localPlayerId != null && (combat?.blockersConfirmedPlayerId.includes(localPlayerId) ?? false)));
  const canBlock = isDefending
    && phase === Phase.DeclareBlockers
    && !!combat?.attackersConfirmed
    && !blocksConfirmedByMe
    && !combat?.damageStep;
  const defenderCount = new Set(combat?.attack.map((a) => a.defenderPlayerId) ?? []).size;
  const blocksConfirmedCount = combat?.blockersConfirmed
    ? defenderCount
    : (combat?.blockersConfirmedPlayerId.length ?? 0);

  const canDealDamage = enabled
    && phase === Phase.CombatDamage
    && activePlayerId === localPlayerId
    && (combat?.attack.length ?? 0) > 0;

  const opponents = useMemo<CombatOpponent[]>(() => {
    if (!players) {
      return [];
    }
    return Object.values(players)
      .filter((p) => p.properties.playerId !== localPlayerId && !p.properties.conceded && !p.properties.spectator)
      .map((p) => ({ id: p.properties.playerId, name: p.properties.userInfo?.name ?? `#${p.properties.playerId}` }));
  }, [players, localPlayerId]);

  const opponentCardNames = useMemo(() => {
    if (!canDeclare || !players) {
      return '';
    }
    const names = new Set<string>();
    for (const opp of opponents) {
      const table = players[opp.id]?.zones[ZoneName.TABLE];
      if (!table) {
        continue;
      }
      for (const id of table.order) {
        const card = table.byId[id];
        if (card && !card.faceDown && card.name) {
          names.add(card.name);
        }
      }
    }
    return Array.from(names).sort().join('\n');
  }, [canDeclare, players, opponents]);

  const [opponentMeta, setOpponentMeta] = useState<Map<string, LookupResult>>(() => new Map());
  useEffect(() => {
    if (!canDeclare || !opponentCardNames) {
      return;
    }
    let cancelled = false;
    void lookupCardsCached(opponentCardNames.split('\n')).then(
      (results) => {
        if (!cancelled) {
          setOpponentMeta(results);
        }
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [canDeclare, opponentCardNames]);

  const attackablePermanents = useMemo<CombatAttackablePermanent[]>(() => {
    if (!canDeclare || !players) {
      return [];
    }
    const out: CombatAttackablePermanent[] = [];
    for (const opp of opponents) {
      const table = players[opp.id]?.zones[ZoneName.TABLE];
      if (!table) {
        continue;
      }
      for (const id of table.order) {
        const card = table.byId[id];
        if (!card || card.faceDown || !card.name) {
          continue;
        }
        if (isAttackableTypeLine(card.activeFace, opponentMeta.get(card.name))) {
          out.push({
            playerId: opp.id,
            playerName: opp.name,
            cardId: card.id,
            cardName: card.activeFace || card.name,
          });
        }
      }
    }
    return out;
  }, [canDeclare, players, opponents, opponentMeta]);

  const blockableAttacks = useMemo<BlockableAttack[]>(() => {
    if (!isDefending || !combat) {
      return [];
    }
    return combat.attack
      .filter((a) => a.defenderPlayerId === localPlayerId)
      .map((attack) => {
        const card = players?.[attack.attackerPlayerId]?.zones[ZoneName.TABLE]?.byId[attack.attackerCardId];
        return { attack, attackerName: card && !card.faceDown ? card.name : '' };
      });
  }, [isDefending, combat, players, localPlayerId]);

  // A force retry only survives while it still matches the server's combat: retries the server has
  // applied are dropped, and a new turn, phase or damage step drops all of them.
  const turnNumber = game?.turnNumber;
  const stepKey = `${turnNumber ?? ''}:${activePlayerId ?? ''}:${phase ?? ''}:${combat?.damageStep ?? ''}`;
  useEffect(() => {
    syncCombatForceRetries(gameId, combat, localPlayerId, stepKey);
  }, [gameId, combat, localPlayerId, stepKey]);

  const canForce = refusal != null && hasCombatForceRetry(gameId);

  return useMemo<CombatApi>(() => ({
    enabled,
    canDeclare,
    isDefending,
    canBlock,
    blocksConfirmedByMe,
    defenderCount,
    blocksConfirmedCount,
    combat,
    opponents,
    attackablePermanents,
    isAttackablePermanent: (playerId, cardId) =>
      attackablePermanents.some((p) => p.playerId === playerId && p.cardId === cardId),
    blockableAttacks,
    attackOf: (cardId) =>
      combat?.attack.find((a) => a.attackerPlayerId === localPlayerId && a.attackerCardId === cardId),
    blockOf: (cardId) =>
      combat?.attack.find((a) => a.blocker.some((b) => b.playerId === localPlayerId && b.cardId === cardId)),
    isBlockableAttacker: (playerId, cardId) =>
      blockableAttacks.some((b) => b.attack.attackerPlayerId === playerId && b.attack.attackerCardId === cardId),
    declare: (cardId, defenderPlayerId, defenderCardId = -1, force = false) =>
      commands?.declareAttacker(cardId, defenderPlayerId, defenderCardId, force),
    remove: (cardId) => commands?.removeAttacker(cardId),
    confirmAttackers: (unconfirm = false) => commands?.confirmAttackers(unconfirm),
    block: (cardId, attackerPlayerId, attackerCardId, force = false) =>
      commands?.declareBlocker(cardId, attackerPlayerId, attackerCardId, force),
    removeBlock: (cardId) => commands?.removeBlocker(cardId),
    confirmBlockers: (unconfirm = false, force = false) => commands?.confirmBlockers(unconfirm, force),
    canDealDamage,
    previewDamage: (onPlan, onError, assignments) => commands?.previewDamage(onPlan, onError, assignments),
    dealDamage: (onError, assignments) => commands?.dealDamage(onError, assignments),
    undoDamage: () => commands?.undoDamage(),
    refusal,
    canForce,
    forceRefused: () => {
      if (gameId == null) {
        return;
      }
      dispatch(games.Actions.combatRefusalDismissed({ gameId }));
      runCombatForceRetry(gameId);
    },
    dismissRefusal: () => {
      if (gameId == null) {
        return;
      }
      clearCombatForceRetry(gameId);
      dispatch(games.Actions.combatRefusalDismissed({ gameId }));
    },
  }), [
    enabled, canDeclare, isDefending, canBlock, blocksConfirmedByMe, defenderCount, blocksConfirmedCount,
    combat, opponents, attackablePermanents, blockableAttacks, localPlayerId, commands,
    refusal, canForce, gameId, dispatch, canDealDamage,
  ]);
}
