import type { GameCommands } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import type { useManaCommands } from './GameBoardCell/useManaCommands';
import type { PayCostError } from './PlayerBoard/PayCostDialog';
import type { CastableFaceCost, ManaPool } from './PlayerBoard/manaPayment';
import type { KickerChoice, KickerManaCosts, KickerOptions } from './PlayerBoard/kickerOptions';
import type { SeatCardMeta } from './PlayerBoard/useSeatCardMetadata';

export interface MoveCommitCallbacks {
  onSuccess?: () => void;
  onError?: () => void;
}

/**
 * The face a multi-face card is played as when the cast dialog picked it. `asLand` plays it as the turn's land:
 * onto the battlefield, never the stack, with no cost.
 */
export interface FacePlay {
  activeFace: string;
  asLand: boolean;
  /** An instant or sorcery face: a play aimed at the battlefield goes onto the stack instead. */
  asSpell?: boolean;
}

/** `cast`: the gate priced the play as a spell (paid, free or cast without paying), wherever it was aimed. */
export type GateCommitFn = (callbacks?: MoveCommitCallbacks, play?: FacePlay, cast?: boolean) => void;

export interface GateCardPlayArgs {
  startPlayerId: number;
  startZone: string;
  targetZone?: string;
  cardId: number;
  cardName: string;
  faceDown?: boolean;
  /** The face the move already names (Command_MoveCard active_face): only that face is priced. */
  activeFace?: string;
}

export interface ManaCastGate {
  /** Intercept a MoveCardParams if it represents a local player cast in an automated game. */
  gateMove(params: MoveCardParams, commit: GateCommitFn): void;
  /** Direct entry point for non-useMoveCard cast paths (e.g. playAndCreateArrow). */
  gateCardPlay(args: GateCardPlayArgs, commit: GateCommitFn): void;
  /** Feed hydrated card metadata from local PlayerSeat so common casts resolve synchronously. */
  registerCardMeta(metaByName: ReadonlyMap<string, SeatCardMeta>): void;
}

export interface PendingCast {
  playerId: number;
  startZone: string;
  targetZone?: string;
  cardId: number;
  cardName: string;
  faces: readonly CastableFaceCost[];
  /** Labels of the faces that are instants or sorceries: those are always cast onto the stack. */
  spellFaces?: readonly string[];
  commanderTax: number;
  faceDown?: boolean;
  kickerOptions?: KickerOptions | null;
  kickerManaCosts?: KickerManaCosts;
  commit: GateCommitFn;
}

export interface ServerPayCostOffer {
  playerId: number;
  cardId: number;
  cardName: string;
  plan: GameCommands.PayCostPlan | null;
  error: PayCostError | null;
  kickerOptions: KickerOptions | null;
  kickerChoice: KickerChoice;
  /** The cost has X (sticky once seen); `x` is the caster's choice, null until made. */
  hasX?: boolean;
  x?: number | null;
  altCostRefused?: boolean;
  /** Where the spell was cast from: a payment the rules refuse sends it back there. */
  startZone?: string;
  /** The commander tax before the cast, so a spell sent back to the command zone takes back what the cast added. */
  commanderTaxBefore?: number;
}

/**
 * A cast the server says the rules forbid (a CAST_RESTRICTED notice about it): nothing was paid. The caster picks
 * whether the spell goes back where it was cast from or stays on the stack (manual play always works).
 */
export interface CastRefusal {
  playerId: number;
  stackCardId: number;
  startZone?: string;
  cardName: string;
  reason: string;
  commanderTaxBefore?: number;
  /**
   * A refusal the gate did not watch the cast for (a card it could not look up, a multi-card move, ...): where the
   * spell came from is unknown, so the caster only learns why and moves it back by hand if need be.
   */
  unwatched?: boolean;
}

export interface ManaCastGateController {
  gameId: number | undefined;
  gate: ManaCastGate;
  pending: PendingCast | null;
  serverPayCost: ServerPayCostOffer | null;
  serverPreviewInFlight: boolean;
  confirmPayment: (
    spend: ManaPool,
    life: number,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    needsServerPay?: boolean,
    x?: number | null,
  ) => void;
  autoTapAndCast: (
    autoTap: GameCommands.PayCostAutoTapPlan,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    x?: number | null,
  ) => void;
  castFree: (face?: CastableFaceCost) => void;
  playLand: (face: CastableFaceCost) => void;
  cancel: () => void;
  confirmServerPayCost: (payment: GameCommands.PayCostPlan['pool'], life: number, force?: boolean) => void;
  confirmServerAutoTap: (autoTap: GameCommands.PayCostAutoTapPlan) => void;
  serverExcludedSourceIds: readonly number[];
  toggleServerExcludeSource: (cardId: number) => void;
  clearServerExcludedSources: () => void;
  chooseServerKicker: (choice: KickerChoice) => void;
  chooseServerPayCostX: (x: number) => void;
  refreshServerPayCost: () => void;
  dismissServerPayCost: () => void;
  castRefusal: CastRefusal | null;
  returnRefusedCast: () => void;
  keepRefusedCast: () => void;
  manaCommands: ReturnType<typeof useManaCommands>;
}
