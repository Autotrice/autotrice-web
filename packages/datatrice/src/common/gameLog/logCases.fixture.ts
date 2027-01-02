/** Every game log kind and rendering branch, pinned by `logCases.snapshot.json`. */
import { ZoneName } from '@autotrice/sockatrice';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import type { LogDescriptor, LogKind, LogParamsByKind, LogPlayer } from '../../types/gameLog';

const actor: LogPlayer = { id: 1, name: 'Alice' };
const other: LogPlayer = { id: 2, name: 'Bob' };
const third: LogPlayer = { id: 3, name: 'Carol' };
const numbered: LogPlayer = { id: 7 };
const server: LogPlayer = { id: -1 };
const unknown: LogPlayer = {};
const tester: LogPlayer = { id: 4, name: 'Tess', testPlayer: true };
const a = { actor };
const card = { actor, cardName: 'Bolt' };
const hidden = { actor, cardName: '' };
const cost = 'Sac<1/CARDNAME> 2 G T';
const paidCost = 'Discard<2/Card> PayLife<3> SubCounter<1/LOYALTY> Exile<1/Creature.Other/another creature>';

const moved: LogParamsByKind['cardMoved'] = {
  actor, sourceOwner: actor, targetOwner: actor, cardName: 'Bolt', startZone: ZoneName.HAND, targetZone: ZoneName.TABLE,
  position: 0, targetPosition: 0, sourceCount: 5, targetCount: 5, faceDown: false,
};
const zoneNames = [
  ZoneName.TABLE, ZoneName.HAND, ZoneName.GRAVE, ZoneName.EXILE, ZoneName.DECK, ZoneName.SIDEBOARD, ZoneName.STACK,
  'command', 'sideboard', 'attic',
];
const fromLibrary = [0, 5, 2].flatMap((position) => [actor, other].flatMap((sourceOwner) => ['Bolt', ''].map(
  (cardName) => ({ ...moved, startZone: ZoneName.DECK, position, sourceOwner, targetOwner: sourceOwner, cardName }),
)));
const attr = (attribute: CardAttribute, value: string, previousPT = '') => ({ ...card, attribute, value, previousPT });
const sba = [
  { ...card, count: 2, reason: 'Keep one and move the rest.' },
  { ...hidden, count: 3, reason: '' },
];
const named = (reason: string) => [{ ...card, reason }, { ...hidden, reason }];
const counted = [{ ...card, count: 0 }, { ...card, count: 1 }, { ...card, count: 2 }];
const revealed = { actor, zoneName: ZoneName.HAND, target: null, mode: 'zone' as const, count: 1, lend: false };
const arrow = (sourceOwner: LogPlayer, targetOwner: LogPlayer, playerTarget: boolean) => ({
  actor, sourceOwner, targetOwner, sourceCardName: 'Bolt', targetCardName: playerTarget ? '' : 'Bear', playerTarget,
});

export const LOG_CASES: { [K in LogKind]: LogParamsByKind[K][] } = {
  cardMoved: [
    ...zoneNames.map((targetZone) => ({ ...moved, targetZone })),
    ...zoneNames.map((startZone) => ({ ...moved, startZone, targetZone: ZoneName.GRAVE })),
    ...fromLibrary,
    { ...moved, targetZone: 'attic', faceDown: true },
    { ...moved, faceDown: true },
    { ...moved, cardName: '' },
    { ...moved, targetOwner: other },
    ...[-1, 0, 2, 4].map((targetPosition) => ({ ...moved, targetZone: ZoneName.DECK, targetPosition })),
  ],
  cardFlipped: [{ ...card, faceDown: true }, { ...card, faceDown: false }, { ...hidden, faceDown: false }],
  cardDestroyed: [card, hidden, { actor: tester, cardName: 'Bolt' }, { actor: numbered, cardName: 'Bolt' },
    { actor: server, cardName: 'Bolt' }, { actor: unknown, cardName: 'Bolt' },
    { actor: { id: 9, testPlayer: true }, cardName: 'Bolt' }],
  cardAttached: [
    { ...card, targetOwner: other, targetCardName: 'Bear', detached: false },
    { ...card, targetOwner: other, targetCardName: '', detached: false },
    { ...card, targetOwner: actor, targetCardName: '', detached: true },
  ],
  tokenCreated: [
    { ...card, faceDown: true, pt: '' }, { ...card, faceDown: false, pt: '2/2' }, { ...card, faceDown: false, pt: '' },
  ],
  cardAttrChanged: [
    attr(CardAttribute.AttrTapped, '1'), attr(CardAttribute.AttrTapped, '0'), attr(CardAttribute.AttrAttacking, '1'),
    attr(CardAttribute.AttrAttacking, '0'), attr(CardAttribute.AttrFaceDown, '1'), attr(CardAttribute.AttrColor, 'r'),
    attr(CardAttribute.AttrPT, ''), attr(CardAttribute.AttrPT, '3/3'), attr(CardAttribute.AttrPT, '3/3', '2/2'),
    attr(CardAttribute.AttrAnnotation, 'note <b>'), attr(CardAttribute.AttrAnnotation, ''),
    attr(CardAttribute.AttrDoesntUntap, '1'), attr(CardAttribute.AttrDoesntUntap, '0'),
    attr(CardAttribute.AttrDamage, '3'), attr(CardAttribute.AttrDamage, '0'), attr(99 as CardAttribute, '1'),
  ],
  cardAttrChangedBulk: [{ ...a, tapped: true }, { ...a, tapped: false }],
  cardCounterChanged: [3, -1, 0].map((delta) => ({ ...card, counterId: 0, value: 2 + delta, previousValue: 2 })),
  counterSet: ['life', 'w', 'U', 'b', 'r', 'g', 'x', 'storm', 'Poison', ''].map((counterName) => ({
    ...a, counterId: 0, counterName, value: 17, previousValue: 20,
  })).concat({ ...a, counterId: 0, counterName: 'life', value: 21, previousValue: 20 }),
  cardsDrawn: [{ ...a, count: 1 }, { ...a, count: 3 }],
  mulligan: [0, 1, 6].map((number) => ({ ...a, number })),
  cardUndoneDraw: [card, hidden],
  undoDrawFailed: [a],
  commanderDamageLethal: [a],
  lifeLethal: [a],
  poisonLethal: [a],
  handSizeExceeded: [{ ...a, count: 9 }, { ...a, count: 9, limit: 7 }],
  handSizeKept: [{ ...a, count: 9 }, { ...a, count: 9, limit: 7 }],
  gameEndEffect: [{ ...card, outcome: 'wins' }, { ...card, outcome: 'loses' }],
  commanderZoneChange: zoneNames.map((zoneName) => ({ ...card, zoneName })),
  commanderPairing: [{ ...card, paired: true, reason: 'Partner.' }, { ...card, paired: false, reason: 'No partner.' }],
  monarchDraw: [a],
  emptyLibraryDraw: [a],
  cardResolved: [card, hidden],
  cardPartiallyResolved: [{ ...card, reason: 'no target' }, { ...card, reason: cost }],
  resolveRefused: [...named('not a legal target'), ...named(cost), ...named('spell exiled'),
    ...named('permanent entered the battlefield'), ...named('left the stack')],
  triggerOffered: [card],
  abilityActivated: [
    { ...card, reason: '' }, { ...card, reason: 'sorcery speed: normally only in your main phase with an empty stack' },
    { ...card, reason: 'cost not paid; pay it by hand or with Command_PayCost; the pool is 2 mana short' },
    { ...card, reason: 'unearth; cost not checked or paid; pay it by hand or send pay_cost' },
    { ...card, reason: 'choose what pays the cost' },
  ],
  resolveUndone: [card],
  lethalDamage: [card],
  loyaltyZero: [card],
  sagaSacrifice: [{ ...card, chapters: 3 }],
  sbaLegendRule: sba,
  sbaZeroToughness: sba,
  sbaUnattachedAura: sba,
  zoneAllCapped: [{ ...card, count: 12 }],
  graveyardCardMoved: [
    { ...card, zoneName: ZoneName.HAND, reason: '' }, { ...card, zoneName: ZoneName.EXILE, reason: 'Bob' },
  ],
  graveyardRedirected: [
    { ...card, zoneName: ZoneName.EXILE, count: 1, reason: 'Bear' },
    { ...card, zoneName: 'attic', count: 2, reason: 'Bear, Elf' },
  ],
  regenerated: [{ ...card, count: 2 }],
  damagePrevented: [{ ...card, count: 2, reason: 'Fog' }, { ...hidden, count: 2, reason: 'Fog' }],
  altCastExiled: ['flashback', 'unearth', 'escape', ''].map((reason) => ({ ...card, reason })),
  spellLeftStack: [{ ...card, zoneName: ZoneName.HAND }, { ...card, zoneName: '' }],
  castRestricted: [{ ...card, reason: 'Only sorcery speed.', cardId: 5 }],
  libraryLooked: [
    { ...card, count: 2, reason: 'Scry: one on top' }, { ...card, count: 2, reason: '' },
    { ...hidden, count: 3, reason: 'Surveil' }, { ...hidden, count: 3, reason: '' },
  ],
  auraAttached: [{ ...card, targetCardName: 'Bear', targetCardId: 2 }, { ...card, targetCardName: '', targetCardId: 2 }],
  phaseStop: Array.from({ length: 12 }, (_, phase) => ({ ...a, phase })),
  offerGroupStopped: [
    { ...card, count: 2, remaining: 1, reason: 'refused' }, { ...card, count: 2, remaining: 1, reason: '' },
  ],
  offersMerged: [{ ...card, merged: 1, remaining: 3 }, { ...card, merged: 2, remaining: 5 }],
  shortcutDone: [1, 3].flatMap((count) => [{ ...card, count, reason: 'life 3 to 0' }, { ...card, count, reason: '' }]),
  shortcutRefused: [{ ...a, reason: 'nothing to repeat' }, { ...a, reason: cost }, { ...a, reason: '' }],
  undoResolveFailed: named('too late'),
  triggerFloodCapped: [{ ...a, count: 20 }],
  eotBuffsCleared: [{ ...a, count: 2 }],
  effectStaticsEnded: [{ ...a, count: 1 }, { ...a, count: 2 }],
  landPlayLimit: [{ ...card, count: 2 }],
  controlChanged: ['returned', 'undone', 'stolen'].map((reason) => ({ ...card, controller: other, reason })),
  spellCountered: [{ ...card, zoneName: 'grave' }, { ...card, zoneName: '' }],
  enteredTapped: [card],
  phasedOut: counted,
  phasedIn: counted,
  enteredAttacking: [{ ...card, defender: 'Bob' }],
  manaAdded: [{ ...card, count: 2, reason: '{G}{G}' }, { ...card, count: 1, reason: 'T' }],
  cycled: counted,
  altCostPaid: [
    { ...card, cost: '' }, { ...card, cost }, { ...card, cost: paidCost },
    { ...card, cost: 'Sac<2/Goblin;Elf> tapXType<3/Creature.White> Reveal<1/Card.Blue+Legendary>' },
    { ...card, cost: 'Return<1/Land.tapped/a tapped land> Mill<2> DamageYou<1> AddCounter<2/P1P1> Q X U/P 2/W' },
  ],
  costPaid: [
    { ...card, count: 3, reason: '' }, { ...card, count: 3, reason: '{2}{G}' },
    { ...card, count: 3, reason: ' {G} ; sorcery speed only ' }, { ...card, count: 0, reason: cost },
    { ...card, count: 0, reason: '; advisory only' },
  ],
  manaRefused: [{ ...card, reason: 'already tapped' }],
  manaUndone: [card],
  undoManaFailed: named('mana already spent'),
  combatRefused: named('cannot attack'),
  librarySearched: [
    { ...card, found: true, reason: 'Alice cannot search.' }, { ...card, found: true, reason: '' },
    { ...card, found: false, reason: '' },
  ],
  combatDamageDealt: [{ ...a, step: 1, reason: 'Bear deals 2 to Bob.' }, { ...a, step: 2, reason: cost }],
  combatDamageUndone: [a],
  becameMonarch: [a],
  tookInitiative: [a],
  gainedCitysBlessing: [a],
  zoneShuffled: [a, { actor: tester }],
  cardPeeked: [{ ...card, cardId: 3 }, { ...hidden, cardId: 3 }],
  cardsRevealed: [
    revealed, { ...revealed, target: other }, { ...revealed, lend: true }, { ...revealed, lend: true, target: other },
    ...[0, 1, 3].flatMap((count) => [
      { ...revealed, mode: 'top' as const, count, zoneName: ZoneName.DECK },
      { ...revealed, mode: 'top' as const, count, zoneName: ZoneName.DECK, target: other },
    ]),
    ...[ZoneName.TABLE, ZoneName.HAND, 'attic'].flatMap((zoneName) => [
      { ...revealed, mode: 'cards' as const, count: 2, zoneName },
      { ...revealed, mode: 'cards' as const, count: 2, zoneName, target: other },
    ]),
  ],
  zoneDumped: [-1, 1, 3].flatMap((count) => [actor, other].map((owner) => ({ ...a, owner, zoneName: ZoneName.DECK, count }))),
  zonePropertiesChanged: [
    { ...a, zoneName: ZoneName.DECK, reveal: true, look: false },
    { ...a, zoneName: ZoneName.DECK, reveal: false, look: true },
    { ...a, zoneName: ZoneName.DECK, reveal: false, look: false },
  ],
  activePhaseSet: Array.from({ length: 12 }, (_, phase) => ({ phase })),
  activePlayerSet: [a],
  turnReversed: [{ ...a, reversed: true }, { ...a, reversed: false }],
  dieRolled: [
    { ...a, sides: 6, rolls: [] }, { ...a, sides: 2, rolls: [1] }, { ...a, sides: 2, rolls: [2] },
    { ...a, sides: 6, rolls: [4] }, { ...a, sides: 2, rolls: [1, 2, 1] }, { ...a, sides: 6, rolls: [4, 1] },
  ],
  playerJoined: [a],
  playerLeft: [0, 1, 2, 3, 4, 5].map((reason) => ({ ...a, reason })),
  gameStarted: [{}],
  gameClosed: [{}],
  replayStarted: [{ gameId: 77 }],
  arrowCreated: [true, false].flatMap((playerTarget) => [
    arrow(actor, actor, playerTarget), arrow(actor, other, playerTarget),
    arrow(other, actor, playerTarget), arrow(other, third, playerTarget),
  ]),
  playerConceded: [a],
  playerUnconceded: [a],
  playerReady: [a],
  playerUnready: [a],
  sideboardLocked: [a],
  sideboardUnlocked: [a],
  deckLoaded: [{ ...a, hash: 'abc123' }],
};

export const logCaseDescriptors = (): LogDescriptor[] => Object.entries(LOG_CASES)
  .flatMap(([kind, cases]) => cases.map((params) => ({ kind, params }) as LogDescriptor));
