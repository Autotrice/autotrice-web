import { Phase } from '@autotrice/data';

import { deriveWaitingOn, type WaitingOnCombat, type WaitingOnInput, type WaitingOnRemoteCombat } from './waitingOn';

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

  it('waits for the players who still have to keep their opening hand, after everything else', () => {
    const input = { stackSize: 0, activePlayerId: LOCAL, localPlayerId: LOCAL };
    expect(deriveWaitingOn({ ...input, keepingPlayerIds: [REMOTE] })).toEqual({
      kind: 'keepHand', playerId: REMOTE, local: false, detail: { kind: 'keepHand' },
    });
    expect(deriveWaitingOn({ ...input, keepingPlayerIds: [LOCAL, REMOTE] })).toEqual({
      kind: 'keepHand', playerId: LOCAL, playerIds: [LOCAL, REMOTE], local: true, detail: { kind: 'keepHand' },
    });
    expect(deriveWaitingOn({ ...input, stackSize: 1, keepingPlayerIds: [REMOTE] })?.kind).toBe('priority');
    expect(deriveWaitingOn({ ...input, keepingPlayerIds: [] })).toBeUndefined();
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

  it('does not tell a defender to declare blockers while attackers are unconfirmed', () => {
    expect(
      deriveWaitingOn({
        combat: { ...IDLE_COMBAT, isDefending: true, defenderCount: 2 },
        stackSize: 0,
      }),
    ).toBeUndefined();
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

  describe('other players in combat', () => {
    const SEATED = [1, 2, 3, 4];
    const CARA = 3;
    const DAN = 4;
    const remote = (over: Partial<WaitingOnRemoteCombat> = {}): WaitingOnRemoteCombat => ({
      attack: [{ defenderPlayerId: REMOTE }],
      attackersConfirmed: false,
      blockersConfirmed: false,
      blockersConfirmedPlayerId: [],
      damageStep: 0,
      ...over,
    });
    const run = (over: Partial<WaitingOnInput>) =>
      deriveWaitingOn({ stackSize: 0, localPlayerId: LOCAL, seatedPlayerIds: SEATED, automatedCombat: true, ...over });

    it('names a remote active player who declared but has not confirmed attackers', () => {
      expect(
        run({ remoteCombat: remote(), activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE }),
      ).toEqual({ kind: 'combat', playerId: REMOTE, local: false, detail: { kind: 'attackers' } });
    });

    it('says nothing once attackers are confirmed', () => {
      expect(
        run({ remoteCombat: remote({ attackersConfirmed: true }), activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE }),
      ).toBeUndefined();
    });

    it('names one remote defender who has not locked blocks', () => {
      expect(
        run({ remoteCombat: remote({ attackersConfirmed: true }), activePhase: Phase.DeclareBlockers, activePlayerId: LOCAL }),
      ).toEqual({ kind: 'combat', playerId: REMOTE, local: false, detail: { kind: 'blockers' } });
    });

    it('names several pending defenders with lock progress', () => {
      expect(
        run({
          remoteCombat: remote({
            attack: [{ defenderPlayerId: REMOTE }, { defenderPlayerId: CARA }, { defenderPlayerId: DAN }],
            attackersConfirmed: true,
            blockersConfirmedPlayerId: [REMOTE],
          }),
          activePhase: Phase.DeclareBlockers,
          activePlayerId: LOCAL,
        }),
      ).toEqual({
        kind: 'combat',
        playerId: CARA,
        playerIds: [CARA, DAN],
        local: false,
        detail: { kind: 'blockers', confirmed: 1, total: 3 },
      });
    });

    it('is silent when every block is locked or the damage step has begun', () => {
      const confirmed = remote({ attackersConfirmed: true });
      expect(
        run({ remoteCombat: { ...confirmed, blockersConfirmed: true }, activePhase: Phase.DeclareBlockers, activePlayerId: LOCAL }),
      ).toBeUndefined();
      expect(
        run({ remoteCombat: { ...confirmed, damageStep: 1 }, activePhase: Phase.DeclareBlockers, activePlayerId: LOCAL }),
      ).toBeUndefined();
      expect(run({ remoteCombat: confirmed, activePhase: Phase.CombatDamage, activePlayerId: REMOTE })).toBeUndefined();
    });

    it('never names the local player, a conceded or a departed player', () => {
      const attack = [{ defenderPlayerId: LOCAL }, { defenderPlayerId: REMOTE }, { defenderPlayerId: CARA }];
      expect(
        run({
          remoteCombat: remote({ attack, attackersConfirmed: true }),
          activePhase: Phase.DeclareBlockers,
          activePlayerId: REMOTE,
          seatedPlayerIds: [LOCAL, CARA],
        }),
      ).toMatchObject({ playerId: CARA, detail: { kind: 'blockers', confirmed: 0, total: 2 } });
      expect(
        run({
          remoteCombat: remote({ attackersConfirmed: true }),
          activePhase: Phase.DeclareBlockers,
          activePlayerId: LOCAL,
          seatedPlayerIds: [LOCAL],
        }),
      ).toBeUndefined();
      expect(
        run({ remoteCombat: remote(), activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE, seatedPlayerIds: [LOCAL] }),
      ).toBeUndefined();
    });

    it('names the active player before the first attacker is declared', () => {
      const input = { activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE };
      const expected = { kind: 'combat', playerId: REMOTE, local: false, detail: { kind: 'attackers' } };
      expect(run({ ...input, remoteCombat: undefined })).toEqual(expected);
      expect(run({ ...input, remoteCombat: remote({ attack: [] }) })).toEqual(expected);
    });

    it('keeps stack priority when no attacker is declared yet and the stack is not empty', () => {
      expect(
        run({ activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE, remoteCombat: undefined, stackSize: 1 }),
      ).toMatchObject({ kind: 'priority', playerId: REMOTE });
    });

    it('names the active player to a defender while attackers are unconfirmed', () => {
      expect(
        run({
          combat: { ...IDLE_COMBAT, isDefending: true, defenderCount: 1 },
          remoteCombat: remote(),
          activePhase: Phase.DeclareAttackers,
          activePlayerId: CARA,
        }),
      ).toEqual({ kind: 'combat', playerId: CARA, local: false, detail: { kind: 'attackers' } });
    });

    it('shows a defender who locked blocks the defenders still pending', () => {
      expect(
        run({
          combat: { ...IDLE_COMBAT, isDefending: true, attackersConfirmed: true, defenderCount: 2 },
          remoteCombat: remote({
            attack: [{ defenderPlayerId: LOCAL }, { defenderPlayerId: CARA }],
            attackersConfirmed: true,
            blockersConfirmedPlayerId: [LOCAL],
          }),
          activePhase: Phase.DeclareBlockers,
          activePlayerId: REMOTE,
        }),
      ).toMatchObject({ playerId: CARA, detail: { kind: 'blockers', confirmed: 1, total: 2 } });
    });

    it('shows no remote combat wait when combat is not automated', () => {
      const input = { activePhase: Phase.DeclareAttackers, activePlayerId: REMOTE, automatedCombat: false };
      expect(run({ ...input, remoteCombat: undefined })).toBeUndefined();
      expect(run({ ...input, remoteCombat: remote() })).toBeUndefined();
      expect(run({ ...input, remoteCombat: undefined, stackSize: 1 })).toMatchObject({ kind: 'priority' });
    });

    it('lets the local combat step win over a remote one', () => {
      expect(
        run({
          combat: { ...IDLE_COMBAT, canBlock: true, isDefending: true, attackersConfirmed: true, defenderCount: 2 },
          remoteCombat: remote({ attack: [{ defenderPlayerId: LOCAL }, { defenderPlayerId: REMOTE }], attackersConfirmed: true }),
          activePhase: Phase.DeclareBlockers,
          activePlayerId: CARA,
        }),
      ).toMatchObject({ local: true, detail: { kind: 'blockers' } });
    });

    it('puts remote combat ahead of stack priority but behind a prompt', () => {
      const input = {
        remoteCombat: remote(),
        activePhase: Phase.DeclareAttackers,
        activePlayerId: REMOTE,
        stackSize: 2,
      };
      expect(run(input)).toMatchObject({ kind: 'combat' });
      expect(run({ ...input, prompt: { responderPlayerId: CARA } })).toMatchObject({ kind: 'prompt' });
    });
  });

  it('treats -1 sentinel ids as absent', () => {
    expect(deriveWaitingOn({ prompt: { responderPlayerId: -1 }, stackSize: 0, localPlayerId: -1 })).toEqual({
      kind: 'prompt',
      local: false,
      detail: { kind: 'prompt' },
    });
    expect(deriveWaitingOn({ stackSize: 1, activePlayerId: -1, localPlayerId: -1 })).toEqual({
      kind: 'priority',
      local: false,
      detail: { kind: 'priority' },
    });
    expect(
      deriveWaitingOn({
        automatedCombat: true,
        remoteCombat: { attack: [], attackersConfirmed: false, blockersConfirmed: false, blockersConfirmedPlayerId: [], damageStep: 0 },
        activePhase: Phase.DeclareAttackers,
        activePlayerId: -1,
        stackSize: 0,
      }),
    ).toBeUndefined();
  });

  it('carries the prompt card name', () => {
    expect(
      deriveWaitingOn({ prompt: { responderPlayerId: REMOTE, sourceCardName: 'Bolt' }, stackSize: 0, localPlayerId: LOCAL }),
    ).toMatchObject({ kind: 'prompt', cardName: 'Bolt' });
    expect(deriveWaitingOn({ prompt: { responderPlayerId: REMOTE, sourceCardName: '' }, stackSize: 0 })).not.toHaveProperty(
      'cardName',
    );
  });
});
