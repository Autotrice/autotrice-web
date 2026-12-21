import { deriveWaitingOn, type WaitingOnCombat } from './waitingOn';

const LOCAL = 1;
const REMOTE = 2;

const IDLE_COMBAT: WaitingOnCombat = {
  canDeclare: false,
  canBlock: false,
  canDealDamage: false,
  isDefending: false,
  attackersConfirmed: false,
  blocksConfirmedCount: 0,
  defenderCount: 0,
};

describe('deriveWaitingOn', () => {
  it('returns undefined when nothing is pending', () => {
    expect(deriveWaitingOn({ stackSize: 0 })).toBeUndefined();
    expect(deriveWaitingOn({ stackSize: 0, combat: IDLE_COMBAT, localPlayerId: LOCAL })).toBeUndefined();
  });

  it('puts a server prompt ahead of combat and the stack', () => {
    expect(
      deriveWaitingOn({
        prompt: { responderPlayerId: REMOTE },
        combat: { ...IDLE_COMBAT, canDeclare: true },
        stackSize: 3,
        activePlayerId: LOCAL,
        localPlayerId: LOCAL,
      }),
    ).toEqual({ kind: 'prompt', playerId: REMOTE, local: false, detail: { kind: 'prompt' } });
  });

  it('marks a prompt local when the local player is the responder', () => {
    expect(deriveWaitingOn({ prompt: { responderPlayerId: LOCAL }, stackSize: 0, localPlayerId: LOCAL })).toEqual({
      kind: 'prompt',
      playerId: LOCAL,
      local: true,
      detail: { kind: 'prompt' },
    });
  });

  it('marks a prompt remote when another player is the responder', () => {
    expect(deriveWaitingOn({ prompt: { responderPlayerId: REMOTE }, stackSize: 0, localPlayerId: LOCAL })).toEqual({
      kind: 'prompt',
      playerId: REMOTE,
      local: false,
      detail: { kind: 'prompt' },
    });
  });

  it('reports the declare attackers step', () => {
    expect(deriveWaitingOn({ combat: { ...IDLE_COMBAT, canDeclare: true }, stackSize: 2 })).toEqual({
      kind: 'combat',
      local: true,
      detail: { kind: 'attackers' },
    });
  });

  it('reports the declare blockers step with lock progress for several defenders', () => {
    expect(
      deriveWaitingOn({
        combat: {
          ...IDLE_COMBAT,
          canBlock: true,
          isDefending: true,
          attackersConfirmed: true,
          blocksConfirmedCount: 1,
          defenderCount: 3,
        },
        stackSize: 0,
      }),
    ).toEqual({ kind: 'combat', local: true, detail: { kind: 'blockers', confirmed: 1, total: 3 } });
  });

  it('omits the lock progress for a single defender', () => {
    expect(
      deriveWaitingOn({
        combat: {
          ...IDLE_COMBAT,
          canBlock: true,
          isDefending: true,
          attackersConfirmed: true,
          blocksConfirmedCount: 0,
          defenderCount: 1,
        },
        stackSize: 0,
      }),
    ).toEqual({ kind: 'combat', local: true, detail: { kind: 'blockers' } });
  });

  it('reports a defending player while attackers are unconfirmed', () => {
    expect(
      deriveWaitingOn({
        combat: { ...IDLE_COMBAT, isDefending: true, defenderCount: 2 },
        stackSize: 0,
      }),
    ).toEqual({ kind: 'combat', local: true, detail: { kind: 'blockers', confirmed: 0, total: 2 } });
  });

  it('reports the combat damage step', () => {
    expect(deriveWaitingOn({ combat: { ...IDLE_COMBAT, canDealDamage: true }, stackSize: 0 })).toEqual({
      kind: 'combat',
      local: true,
      detail: { kind: 'damage' },
    });
  });

  it('reports priority for the local active player on a non-empty stack', () => {
    expect(deriveWaitingOn({ stackSize: 1, activePlayerId: LOCAL, localPlayerId: LOCAL })).toEqual({
      kind: 'priority',
      playerId: LOCAL,
      local: true,
      detail: { kind: 'priority' },
    });
  });

  it('reports priority for a remote active player', () => {
    expect(deriveWaitingOn({ stackSize: 2, activePlayerId: REMOTE, localPlayerId: LOCAL })).toEqual({
      kind: 'priority',
      playerId: REMOTE,
      local: false,
      detail: { kind: 'priority' },
    });
  });

  it('shows priority without a name when the store has no active player id', () => {
    expect(deriveWaitingOn({ stackSize: 1, localPlayerId: LOCAL })).toEqual({
      kind: 'priority',
      local: false,
      detail: { kind: 'priority' },
    });
  });
});
