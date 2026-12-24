/* eslint-disable max-len -- preview avatars are inline base64 and scenario tables */
import { create } from '@bufbuild/protobuf';
import {
  ServerInfo_CardCounterSchema, ServerInfo_CombatSchema, ServerInfo_PromptSchema, colorSchema,
} from '@autotrice/sockatrice/generated';
import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';
import { ZoneName } from '@autotrice/sockatrice';
import type { GameEntry, PlayerEntry } from '@autotrice/data';
import {
  makeCard,
  makeCounter,
  makeGameEntry,
  makeGameInfo,
  makePlayerEntry,
  makePlayerProperties,
  makeUser,
  makeZoneEntry,
} from '@autotrice/data/testing';
import { CARD_SUPPORT_QUERY_BIT } from '../../src/features/game/components/CardPreviewPane/CardSupportBadge';

type Row = 0 | 1 | 2;
interface Perm { name: string; row: Row; tapped?: boolean; pt?: string; counters?: number; copies?: number }
interface Attachment { name: string; to: string }
interface SeatSpec {
  id: number;
  user: string;
  commander: string;
  life: number;
  perms: Perm[];
  attachments?: Attachment[];
  hand?: string[];
  handCount: number;
  deck: number;
  grave: string[];
  exile: string[];
}

const creature = (name: string, pt: string, o: Partial<Perm> = {}): Perm => ({ name, row: 0, pt, ...o });
const other = (name: string, o: Partial<Perm> = {}): Perm => ({ name, row: 1, ...o });
const land = (name: string, copies: number, tapped = 0): Perm[] =>
  Array.from({ length: copies }, (_, i) => ({ name, row: 2 as Row, tapped: i < tapped }));

const SEATS: SeatSpec[] = [
  {
    id: 1, user: 'Alex', commander: 'Kenrith, the Returned King', life: 38, handCount: 7, deck: 66,
    perms: [
      ...land('Forest', 4, 2), ...land('Mountain', 3, 1), ...land('Ancient Tomb', 1), ...land('Command Tower', 1, 1),
      ...land('Stomping Ground', 1), ...land('Exotic Orchard', 1),
      other('Sol Ring', { tapped: true }), other('Arcane Signet'), other('Lotus Petal'), other('Lion\'s Eye Diamond'),
      creature('Llanowar Elves', '1/1', { tapped: true }), creature('Birds of Paradise', '0/1'),
      creature('Eternal Witness', '2/1'), creature('Soldier Token', '1/1', { copies: 3 }),
      creature('Treasure Token', '', { copies: 2 }),
    ],
    attachments: [{ name: 'Lightning Greaves', to: 'Eternal Witness' }, { name: 'Rancor', to: 'Birds of Paradise' }],
    hand: ['Cultivate', 'Swords to Plowshares', 'Beast Within', 'Craterhoof Behemoth', 'Heroic Intervention',
      'Teferi\'s Protection', 'Farseek'],
    grave: ['Ponder', 'Brainstorm', 'Rampant Growth', 'Nature\'s Lore', 'Counterspell'],
    exile: ['Snapcaster Mage', 'Mana Drain'],
  },
  {
    id: 2, user: 'Kess', commander: 'Kess, Dissident Mage', life: 40, handCount: 5, deck: 58,
    perms: [
      ...land('Island', 5, 2), ...land('Swamp', 3, 1), ...land('Mountain', 2), ...land('Command Tower', 1),
      ...land('Steam Vents', 1, 1), ...land('Gemstone Caverns', 1),
      other('Mystic Remora', { counters: 2 }), other('Talisman of Dominance', { tapped: true }), other('Underworld Breach'),
      other('Chrome Mox'), other('Fellwar Stone'),
      creature('Snapcaster Mage', '2/1'), creature('Baral, Chief of Compliance', '1/3'),
      creature('Dark Confidant', '2/1', { tapped: true }), creature('Human Soldier Token', '1/1', { copies: 2 }),
    ],
    attachments: [{ name: 'Swiftfoot Boots', to: 'Baral, Chief of Compliance' }],
    grave: ['Lightning Bolt', 'Ponder', 'Preordain', 'Dark Ritual', 'Fact or Fiction', 'Counterspell'],
    exile: ['Force of Will', 'Misdirection', 'Daze'],
  },
  {
    id: 3, user: 'Tomo', commander: 'The Ur-Dragon', life: 12, handCount: 2, deck: 61,
    perms: [
      ...land('Forest', 5, 5), ...land('Mountain', 2, 2), ...land('Cavern of Souls', 1, 1),
      ...land('Haven of the Spirit Dragon', 1), ...land('Path of Ancestry', 1, 1),
      other('Dragon\'s Hoard', { tapped: true }), other('Herald\'s Horn'), other('Gaea\'s Cradle'),
      creature('Scion of the Ur-Dragon', '4/4'), creature('Old Gnawbone', '7/7', { tapped: true }),
      creature('Dragon Token', '5/5', { copies: 3 }), creature('Kithkin Token', '1/1'),
    ],
    attachments: [{ name: 'Sword of Feast and Famine', to: 'Scion of the Ur-Dragon' }],
    grave: ['Cultivate', 'Kodama\'s Reach', 'Crux of Fate'],
    exile: [],
  },
  {
    id: 4, user: 'Ravi', commander: 'Atraxa, Praetors\' Voice', life: 34, handCount: 4, deck: 55,
    perms: [
      ...land('Forest', 6, 4), ...land('Island', 3, 3), ...land('Swamp', 4, 2), ...land('Plains', 1),
      ...land('Command Tower', 1, 1), ...land('Breeding Pool', 1, 1), { name: 'Dark Depths', row: 2, counters: 9 },
      other('Doubling Season'), other('Contagion Engine'), other('Vraska, Golgari Queen', { counters: 6 }),
      creature('Atraxa, Praetors\' Voice', '4/4', { tapped: true }), creature('Evolution Sage', '3/2'),
      creature('Fathom Mage', '1/1', { counters: 3 }), creature('Sowing Mycospawn', '3/3'),
      creature('Livio, Oathsworn Sentinel', '2/4'), creature('Orcish Lumberjack', '1/1'),
    ],
    attachments: [{ name: 'Utopia Sprawl', to: 'Forest' }, { name: 'Darksteel Plate', to: 'Evolution Sage' }],
    grave: ['Swords to Plowshares', 'Farseek', 'Inexorable Tide', 'Grim Flayer', 'Thrummingbird', 'Toxic Deluge'],
    exile: ['Path to Exile', 'Swords to Plowshares', 'Sol Ring'],
  },
  {
    id: 5, user: 'Ines', commander: 'Edgar Markov', life: 29, handCount: 3, deck: 60,
    perms: [
      ...land('Plains', 3, 1), ...land('Swamp', 3, 2), ...land('Mountain', 2), ...land('Command Tower', 1),
      other('Sorin, Imperious Bloodlord', { counters: 4 }), other('Smothering Tithe'),
      creature('Vampire Token', '1/1', { copies: 5 }), creature('Bloodghast', '2/1'),
    ],
    attachments: [{ name: 'Bonesplitter', to: 'Bloodghast' }],
    grave: ['Vampiric Tutor', 'Cordial Vampire', 'Kindred Dominance'],
    exile: ['Sol Ring'],
  },
  {
    id: 6, user: 'Odo', commander: 'Yuriko, the Tiger\'s Shadow', life: 33, handCount: 6, deck: 57,
    perms: [
      ...land('Island', 4, 2), ...land('Swamp', 3), ...land('Watery Grave', 1), ...land('Polluted Delta', 1),
      other('Talisman of Dominance'), other('Rhystic Study'),
      creature('Ingenious Infiltrator', '2/3'), creature('Ninja of the Deep Hours', '2/2', { tapped: true }),
      creature('Faerie Rogue Token', '1/1', { copies: 2 }),
    ],
    grave: ['Brainstorm', 'Ponder', 'Fatal Push', 'Snuff Out'],
    exile: [],
  },
];

let nextCardId = 1000;

function placeTable(perms: Perm[]): ServerInfo_Card[] {
  const out: ServerInfo_Card[] = [];
  for (const row of [0, 1, 2] as Row[]) {
    const piles: { name: string; col: number; depth: number }[] = [];
    let nextCol = 0;
    for (const p of perms.filter((q) => q.row === row)) {
      for (let k = 0; k < (p.copies ?? 1); k++) {
        let pile = piles.find((x) => x.name === p.name && x.depth < 3 && !p.counters);
        if (!pile) {
          pile = { name: p.name, col: nextCol++, depth: 0 };
          piles.push(pile);
        }
        out.push(makeCard({
          id: nextCardId++,
          name: p.name,
          x: pile.col * 3 + pile.depth,
          y: row,
          tapped: !!p.tapped,
          pt: p.pt ?? '',
          counterList: p.counters ? [create(ServerInfo_CardCounterSchema, { id: 2, value: p.counters })] : [],
        }));
        pile.depth++;
      }
    }
  }
  return out;
}

function attach(table: ServerInfo_Card[], playerId: number, attachments: Attachment[]): ServerInfo_Card[] {
  const out = [...table];
  for (const a of attachments) {
    const target = out.find((c) => c.name === a.to);
    if (target) {
      out.push(makeCard({
        id: nextCardId++,
        name: a.name,
        x: -1,
        y: -1,
        attachPlayerId: playerId,
        attachZone: ZoneName.TABLE,
        attachCardId: target.id,
      }));
    }
  }
  return out;
}

const listCards = (names: string[]) => names.map((name) => makeCard({ id: nextCardId++, name }));

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const deckListFor = (commander: string) =>
  '<cockatrice_deck version="1"><deckname>Layout check</deckname>'
  + `<zone name="commander"><card number="1" name="${escapeXml(commander)}"/></zone>`
  + '<zone name="main"><card number="99" name="Forest"/></zone></cockatrice_deck>';

// PREVIEW ONLY: tiny avatars for Alex (local) and Tomo so both the picture and the fallback show.
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const PREVIEW_AVATARS: Record<number, Uint8Array> = {
  1: b64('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'),
  3: b64('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAQklEQVR4nGP4deISVnTHJgorIlU9w6gFoxYMAQuoZRAu9aMWjFowFCyglkG41I9aMGrBULCAWgbhUj9qwagFQ8ACAPwUDHnzXmncAAAAAElFTkSuQmCC'),
};

const COUNTER_NAMES = ['life', 'w', 'u', 'b', 'r', 'g', 'x', 'storm'];

// PREVIEW ONLY: ?mana=1 gives each seat a few non-zero mana values.
const PREVIEW_MANA: Record<number, Record<string, number>> = { 1: { w: 2, g: 3 }, 2: { u: 1, b: 2 }, 3: { r: 4 } };

export type LayoutScenario = 'typical' | 'early';

// PREVIEW ONLY: ?typical=1 (mid-game pod) and ?early=1 (turn 2-3) reshape the seats into what a normal game looks like.
const TYPICAL_LIFE: Record<number, number> = { 1: 40, 2: 36, 3: 31, 4: 38 };
const TYPICAL_HAND: Record<number, number> = { 1: 5, 2: 4, 3: 3, 4: 6 };
const TYPICAL_GRAVE: Record<number, number> = { 1: 7, 2: 5, 3: 4, 4: 6 };
const TYPICAL_EXILE: Record<number, number> = { 1: 1, 2: 0, 3: 0, 4: 2 };
const TYPICAL_MANA: Record<number, Record<string, number>> = { 1: { g: 2, w: 1 } };
const cycle = (names: string[], n: number) => (names.length === 0 ? [] : Array.from({ length: n }, (_, i) => names[i % names.length]));
const distinctLands = (perms: Perm[], n: number): Perm[] => {
  const lands = perms.filter((p) => p.row === 2);
  const seen = new Set<string>();
  const out: Perm[] = [];
  for (const p of lands) {
    if (!seen.has(p.name) && out.length < n) {
      seen.add(p.name);
      out.push(p);
    }
  }
  for (const p of lands) {
    if (out.length < n && !out.includes(p)) {
      out.push(p);
    }
  }
  return out;
};
function scenarioSpec(s: SeatSpec, scn: LayoutScenario): SeatSpec {
  if (scn === 'early') {
    const board = [...distinctLands(s.perms, 3), ...s.perms.filter((p) => p.row === 0 && p.name !== s.commander).slice(0, s.id % 2)];
    return {
      ...s, life: 40, perms: board.map((p) => ({ ...p, tapped: false, counters: undefined, copies: 1 })), attachments: [],
      hand: s.hand && cycle(s.hand, 7), handCount: s.id === 2 ? 6 : 7, deck: 99 - 7 - 3 - (s.id % 2),
      grave: [], exile: [],
    };
  }
  const board = [
    ...distinctLands(s.perms, 5), ...s.perms.filter((p) => p.row === 1).slice(0, 2),
    ...s.perms.filter((p) => p.row === 0).slice(0, 3).map((p) => ({ ...p, copies: 1 })),
  ];
  return {
    ...s, life: TYPICAL_LIFE[s.id] ?? s.life, perms: board,
    hand: s.hand && cycle(s.hand, TYPICAL_HAND[1]), handCount: TYPICAL_HAND[s.id] ?? s.handCount,
    grave: cycle(s.grave.length ? s.grave : ['Ponder'], TYPICAL_GRAVE[s.id] ?? s.grave.length),
    exile: cycle(s.exile.length ? s.exile : ['Sol Ring'], TYPICAL_EXILE[s.id] ?? 0),
  };
}
function scenarioDamage(scn: LayoutScenario, to: number, from: number): number {
  return scn === 'typical' && ((to === 1 && from === 2) || (to === 3 && from === 2)) ? (to === 1 ? 6 : 9) : 0;
}

/** PREVIEW ONLY: ?counters=demo gives each seat a different mix of statuses and counters (see buildPlayer). */
const DEMO_POISON: Record<number, number> = { 2: 7, 4: 2 };
/** PREVIEW ONLY: ?demodmg=N&demopoison=N force seat 2 (the top opponent) to those counts. */
const demoQuery = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
const DEMO_FORCE_DMG = demoQuery?.get('demodmg') ?? null;
const DEMO_FORCE_POISON = demoQuery?.get('demopoison') ?? null;
/** Commander damage taken by seat, keyed by the dealing seat. */
const DEMO_DAMAGE: Record<number, Record<number, number>> = { 3: { 2: 18, 4: 9 }, 4: { 2: 21 } };

function buildPlayer(s: SeatSpec, localId: number, commander: boolean, seated: SeatSpec[], dmgSources = 0, mana = false, scn?: LayoutScenario, demo = false): PlayerEntry {
  const counters: PlayerEntry['counters'] = {};
  COUNTER_NAMES.forEach((name, i) => {
    counters[i] = makeCounter({
      id: i,
      name,
      count: i === 0 ? s.life : scn ? (scn === 'typical' ? (TYPICAL_MANA[s.id]?.[name] ?? 0) : 0) : mana ? (PREVIEW_MANA[s.id]?.[name] ?? 0) : 0,
      counterColor: create(colorSchema, { r: 200, g: 200, b: 200, a: 255 }),
    });
  });
  const table = attach(placeTable(s.perms), s.id, s.attachments ?? []);
  const hand = s.id === localId && s.hand ? listCards(s.hand) : [];
  const commanderOnTable = table.some((c) => c.name === s.commander);
  const zones: PlayerEntry['zones'] = {
    [ZoneName.TABLE]: makeZoneEntry({ name: ZoneName.TABLE, type: 0, withCoords: true, cards: table, cardCount: table.length }),
    [ZoneName.HAND]: makeZoneEntry({
      name: ZoneName.HAND, type: 2, cards: hand, cardCount: s.id === localId ? hand.length : s.handCount,
    }),
    [ZoneName.DECK]: makeZoneEntry({ name: ZoneName.DECK, type: 2, cardCount: s.deck }),
    [ZoneName.GRAVE]: makeZoneEntry({ name: ZoneName.GRAVE, type: 0, cards: listCards(s.grave), cardCount: s.grave.length }),
    [ZoneName.EXILE]: makeZoneEntry({ name: ZoneName.EXILE, type: 0, cards: listCards(s.exile), cardCount: s.exile.length }),
    [ZoneName.SIDEBOARD]: makeZoneEntry({ name: ZoneName.SIDEBOARD, type: 2, cardCount: 0 }),
    [ZoneName.STACK]: makeZoneEntry({ name: ZoneName.STACK, type: 0, cards: [], cardCount: 0 }),
  };
  if (commander) {
    const commandCards = commanderOnTable ? [] : listCards([s.commander]);
    if (demo && s.id === 3) {
      // PREVIEW ONLY: Tomo holds the initiative and is mid-Undercity (room 5, Arena).
      commandCards.push(makeCard({
        id: nextCardId++,
        name: 'Undercity',
        counterList: [create(ServerInfo_CardCounterSchema, { id: 1, value: 5, counterType: 'room' })],
      }));
    }
    zones.command = makeZoneEntry({ name: 'command', type: 0, cards: commandCards, cardCount: commandCards.length });
    let nextCounterId = COUNTER_NAMES.length;
    counters[nextCounterId] = makeCounter({
      id: nextCounterId, name: 'poison', count: demo ? (s.id === 2 && DEMO_FORCE_POISON != null ? Number(DEMO_FORCE_POISON) : (DEMO_POISON[s.id] ?? 0)) : scn ? 0 : s.id === 1 ? 2 : s.id === 2 ? 7 : s.id === 3 ? 3 : s.id === 4 ? 1 : 0, // PREVIEW ONLY: richer poison
      counterColor: create(colorSchema, { r: 150, g: 220, b: 90, a: 255 }),
    });
    nextCounterId++;
    counters[nextCounterId] = makeCounter({
      id: nextCounterId, name: `Tax: ${s.commander}`, count: demo ? 0 : scn ? (scn === 'typical' && s.id === 3 ? 2 : 0) : s.id === 1 ? 2 : s.id === 2 ? 4 : s.id === 3 ? 6 : 2, // PREVIEW ONLY: tax on every seat
      counterColor: create(colorSchema, { r: 200, g: 170, b: 255, a: 255 }),
    });
    nextCounterId++;
    for (const opp of seated) {
      if (opp.id === s.id) {
        continue;
      }
      // PREVIEW ONLY: every seat takes damage from every opponent, one value is the lethal 15.
      const dmg = demo ? (s.id === 2 && DEMO_FORCE_DMG != null && opp.id === 1 ? Number(DEMO_FORCE_DMG) : (DEMO_DAMAGE[s.id]?.[opp.id] ?? 0)) : scn ? scenarioDamage(scn, s.id, opp.id) : s.id === 1 && opp.id === 4 ? 8 : s.id === 1 && opp.id === 2 ? 5 : s.id === 2 && opp.id === 1 ? 6
        : s.id === 3 && opp.id === 2 ? 15 : 1 + ((s.id * 3 + opp.id * 5) % 9);
      counters[nextCounterId] = makeCounter({
        id: nextCounterId,
        name: `Cmdr dmg: ${opp.commander} (${opp.user})`,
        count: dmg,
        counterColor: create(colorSchema, { r: 255, g: 120, b: 120, a: 255 }),
      });
      nextCounterId++;
    }
    if (demo && s.id === 4) {
      counters[nextCounterId] = makeCounter({
        id: nextCounterId, name: 'energy', count: 5, counterColor: create(colorSchema, { r: 255, g: 220, b: 80, a: 255 }),
      });
      nextCounterId++;
    }
    // PREVIEW ONLY: ?dmgsources=N pads commander-damage sources with synthetic opposing commanders.
    for (let k = seated.length; k <= dmgSources; k++) {
      counters[nextCounterId] = makeCounter({
        id: nextCounterId,
        name: `Cmdr dmg: Guest Commander ${k} (Guest${k})`,
        count: 1 + ((s.id * 2 + k * 3) % 11),
        counterColor: create(colorSchema, { r: 255, g: 120, b: 120, a: 255 }),
      });
      nextCounterId++;
    }
  }
  return makePlayerEntry({
    properties: makePlayerProperties({
      playerId: s.id,
      userInfo: makeUser({ name: s.user, avatarBmp: PREVIEW_AVATARS[s.id] ?? new Uint8Array() }),
      pingSeconds: 1,
      readyStart: true,
      ...(commander ? (demo ? { monarch: s.id === 2, initiative: s.id === 3, citysBlessing: s.id === 1 } : scn ? { monarch: scn === 'typical' && s.id === 2, initiative: false } : { monarch: s.id === 2, initiative: s.id === 1 }) : {}),
    }),
    deckList: deckListFor(s.commander),
    counters,
    zones,
  });
}

export interface LayoutGameOptions {
  players: number;
  spectator: boolean;
  commander?: boolean;
  stack?: boolean;
  /** 1: combat bar + undo/partial-resolve + commander return; 2: a server prompt waiting on another seat instead of combat. */
  rail?: 1 | 2;
  counters?: boolean;
  /** Every battlefield card carries the server's summoning_sick flag (it is tracked on all permanents). */
  sick?: boolean;
  /** Give the local player this many graveyard cards (default: the five in the seat spec). */
  grave?: number;
  /** Give the local player this many hand cards (default: the seven in the seat spec). */
  hand?: number;
  /** A rules server that answers card support queries, so ability cards get their pop-out. */
  cardSupport?: boolean;
  /** PREVIEW ONLY: total commander-damage sources per seat (pads beyond the real opponents). */
  dmgSources?: number;
  /** PREVIEW ONLY: non-zero mana values on every seat. */
  mana?: boolean;
  /** PREVIEW ONLY: seats carry 0/1/2/3 active life-tile counters. */
  counterDemo?: boolean;
  /** PREVIEW ONLY: a normal-looking game instead of the maxed fixture. */
  scenario?: LayoutScenario;
}

const NAMED_SIX: [string, number][] = [
  ['shield', 1], ['stun', 2], ['charge', 1], ['flying', 1], ['+1/+1', 2], ['loyalty', 5],
];

/** Gives one creature six named counters (tokens, overflow, P/T delta and corner badge) and one walker a loyalty counter. */
function addNamedCounters(players: Record<number, PlayerEntry>): void {
  const give = (playerId: number, name: string, list: [string, number][], pt?: string) => {
    const table = players[playerId]?.zones[ZoneName.TABLE];
    const card = table && Object.values(table.byId).find((c) => c.name === name);
    if (card) {
      card.counterList = list.map(([counterType, value], i) =>
        create(ServerInfo_CardCounterSchema, { id: 100 + i, value, counterType }));
      if (pt) {
        card.pt = pt;
      }
    }
  };
  give(1, 'Eternal Witness', NAMED_SIX, '4/3');
  give(2, 'Snapcaster Mage', [['shield', 1], ['-1/-1', 1]], '0/0');
  give(2, 'Mystic Remora', [['loyalty', 6]]);
  give(4, 'Fathom Mage', [['shield', 1], ['-1/-1', 1]], '0/0');
  give(4, 'Vraska, Golgari Queen', [['loyalty', 6]]);
}

export function buildLayoutGame(
  {
    players: n, spectator, commander = false, stack = false, rail, counters = false, sick = false, grave, hand,
    cardSupport = false, dmgSources, mana, scenario, counterDemo,
  }: LayoutGameOptions,
): GameEntry {
  nextCardId = 1000;
  const seated = SEATS.slice(0, n);
  const localId = spectator ? -1 : 1;
  const players: Record<number, PlayerEntry> = {};
  for (const base of seated) {
    const s = scenario ? scenarioSpec(base, scenario) : base;
    const spec = s.id === 1
      ? {
        ...s,
        ...(grave != null && { grave: Array.from({ length: grave }, (_, i) => s.grave[i % s.grave.length]) }),
        ...(hand != null && s.hand && {
          hand: Array.from({ length: hand }, (_, i) => s.hand![i % s.hand!.length]),
          handCount: hand,
        }),
      }
      : s;
    players[s.id] = buildPlayer(spec, localId, commander, seated, dmgSources, mana, scenario, counterDemo);
  }
  if (counters) {
    addNamedCounters(players);
  }
  if (sick) {
    for (const p of Object.values(players)) {
      Object.values(p.zones[ZoneName.TABLE]?.byId ?? {}).forEach((c) => {
        c.summoningSick = true;
      });
    }
  }
  const stackOrder: { playerId: number; cardId: number }[] = [];
  if (stack) {
    const pushSpell = (playerId: number, name: string) => {
      const player = players[playerId];
      if (!player) {
        return;
      }
      const card = makeCard({ id: nextCardId++, name });
      player.zones[ZoneName.STACK].order.push(card.id);
      player.zones[ZoneName.STACK].byId[card.id] = card;
      player.zones[ZoneName.STACK].cardCount++;
      stackOrder.push({ playerId, cardId: card.id });
    };
    pushSpell(1, 'Wrath of God');
    if (n >= 2) {
      pushSpell(2, 'Counterspell');
    }
    pushSpell(1, 'Swan Song');
  }
  return makeGameEntry({
    info: makeGameInfo({
      gameId: 1, roomId: 1, description: 'Commander · layout check',
      started: true, maxPlayers: n, playerCount: n, spectatorsAllowed: true, spectatorsCount: spectator ? 1 : 0,
      commanderRules: commander,
      automateCardEffects: stack || rail != null || sick || cardSupport,
      ...(cardSupport ? { rulesCapabilities: 1n << CARD_SUPPORT_QUERY_BIT } : {}),
    }),
    hostId: 1,
    localPlayerId: localId,
    spectator,
    started: true,
    activePlayerId: 1,
    activePhase: rail != null ? 5 : 3,
    secondsElapsed: 1010,
    players,
    seatOrder: seated.map((s) => s.id),
    messages: [],
    ...(stackOrder.length > 0 ? { stackOrder } : {}),
    ...(rail != null && !spectator
      ? {
        lastResolve: { cardName: 'Wrath of God', playerId: 1, partialWarning: 'Some effects were not automated' },
        ...(rail === 1
          ? { combat: create(ServerInfo_CombatSchema, {
            attack: [{ attackerPlayerId: 1, attackerCardId: 1001, defenderPlayerId: 2, defenderCardId: -1 }],
          }) }
          : { serverPrompt: {
            prompt: create(ServerInfo_PromptSchema, {
              promptId: 7, casterPlayerId: 1, responderPlayerId: 2, sourceCardName: 'Test Charm',
            }),
            timeReceived: Date.now(),
          } }),
      }
      : {}),
    ...((commander || rail != null) && !spectator
      ? { commanderReturns: [{ zoneName: 'grave', cardId: 1050, position: 0, cardName: 'Kenrith, the Returned King' }] }
      : {}),
  });
}
