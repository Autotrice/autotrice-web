// The seat contract: what a player's board shows (PlayerBoardModel) and what it
// can ask for (PlayerBoardCommands). GameBoardCell builds the model from
// Datatrice state (usePlayerSeatViewModel) and the commands from the WebClient
// (usePlayer*Commands); views receive only these interfaces, never selectors or
// request builders. See docs/webatrice-solid-refactor-plan.md §5 (PB-01).
//
// Type-only: this module must not construct requests.

import type { FoilFinish } from '@app/types';
import type { ZoneNameValue } from '@autotrice/sockatrice';
import type { Command_MoveCard_Intent, MoveCardParams, ServerInfo_CardMana } from '@autotrice/sockatrice/generated';
import type { ColorRGBA } from '@app/types';

import type { BattlefieldSlot } from '../../battlefield/Battlefield/battlefieldLayout';

export interface PlayerCardViewModel {
  id: string;
  name: string;
  scryfallId: string;
  annotation?: string;
  /** Counters on the card (zone viewer and info panel show them; the battlefield draws them on the card). */
  counters?: readonly { id: number; value: number; counterType?: string }[];
  /** True when the card is currently face down (e.g. cast face down onto the stack). */
  faceDown?: boolean;
  /** DECK-FOIL: the card's foil finish (webatrice#287); absent for non-foil or face-down cards. */
  foil?: FoilFinish;
  /** Face the server reports for a card on the stack or battlefield (ServerInfo_Card.active_face). */
  activeFace?: string;
  /** Original owner's display name when the card is controlled by another player. */
  originalOwnerName?: string;
  /** Server `ability_token`: a stack object standing for an ability (not a card or a copy of one). */
  abilityToken?: boolean;
  /** Server `destroy_on_zone_change`: a token the server destroys when it leaves the stack. */
  destroyOnZoneChange?: boolean;
  /** Server `ability_source_id`: card id of the source permanent (undefined when gone or unknown). */
  abilitySourceId?: number;
}

export interface BattlefieldCardViewModel extends PlayerCardViewModel {
  ownerPlayerId?: number;
  slot: BattlefieldSlot;
  subSlot: number;
  tapped: boolean;
  faceDown?: boolean;
  pt?: string;
  /** Damage marked on the creature (AttrDamage); undefined when none. */
  damage?: number;
  doesntUntap?: boolean;
  phasedOut?: boolean;
  color?: string;
  /** Server `token_script`: which token a script made (never set face down or by an older server). */
  tokenScript?: string;
  /** Server `types`: the type line of a script-made token, e.g. "Creature Plant Defender". */
  types?: string;
  attachTargetPlayerId?: number;
  attachTargetCardId?: number;
  counters?: readonly { id: number; value: number; counterType?: string }[];
  /** Server `eot_buffs`: until-end-of-turn buffs such as "+2/+2, Trample"; undefined when none. */
  eotBuffs?: string;
  /** The server's mana summary of the permanent; absent in manual games and for cards without mana abilities. */
  serverMana?: ServerInfo_CardMana;
  /** Server `granted_keywords`: keywords the server grants the permanent, never its
   *  printed ones; undefined when none. */
  grantedKeywords?: readonly string[];
  /** Server `goaded_by`: names of the players goading the permanent (#4306); undefined when none. */
  goadedBy?: readonly string[];
  /** Server `must_attack`: the permanent must attack if able; undefined otherwise. */
  mustAttack?: boolean;
  /** Server `copy_of`: the card this permanent is a copy of; undefined when it is not a copy. */
  copyOf?: string;
  /** Server `chosen`: the type and/or colour chosen for this permanent by a
   *  ChooseType/ChooseColor effect, e.g. "Elf, Red"; undefined when none. */
  chosen?: string;
  /** Server `summoning_sick` without `has_haste`: cannot attack or tap for a cost yet; undefined otherwise. */
  summoningSick?: boolean;
  /** Server `suspected`: a suspected permanent (menace, can't block); undefined otherwise. */
  suspected?: boolean;
  /** Server `exerted`: it does not untap during its controller's next untap step; undefined otherwise. */
  exerted?: boolean;
  /** Server `prepared`: a permanent with the prepared designation (its prepare spell may be cast); undefined otherwise. */
  prepared?: boolean;
  /** Server `unlocked_doors`: the names of a Room permanent's unlocked doors (its halves); undefined when none. */
  unlockedDoors?: readonly string[];
  /** FREEFORM: server free position in thousandths of the battlefield's free area; undefined when none. */
  freeX?: number;
  freeY?: number;
}

export type ManaSymbol = 'W' | 'U' | 'B' | 'R' | 'G' | 'C' | 'O';

export type HandPlacement = 'tray' | 'inline' | 'hidden';

export interface PlayerSeatViewModel {
  playerId: number;
  hydrated: boolean;
  isLocal: boolean;
  mirrored: boolean;
  handPlacement: HandPlacement;
  isActive: boolean;
  activePhase?: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  flipHandCardBacks: boolean;
  drawSeq: number;
  lastDrawCount: number;
  revealTargets: readonly { playerId: number; name: string }[];
  commanderRules?: boolean;
  monarch?: boolean;
  initiative?: boolean;
  citysBlessing?: boolean;
  dungeonsCompletedCount?: number;
  completedDungeons?: readonly string[];
  /** Present on the local seat when the most recent server-resolved spell can be undone. */
  undoResolve?: { cardName: string };
}

export interface VisibleZoneViewModel {
  cards: readonly PlayerCardViewModel[];
  cardCount: number | undefined;
}

export type HandZoneViewModel = VisibleZoneViewModel;

export interface HiddenZoneViewModel {
  cardCount: number | undefined;
  revealedCards: readonly PlayerCardViewModel[];
}

export interface LibraryZoneViewModel extends HiddenZoneViewModel {
  topCard: { name: string; scryfallId: string } | null;
  alwaysRevealTopCard: boolean;
  alwaysLookAtTopCard: boolean;
}

export interface BattlefieldViewModel {
  cards: readonly BattlefieldCardViewModel[];
}

export type CommanderCounterKind = 'poison' | 'tax' | 'damage';

export interface CommanderCounterViewModel {
  id: number;
  kind: CommanderCounterKind;
  name: string;
  /** Card name (for tax) or commander/owner label (for damage); omitted for poison. */
  target?: string;
  count: number;
}

export interface PlayerNamedCounterViewModel {
  id: number;
  name: string;
  count: number;
}

export interface PlayerCounterViewModel {
  life: { id: number; value: number } | undefined;
  mana: Partial<Record<ManaSymbol, { id: number; count: number }>> | undefined;
  commander?: readonly CommanderCounterViewModel[];
  /** Every other named counter the server sends (energy, experience, ticket, rad, ...), sorted by name. */
  named?: readonly PlayerNamedCounterViewModel[];
}

export interface PlayerBoardPermissions {
  isOwner: boolean;
  canAct: boolean;
}

export interface SeatDeckCard {
  name: string;
  scryfallId: string;
  sideboard: boolean;
  commander: boolean;
}

export interface CustomZoneViewModel {
  name: string;
  type: number;
  withCoords: boolean;
  cardCount: number;
  cards: readonly PlayerCardViewModel[];
}

export interface OpponentBoardCardRef {
  id?: string;
  name: string;
  ownerPlayerId?: number;
  activeFace?: string;
  annotation?: string;
  faceDown?: boolean;
}

export interface PlayerBoardModel {
  seat: PlayerSeatViewModel;
  deck: readonly SeatDeckCard[];
  zones: {
    hand: HandZoneViewModel;
    library: LibraryZoneViewModel;
    graveyard: VisibleZoneViewModel;
    exile: VisibleZoneViewModel;
    stack: VisibleZoneViewModel;
    battlefield: BattlefieldViewModel;
    sideboard: HiddenZoneViewModel;
    customZones?: readonly CustomZoneViewModel[];
  };
  counters: PlayerCounterViewModel;
  permissions: PlayerBoardPermissions;
  /** Non-local players' battlefield cards, used by dynamic land indicators
   *  (Exotic Orchard, Urborg, Yavimaya, Blood Moon, Harbinger of the Seas). */
  opponentBattlefieldCards?: readonly OpponentBoardCardRef[];
}

export type RevealRecipient = number | 'all';

export type SeatMoveCard = number | {
  id: number;
  faceDown?: true;
  /** Face the card is cast or played as (Command_MoveCard active_face); omitted for the front face. */
  activeFace?: string;
  pt?: string;
  tapped?: true;
};

export interface SeatMoveDestination {
  zone: ZoneNameValue | (string & {});
  index?: number | 'end';
  row?: number;
  reversed?: boolean;
  shuffleMoved?: boolean;
  /** The card is put there, not cast: no payment is asked for. */
  notCast?: boolean;
  /** What the move means to the server. Unset: a card put onto the stack is cast, any other move is a plain one. */
  intent?: Command_MoveCard_Intent;
}

export type RevealSelection = 'zone' | 'random' | { top: number } | { cardIds: readonly number[] };

export interface PlayerZoneCommands {
  move(params: MoveCardParams): void;
  moveCards(from: string, cards: readonly SeatMoveCard[], to: SeatMoveDestination): void;
  draw(count: number): void;
  undoDraw(): void;
  mulligan(handSize: number): void;
  shuffleLibrary(range?: { start: number; end: number }): void;
  reveal(zone: string, to: RevealRecipient, cards?: RevealSelection): void;
  lendLibrary(to: number): void;
  setAlwaysRevealTopCard(value: boolean): void;
  setAlwaysLookAtTopCard(value: boolean): void;
  /** Dump this player's full library privately so automated search/cascade pickers can read `zones.library.revealedCards`. */
  dumpLibrary?: (opts?: { numberCards?: number; isReversed?: boolean }) => void;
  /** Clear the private library dump after a search/cascade finishes. */
  clearLibraryDump?: () => void;
}

export interface CardCloneSource {
  name: string;
  providerId: string;
  color: string;
  pt: string;
  annotation: string;
  y: number;
  /** A copy of a face-down permanent is a nameless face-down 2/2 (CR 707.2, 708.2): name and providerId stay empty. */
  faceDown?: boolean;
  /** The server's script for a token: it then makes that very token. */
  tokenScript?: string;
}

export interface CreateTokenRequest {
  name: string;
  color: string;
  pt: string;
  types?: string;
  /** The server's token script id (Response_CardSupport.tokens); the server uses its own data for a known one. */
  tokenScript?: string;
  annotation: string;
  destroyOnZoneChange: boolean;
  faceDown: boolean;
  providerId?: string;
  zone?: ZoneNameValue;
  targetZone?: ZoneNameValue;
  targetCardId?: number;
  targetMode?: 'transform_into' | 'attach_to';
}

export interface PlayerCardCommands {
  setTapped(cardIds: readonly number[], tapped: boolean): void;
  untapAll(): void;
  flip(cardId: number, faceDown: boolean, options?: { payCost?: boolean; pt?: string }): void;
  peek?: (cardIds: readonly number[]) => void;
  setDoesntUntap(cardId: number, doesntUntap: boolean): void;
  setPhasedOut(cardId: number, phasedOut: boolean): void;
  setAnnotation(cardId: number, annotation: string): void;
  setPT(items: readonly { cardId: number; pt: string }[]): void;
  /** Sets marked damage (0 clears) on own battlefield cards. */
  setDamage(items: readonly { cardId: number; damage: number }[]): void;
  clone(source: CardCloneSource): void;
  /** Asks the server to resolve a stack card (games with automated card effects). */
  resolve(cardId: number): void;
  /** Asks the server to undo the most recent resolved spell (automated card effects). */
  undoResolve(): void;
  createToken(request: CreateTokenRequest): Promise<void>;
}

export interface PlayerCounterCommands {
  increment(counterId: number, delta: number): void;
  set(counterId: number, value: number): void;
  setCardCounters(entries: readonly { cardId: number; counterId: number; value: number }[]): void;
  flipCoin(): void;
}

export type ArrowTarget =
  | {
    kind: 'card';
    playerId: number;
    zone: ZoneNameValue;
    cardId: number;
    attached?: boolean;
  }
  | { kind: 'player'; playerId: number };

export interface PlayerTargetCommands {
  attach(sourceCardId: number, target: { playerId: number; cardId: number }): void;
  unattach(sourceCardId: number): void;
  createArrow(sourceCardId: number, sourceZone: string, target: ArrowTarget, color?: ColorRGBA): void;
  deleteArrow(arrowId: number): void;
  playAndCreateArrow(handCardId: number, target: ArrowTarget, color?: ColorRGBA): void;
  clearOwnArrows(): void;
}

export interface PlayerBoardCommands {
  zone: PlayerZoneCommands;
  card: PlayerCardCommands;
  counter: PlayerCounterCommands;
  target: PlayerTargetCommands;
}
