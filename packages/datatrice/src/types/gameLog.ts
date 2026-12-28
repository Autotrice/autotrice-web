export interface LogPlayer {
  id?: number;
  name?: string;
  /** An admin's test player (Autotrice/autotrice#2325); the log marks it. */
  testPlayer?: true;
}

export type LogTone = 'phase' | 'turn' | 'system' | 'action' | 'warning' | 'danger';
export type LogSegmentKind = 'plain' | 'player' | 'card' | 'number';
export interface LogSegment {
  text: string;
  kind: LogSegmentKind;
}

export interface LegacyLogText {
  text: string;
  segments: LogSegment[];
}

interface ActorParams { actor: LogPlayer }
interface CardParams extends ActorParams { cardName: string }
interface SbaParams extends CardParams { count: number; reason: string }

export interface LogParamsByKind {
  cardMoved: ActorParams & {
    sourceOwner: LogPlayer;
    targetOwner: LogPlayer;
    cardName: string;
    startZone: string;
    targetZone: string;
    position: number;
    targetPosition: number;
    sourceCount: number;
    targetCount: number;
    faceDown: boolean;
  };
  cardFlipped: CardParams & { faceDown: boolean };
  cardDestroyed: CardParams;
  cardAttached: CardParams & { targetOwner: LogPlayer; targetCardName: string; detached: boolean };
  tokenCreated: CardParams & { faceDown: boolean; pt: string };
  cardAttrChanged: CardParams & { attribute: number; value: string; previousPT: string };
  cardAttrChangedBulk: ActorParams & { tapped: boolean };
  cardCounterChanged: CardParams & { counterId: number; value: number; previousValue: number };
  counterSet: ActorParams & { counterId: number; counterName: string; value: number; previousValue: number };
  cardsDrawn: ActorParams & { count: number };
  /** A mulligan: the player shuffled and drew a new hand of `number` cards (0 when the count is unknown). */
  mulligan: ActorParams & { number: number };
  cardUndoneDraw: CardParams;
  undoDrawFailed: ActorParams;
  commanderDamageLethal: ActorParams;
  lifeLethal: ActorParams;
  poisonLethal: ActorParams;
  /** `limit` is absent when the server did not send it (older servers and replays). */
  handSizeExceeded: ActorParams & { count: number; limit?: number };
  /** The held player overrode the cleanup hand-size hold and keeps `count` cards (over `limit`). */
  handSizeKept: ActorParams & { count: number; limit?: number };
  /** A LosesGame/WinsGame effect named the player; `cardName` is its source. Nothing ends: a concede is offered. */
  gameEndEffect: CardParams & { outcome: 'loses' | 'wins' };
  commanderZoneChange: CardParams & { zoneName: string };
  /** A second commander was designated: `paired` says whether the two may be a pair, `reason` the rule or why not.
   *  Advisory only: the designation always stands. */
  commanderPairing: CardParams & { paired: boolean; reason: string };
  monarchDraw: ActorParams;
  emptyLibraryDraw: ActorParams;
  cardResolved: CardParams;
  cardPartiallyResolved: CardParams & { reason: string };
  resolveRefused: CardParams & { reason: string };
  triggerOffered: CardParams;
  /** `cardName` is the source permanent's name; the ability itself sits on the stack as an ability token. */
  abilityActivated: CardParams;
  resolveUndone: CardParams;
  lethalDamage: CardParams;
  loyaltyZero: CardParams;
  sagaSacrifice: CardParams & { chapters: number };
  /** State-based-action advisory. `count` is the number of cards involved (legend rule), the toughness
   *  (zero toughness) or 0 (unattached aura); `reason` says what to do. On the overflow notice `cardName`
   *  is empty and `count` is how many notices were left out. */
  sbaLegendRule: SbaParams;
  sbaZeroToughness: SbaParams;
  sbaUnattachedAura: SbaParams;
  /** A ChangeZoneAll/SacrificeAll moved only the first 100 cards: `count` more matched and were left in place. */
  zoneAllCapped: CardParams & { count: number };
  /** An effect moved `cardName` out of `reason`'s graveyard to `zoneName` (a ZoneNames value). */
  graveyardCardMoved: CardParams & { zoneName: string; reason: string };
  /** Graveyard moves were replaced into `zoneName`: `cardName` is the permanent whose replacement did it,
   *  `count` how many cards, `reason` their names. */
  graveyardRedirected: CardParams & { zoneName: string; count: number; reason: string };
  /** A regeneration shield was used: `count` is the damage removed. */
  regenerated: CardParams & { count: number };
  /** A prevention shield on `cardName` stopped `count` damage; `reason` names the shield's source. */
  damagePrevented: CardParams & { count: number; reason: string };
  /** `cardName` was exiled by its own alternative cast; `reason` is "flashback" or "unearth". */
  altCastExiled: CardParams & { reason: string };
  /** `cardName` left the stack without resolving or being countered, for `zoneName`. */
  spellLeftStack: CardParams & { zoneName: string };
  /** `cardName` was cast despite a CantBeCast static; `reason` says which static and why. The client offers to send
   *  the spell back. `cardId` is the spell the notice is about (absent in older logs). */
  castRestricted: CardParams & { reason: string; cardId?: number };
  /** `cardName` is the source, `count` how many cards were looked at and `reason` the kind (Scry/Surveil/Dig) and
   *  where they went. Never names a card that stayed hidden. */
  libraryLooked: CardParams & { count: number; reason: string };
  /** `cardName` is the Aura, `targetCardName` the permanent it attached to and `targetCardId` that permanent's id. */
  auraAttached: CardParams & { targetCardName: string; targetCardId: number };
  /** The phase that began; the actor is the player who set the stop. Sent to the stopper and the active player. */
  phaseStop: ActorParams & { phase: number };
  /** `cardName` is the grouped offer: `count` members resolved, `remaining` are still grouped on the token and
   *  `reason` why the loop stopped (a refusal, a prompt, a new offer, the token left). */
  offerGroupStopped: CardParams & { count: number; remaining: number; reason: string };
  /** `cardName` is the surviving offer: `merged` offers were taken into its group, which now holds `remaining`
   *  members. */
  offersMerged: CardParams & { merged: number; remaining: number };
  /** `cardName` is the repeated command's card, `count` the iterations that ran and `reason` the stop cause with a
   *  before/after summary. One undo takes the whole run back. */
  shortcutDone: CardParams & { count: number; reason: string };
  /** `reason` why the shortcut was refused before it ran; nothing changed. */
  shortcutRefused: ActorParams & { reason: string };
  undoResolveFailed: CardParams & { reason: string };
  triggerFloodCapped: ActorParams & { count: number };
  eotBuffsCleared: ActorParams & { count: number };
  /** Until-end-of-turn static abilities ended with the turn: `count` Effect resolves. Sent only when something ended. */
  effectStaticsEnded: ActorParams & { count: number };
  /** More lands were played this turn than allowed: `count` played, `cardName` the land. Advisory only: the land
   *  stays where the player put it. */
  landPlayLimit: CardParams & { count: number };
  controlChanged: CardParams & { controller: LogPlayer; reason: string };
  spellCountered: CardParams & { zoneName: string };
  enteredTapped: CardParams;
  /** `count` is how many more permanents phased with `cardName` (attached cards); 0 for one. */
  phasedOut: CardParams & { count: number };
  phasedIn: CardParams & { count: number };
  enteredAttacking: CardParams & { defender: string };
  manaAdded: CardParams & { count: number; reason: string };
  cycled: CardParams & { count: number };
  altCostPaid: CardParams & { cost: string };
  /** `cardName`'s cost was paid: `count` is the mana spent and `reason` lists it (with any life) and advisory
   *  issues after a ';'. Undone by `manaUndone`. */
  costPaid: CardParams & { count: number; reason: string };
  manaRefused: CardParams & { reason: string };
  manaUndone: CardParams;
  undoManaFailed: CardParams & { reason: string };
  combatRefused: CardParams & { reason: string };
  librarySearched: CardParams & { found: boolean; reason: string };
  combatDamageDealt: ActorParams & { step: number; reason: string };
  combatDamageUndone: ActorParams;
  becameMonarch: ActorParams;
  tookInitiative: ActorParams;
  gainedCitysBlessing: ActorParams;
  zoneShuffled: ActorParams;
  cardPeeked: CardParams & { cardId: number };
  cardsRevealed: ActorParams & {
    zoneName: string;
    target: LogPlayer | null;
    mode: 'zone' | 'top' | 'cards';
    count: number;
    lend: boolean;
  };
  zoneDumped: ActorParams & { owner: LogPlayer; zoneName: string; count: number };
  zonePropertiesChanged: ActorParams & { zoneName: string; reveal: boolean; look: boolean };
  activePhaseSet: { phase: number };
  activePlayerSet: ActorParams;
  turnReversed: ActorParams & { reversed: boolean };
  dieRolled: ActorParams & { sides: number; rolls: number[] };
  playerJoined: ActorParams;
  playerLeft: ActorParams & { reason: number };
  gameStarted: Record<string, never>;
  gameClosed: Record<string, never>;
  replayStarted: { gameId: number };
  arrowCreated: ActorParams & {
    sourceOwner: LogPlayer;
    targetOwner: LogPlayer;
    sourceCardName: string;
    targetCardName: string;
    playerTarget: boolean;
  };
  playerConceded: ActorParams;
  playerUnconceded: ActorParams;
  playerReady: ActorParams;
  playerUnready: ActorParams;
  sideboardLocked: ActorParams;
  sideboardUnlocked: ActorParams;
  deckLoaded: ActorParams & { hash: string };
}

export type LogKind = keyof LogParamsByKind;
export type LogDescriptor = {
  [K in LogKind]: { kind: K; params: LogParamsByKind[K] }
}[LogKind];

export interface LogEntry extends LegacyLogText {
  kind?: LogKind;
  params?: LogDescriptor['params'];
}
