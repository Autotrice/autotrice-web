import { ZoneName, isBuiltinZone } from '@autotrice/sockatrice';
import { COMMANDER_TAX_PREFIX, MANA_KEY_BY_WIRE, isLifeCounter } from '../../utils/wireMana';
import {
  EMPTY_MANA_POOL,
  MANA_POOL_KEYS,
  type CastableFaceCost,
  type ManaPool,
  type ManaPoolKey,
} from './PlayerBoard/manaPayment';
import type { FacePlay, PendingCast } from './manaCastGate.types';

export interface PlayerCounterSnapshot {
  pool: ManaPool;
  manaCounterIds: Partial<Record<ManaPoolKey, number>>;
  lifeCounter?: { id: number; value: number };
  commanderTaxByCardLower: Map<string, number>;
  commanderTaxIdByCardLower: Map<string, number>;
}

export function readCounterSnapshot(
  countersMap: Record<number, { id: number; name: string; count: number }> | undefined,
): PlayerCounterSnapshot {
  const pool: ManaPool = { ...EMPTY_MANA_POOL };
  const manaCounterIds: Partial<Record<ManaPoolKey, number>> = {};
  const commanderTaxByCardLower = new Map<string, number>();
  const commanderTaxIdByCardLower = new Map<string, number>();
  let lifeCounter: { id: number; value: number } | undefined;

  for (const c of Object.values(countersMap ?? {})) {
    const trimmed = c.name.trim();
    const lower = trimmed.toLowerCase();
    if (isLifeCounter(lower)) {
      lifeCounter = { id: c.id, value: c.count };
      continue;
    }
    const manaKey = MANA_KEY_BY_WIRE[lower];
    if (manaKey) {
      pool[manaKey] = Math.max(0, c.count);
      manaCounterIds[manaKey] = c.id;
      continue;
    }
    if (trimmed.startsWith(COMMANDER_TAX_PREFIX)) {
      const target = trimmed.slice(COMMANDER_TAX_PREFIX.length).trim().toLowerCase();
      if (target) {
        commanderTaxByCardLower.set(target, Math.max(0, c.count));
        commanderTaxIdByCardLower.set(target, c.id);
      }
    }
  }

  return { pool, manaCounterIds, lifeCounter, commanderTaxByCardLower, commanderTaxIdByCardLower };
}

/** Stable serialization key for a counter snapshot's mana pool and life value. */
export function poolSnapshotKey(snapshot: PlayerCounterSnapshot): string {
  return `${snapshot.pool.W},${snapshot.pool.U},${snapshot.pool.B},${snapshot.pool.R},`
    + `${snapshot.pool.G},${snapshot.pool.C},${snapshot.lifeCounter?.value ?? ''}`;
}

export function isCastSourceZone(zoneName: string): boolean {
  return zoneName === ZoneName.HAND || !isBuiltinZone(zoneName);
}

export function isCastTargetZone(zoneName: string): boolean {
  return zoneName === ZoneName.STACK || zoneName === ZoneName.TABLE;
}

/** True when the picked face is an instant or sorcery and the play was aimed at the battlefield. */
export function castsAsSpell(pending: PendingCast, face: CastableFaceCost | undefined): boolean {
  return !!face && !pending.faceDown && pending.targetZone === ZoneName.TABLE && !!pending.spellFaces?.includes(face.label);
}

export function buildFacePlay(
  pending: PendingCast,
  face: CastableFaceCost | undefined,
  asSpell: boolean,
): FacePlay | undefined {
  return face && !pending.faceDown
    ? { activeFace: face.label, asLand: false, ...(asSpell ? { asSpell } : {}) }
    : undefined;
}

export function deductCounterResources(
  countersMap: Record<number, { id: number; name: string; count: number }> | undefined,
  incrementCounter: (playerId: number, counterId: number, delta: number) => void,
  playerId: number,
  spend: ManaPool,
  life: number,
): void {
  const snapshot = readCounterSnapshot(countersMap);

  for (const key of MANA_POOL_KEYS) {
    const amount = spend[key];
    const counterId = snapshot.manaCounterIds[key];
    if (amount > 0 && counterId != null) {
      incrementCounter(playerId, counterId, -amount);
    }
  }

  if (life > 0 && snapshot.lifeCounter) {
    incrementCounter(playerId, snapshot.lifeCounter.id, -life);
  }
}
