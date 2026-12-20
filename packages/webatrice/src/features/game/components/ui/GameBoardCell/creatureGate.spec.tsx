import { vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { makeCard } from '@autotrice/data/testing';

import { projectBattlefieldCard } from './usePlayerSeatViewModel';
import { gateSummoningSick, resetCreatureCache, typeLineIsCreature, useCreatureGate } from './creatureGate';

const readCardPlacement = vi.hoisted(() => vi.fn());
vi.mock('../../battlefield/Battlefield/readCardPlacement', () => ({ readCardPlacement }));

const TYPES: Record<string, string> = {
  Bears: 'Creature — Bear',
  Forest: 'Basic Land — Forest',
  'Mutavault': 'Land',
};

function project(name: string, extra: { pt?: string; hasHaste?: boolean } = {}) {
  return projectBattlefieldCard(1, makeCard({ id: 1, name, summoningSick: true, ...extra }), 1);
}

describe('summoning-sick creature gate', () => {
  beforeEach(() => {
    resetCreatureCache();
    readCardPlacement.mockReset();
    readCardPlacement.mockImplementation(async (name: string) => ({ typeLine: TYPES[name] }));
  });

  it('reads Creature from a type line, ignoring subtypes', () => {
    expect(typeLineIsCreature('Artifact Creature — Golem')).toBe(true);
    expect(typeLineIsCreature('Basic Land — Forest')).toBe(false);
    expect(typeLineIsCreature('Enchantment — Creature Aura')).toBe(false);
    expect(typeLineIsCreature(undefined)).toBe(false);
  });

  it('keeps the marker on a sick creature once its type line resolves', async () => {
    const { result } = renderHook(() => useCreatureGate([project('Bears', { pt: '2/2' }), project('Bears')]));
    expect(result.current[0].summoningSick).toBe(true);
    await waitFor(() => expect(result.current[1].summoningSick).toBe(true));
  });

  it('shows no marker on a sick land', async () => {
    const cards = [project('Forest')];
    const { result } = renderHook(() => useCreatureGate(cards));
    await act(async () => {
      await Promise.resolve();
    });
    expect(readCardPlacement).toHaveBeenCalledWith('Forest');
    expect(result.current[0].summoningSick).toBeUndefined();
  });

  it('shows the marker on an animated land that has P/T', () => {
    const cards = [project('Mutavault', { pt: '2/2' })];
    const { result } = renderHook(() => useCreatureGate(cards));
    expect(result.current[0].summoningSick).toBe(true);
    expect(readCardPlacement).not.toHaveBeenCalled();
  });

  it('shows no marker for a hasty creature', () => {
    expect(project('Bears', { pt: '2/2', hasHaste: true }).summoningSick).toBeUndefined();
    expect(gateSummoningSick([project('Bears', { pt: '2/2', hasHaste: true })], () => true)[0].summoningSick).toBeUndefined();
  });
});
