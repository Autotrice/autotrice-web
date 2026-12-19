/** The quick actions offered for one selected permanent. */
export type PermanentActionKind = 'attack' | 'block' | 'activate' | 'tap' | 'untap' | 'more';

export interface PermanentAction {
  kind: PermanentActionKind;
  /** Shown but not usable right now (the player may not act on this card). */
  disabled?: boolean;
}

export interface PermanentActionInput {
  isSelf: boolean;
  readOnly: boolean;
  zone: string | null | undefined;
  selectedCount: number;
  tapped: boolean;
  isCreature: boolean;
  /** The local player may act on this seat (see PlayerBoardPermissions.canAct). */
  canAct: boolean;
  /** The declare attackers step is open for the local player. */
  canAttack: boolean;
  /** The declare blockers step is open for the local player. */
  canBlock: boolean;
  /** Automated non-mana abilities the server lists for this card. */
  abilityCount: number;
}

/**
 * The quick actions for a seat selection: none unless exactly one card on the
 * local player's battlefield is selected, otherwise at most three actions in
 * priority order (attack, block, activate, tap/untap) plus the overflow button
 * that always opens the full card menu.
 */
export function permanentActionsFor({
  isSelf,
  readOnly,
  zone,
  selectedCount,
  tapped,
  isCreature,
  canAct,
  canAttack,
  canBlock,
  abilityCount,
}: PermanentActionInput): PermanentAction[] {
  if (!isSelf || readOnly || zone !== 'battlefield' || selectedCount !== 1) {
    return [];
  }
  const actions: PermanentAction[] = [];
  if (canAttack && isCreature && !tapped) {
    actions.push({ kind: 'attack' });
  }
  if (canBlock && isCreature && !tapped) {
    actions.push({ kind: 'block' });
  }
  if (abilityCount > 0) {
    actions.push({ kind: 'activate', ...(canAct ? {} : { disabled: true }) });
  }
  actions.push({ kind: tapped ? 'untap' : 'tap', ...(canAct ? {} : { disabled: true }) });
  return [...actions.slice(0, 3), { kind: 'more' }];
}
