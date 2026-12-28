import { create } from '@bufbuild/protobuf';
import { ZoneName } from '@autotrice/sockatrice';
import { ServerInfo_CardCounterSchema } from '@autotrice/sockatrice/generated';
import type { Enriched } from '@autotrice/data';
import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeZoneEntry } from '@autotrice/data/testing';

import { abilityBoardRevision } from './useAbilityBoardRevision';

const SAGA_ID = 7;

function game({
  lore = 1,
  opponentTable = [makeCard({ id: 50, name: 'Grizzly Bears' })],
  over = {},
}: {
  lore?: number;
  opponentTable?: ReturnType<typeof makeCard>[];
  over?: Partial<Enriched.GameEntry>;
} = {}): Enriched.GameEntry {
  const saga = makeCard({
    id: SAGA_ID,
    name: 'Urza\'s Saga',
    counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: 'lore', value: lore })],
  });
  return makeGameEntry({
    started: true,
    players: {
      1: makePlayerEntry({
        properties: makePlayerProperties({ playerId: 1 }),
        zones: { [ZoneName.TABLE]: makeZoneEntry({ name: ZoneName.TABLE, cards: [saga] }) },
      }),
      2: makePlayerEntry({
        properties: makePlayerProperties({ playerId: 2 }),
        zones: { [ZoneName.TABLE]: makeZoneEntry({ name: ZoneName.TABLE, cards: opponentTable }) },
      }),
    },
    ...over,
  });
}

describe('abilityBoardRevision', () => {
  it('is empty for a game the store does not hold', () => {
    expect(abilityBoardRevision(undefined, SAGA_ID)).toBe('');
  });

  it('is stable while nothing that can grant an ability changes', () => {
    expect(abilityBoardRevision(game(), SAGA_ID)).toBe(abilityBoardRevision(game(), SAGA_ID));
  });

  it('changes when the card gets a lore counter (a Saga chapter)', () => {
    expect(abilityBoardRevision(game({ lore: 2 }), SAGA_ID)).not.toBe(abilityBoardRevision(game({ lore: 1 }), SAGA_ID));
  });

  it('changes when a permanent enters or leaves any battlefield', () => {
    expect(abilityBoardRevision(game({ opponentTable: [] }), SAGA_ID)).not.toBe(abilityBoardRevision(game(), SAGA_ID));
  });

  it('changes when the stack, the resolve history, the lasting effects or the turn change', () => {
    const base = abilityBoardRevision(game(), SAGA_ID);
    expect(abilityBoardRevision(game({ over: { stackOrder: [{ playerId: 1, cardId: 99 }] } }), SAGA_ID)).not.toBe(base);
    const resolved: Enriched.ResolveHistoryEntry = {
      id: 3, label: 'Urza\'s Saga', kind: 'spell', controllerPlayerId: 1, turn: 2, phase: 3,
      activePlayerId: 1, groupId: 0, groupSize: 1, isStep: false,
    };
    expect(abilityBoardRevision(game({ over: { resolveHistory: [resolved] } }), SAGA_ID)).not.toBe(base);
    expect(abilityBoardRevision(game({ over: { effects: ['Animate'] } }), SAGA_ID)).not.toBe(base);
    expect(abilityBoardRevision(game({ over: { turnNumber: 5 } }), SAGA_ID)).not.toBe(base);
  });

  it('changes when an Equipment or Aura is attached to the card or moved off it', () => {
    const equipment = (attachCardId: number) => makeCard({
      id: 51, name: 'Bonesplitter', attachPlayerId: 1, attachZone: ZoneName.TABLE, attachCardId,
    });
    const loose = abilityBoardRevision(game({ opponentTable: [equipment(-1)] }), SAGA_ID);
    const equipped = abilityBoardRevision(game({ opponentTable: [equipment(SAGA_ID)] }), SAGA_ID);
    const elsewhere = abilityBoardRevision(game({ opponentTable: [equipment(99)] }), SAGA_ID);
    expect(equipped).not.toBe(loose);
    expect(elsewhere).toBe(loose);
  });

  it('ignores counters on other permanents', () => {
    const counted = makeCard({
      id: 50,
      name: 'Grizzly Bears',
      counterList: [create(ServerInfo_CardCounterSchema, { id: 1, counterType: '+1/+1', value: 3 })],
    });
    expect(abilityBoardRevision(game({ opponentTable: [counted] }), SAGA_ID)).toBe(abilityBoardRevision(game(), SAGA_ID));
  });
});
