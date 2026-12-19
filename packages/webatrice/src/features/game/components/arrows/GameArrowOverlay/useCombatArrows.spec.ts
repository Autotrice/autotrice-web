import { create } from '@bufbuild/protobuf';
import { ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { makeCardKey, makePlayerKey, type CardRegistry } from '../../../utils/CardRegistry/CardRegistryContext';
import { combatArrowId, combatArrowRefs, resolveCombatArrows } from './useCombatArrows';

const rectEl = (left: number, top: number, size: number) => ({
  getBoundingClientRect: () => ({ left, top, width: size, height: size }),
}) as unknown as HTMLElement;

const container = { left: 0, top: 0, width: 800, height: 600 } as DOMRect;

function registryOf(map: Record<string, HTMLElement>): CardRegistry {
  return { get: (key: string) => map[key] ?? null } as unknown as CardRegistry;
}

const combatOf = (defenderCardId: number) => create(ServerInfo_CombatSchema, {
  attack: [{ attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId }],
});

describe('resolveCombatArrows', () => {
  it('draws a red arrow from the attacker to the attacked seat, stopping at its rim', () => {
    const registry = registryOf({
      [makeCardKey(1, 'table', 3)]: rectEl(0, 0, 100),
      [makePlayerKey(2)]: rectEl(400, 0, 100),
    });
    const [arrow] = resolveCombatArrows(combatOf(-1), registry, container);
    expect(arrow).toMatchObject({ arrowId: combatArrowId(3), ownerPlayerId: 1, combat: true, x1: 50, y1: 50 });
    expect(arrow.x2).toBeLessThan(450);
    expect(arrow.x2).toBeGreaterThan(300);
    expect(arrow.color).toContain('rgba');
  });

  it('points at the center of an attacked permanent', () => {
    const registry = registryOf({
      [makeCardKey(1, 'table', 3)]: rectEl(0, 0, 100),
      [makeCardKey(2, 'table', 9)]: rectEl(200, 200, 100),
    });
    const [arrow] = resolveCombatArrows(combatOf(9), registry, container);
    expect([arrow.x2, arrow.y2]).toEqual([250, 250]);
  });

  it('skips attacks whose endpoints are not on screen, and an absent combat', () => {
    expect(resolveCombatArrows(combatOf(-1), registryOf({}), container)).toEqual([]);
    expect(resolveCombatArrows(undefined, registryOf({}), container)).toEqual([]);
  });

  it('keeps combat arrow ids negative so they never collide with server arrows', () => {
    expect(combatArrowId(0)).toBeLessThan(0);
    expect(combatArrowId(5)).not.toBe(combatArrowId(6));
  });

  describe('blocks', () => {
    const blocked = (blockerIds: number[]) => create(ServerInfo_CombatSchema, {
      attack: [{
        attackerPlayerId: 1, attackerCardId: 3, defenderPlayerId: 2, defenderCardId: -1,
        blocker: blockerIds.map((cardId) => ({ playerId: 2, cardId })),
      }],
    });

    it('draws a blue arrow from each blocker to the attacker, badged by order when there are several', () => {
      const registry = registryOf({
        [makeCardKey(1, 'table', 3)]: rectEl(0, 0, 100),
        [makePlayerKey(2)]: rectEl(400, 0, 100),
        [makeCardKey(2, 'table', 7)]: rectEl(200, 300, 100),
        [makeCardKey(2, 'table', 8)]: rectEl(400, 300, 100),
      });
      const arrows = resolveCombatArrows(blocked([7, 8]), registry, container);
      const blocks = arrows.filter((a) => a.testId?.startsWith('combat-block-arrow'));
      expect(blocks).toHaveLength(2);
      expect(blocks[0]).toMatchObject({
        ownerPlayerId: 2, arrowId: combatArrowId(7), x1: 250, y1: 350, x2: 50, y2: 50, badge: '1', combat: true,
      });
      expect(blocks[1].badge).toBe('2');
      expect(blocks[0].color).not.toBe(arrows.find((a) => a.testId === 'combat-arrow-3')?.color);
    });

    it('a single blocker has no badge, and a blocker off screen is skipped', () => {
      const registry = registryOf({
        [makeCardKey(1, 'table', 3)]: rectEl(0, 0, 100),
        [makeCardKey(2, 'table', 7)]: rectEl(200, 300, 100),
      });
      const blocks = resolveCombatArrows(blocked([7]), registry, container).filter((a) => a.ownerPlayerId === 2);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].badge).toBeUndefined();
      expect(resolveCombatArrows(blocked([9]), registry, container).filter((a) => a.ownerPlayerId === 2)).toEqual([]);
    });

    it('combatArrowRefs lists attacks and blocks', () => {
      expect(combatArrowRefs(blocked([7]))).toEqual([
        { ownerPlayerId: 1, arrowId: combatArrowId(3) },
        { ownerPlayerId: 2, arrowId: combatArrowId(7) },
      ]);
    });
  });
});
