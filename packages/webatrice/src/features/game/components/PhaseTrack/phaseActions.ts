import { Phase } from '@autotrice/data';
import type { ActionId } from '@app/feature-widgets/shortcuts';

export const PHASE_COUNT = 11;

export const PHASE_SHORTCUT_ACTIONS = [
  'game.setPhase0',
  'game.setPhase1',
  'game.setPhase2',
  'game.setPhase3',
  'game.setPhase4',
  'game.setPhase5',
  'game.setPhase6',
  'game.setPhase7',
  'game.setPhase8',
  'game.setPhase9',
  'game.setPhase10',
] as const satisfies readonly ActionId[];

export function nextPhase(current: number): Phase {
  return current >= 0 ? (current + 1) % PHASE_COUNT : Phase.Untap;
}

export function previousPhase(current: number): Phase {
  return current > 0 ? current - 1 : PHASE_COUNT - 1;
}

export type PhaseFollowUp = 'untapAll' | 'drawOne' | null;

export interface NextPhaseActionPlan {
  advance: 'nextTurn' | { phase: Phase };
  then: PhaseFollowUp;
}

export function nextPhaseActionPlan(current: number): NextPhaseActionPlan {
  const phase = nextPhase(current);
  return {
    advance: phase === Phase.Untap ? 'nextTurn' : { phase },
    then: phaseFollowUp(phase),
  };
}

function phaseFollowUp(phase: Phase): PhaseFollowUp {
  switch (phase) {
    case Phase.Untap:
      return 'untapAll';
    case Phase.Draw:
      return 'drawOne';
    default:
      return null;
  }
}

/**
 * ServerInfo_Game.rules_capabilities bit 11 (CapTurnStartSteps, server #2013): with automation on, the server untaps
 * the active player's permanents in the untap step and draws the turn's card itself. The client then sends neither
 * its untap-all after passing the turn nor its draw after stepping into the draw step: those would untap past the
 * server's holds and draw a second card.
 */
export const TURN_START_STEPS_BIT = 11n;

/**
 * Whether the server refuses `Command_NextTurn` from a player who is not active. No capability bit says so; a server
 * with any bit set is an Autotrice server, which has the rule. Stock Cockatrice does not know the field and lets every
 * seated player pass.
 */
export function serverLimitsPassToActivePlayer(rulesCapabilities: bigint | undefined): boolean {
  return (rulesCapabilities ?? 0n) !== 0n;
}

export function serverRunsTurnStart(rulesCapabilities: bigint | undefined): boolean {
  return ((rulesCapabilities ?? 0n) >> TURN_START_STEPS_BIT) & 1n ? true : false;
}
