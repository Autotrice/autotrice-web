import type { CommanderCounterViewModel } from './playerBoard.types';

/** The server refuses to lower or remove a poison or commander-damage counter for anybody but a judge. */
export const canLowerCounter = (kind: CommanderCounterViewModel['kind'], isJudge: boolean): boolean => isJudge || kind === 'tax';
