import { Clock, Droplet, Shield, Zap, type LucideIcon } from 'lucide-react';

import type { ManaGlyphId } from './manaGlyphs';

/** How a counter type is drawn: a token on the left edge, in the P/T box, in the corner, or by the Saga chapter display. */
export type CounterRender = 'token' | 'pt' | 'corner' | 'saga';

export type CounterGlyph =
  | { kind: 'lucide'; icon: LucideIcon }
  | { kind: 'mana'; id: ManaGlyphId };

export interface CounterDefinition {
  /** `null` for types drawn by something other than a token (pt, corner). */
  glyph: CounterGlyph | null;
  /** CSS colour: a custom property with a hex fallback, like `counterColorForId`. */
  colour: string;
  /** i18n key for the localized type name (plural token label interpolates it). */
  labelKey: string;
  render: CounterRender;
}

/** Localized type names, keyed by canonical type; i18n:check reads this map for its t() keys. */
export const COUNTER_LABEL_KEYS = {
  '+1/+1': 'SeatCard.counterType.plusOnePlusOne',
  '-1/-1': 'SeatCard.counterType.minusOneMinusOne',
  loyalty: 'SeatCard.counterType.loyalty',
  defense: 'SeatCard.counterType.defense',
  lore: 'SeatCard.counterType.lore',
  charge: 'SeatCard.counterType.charge',
  shield: 'SeatCard.counterType.shield',
  time: 'SeatCard.counterType.time',
  oil: 'SeatCard.counterType.oil',
  stun: 'SeatCard.counterType.stun',
  finality: 'SeatCard.counterType.finality',
  flying: 'SeatCard.counterType.flying',
  'first-strike': 'SeatCard.counterType.firstStrike',
  'double-strike': 'SeatCard.counterType.doubleStrike',
  deathtouch: 'SeatCard.counterType.deathtouch',
  hexproof: 'SeatCard.counterType.hexproof',
  indestructible: 'SeatCard.counterType.indestructible',
  lifelink: 'SeatCard.counterType.lifelink',
  menace: 'SeatCard.counterType.menace',
  reach: 'SeatCard.counterType.reach',
  trample: 'SeatCard.counterType.trample',
  vigilance: 'SeatCard.counterType.vigilance',
  haste: 'SeatCard.counterType.haste',
  brick: 'SeatCard.counterType.brick',
  doom: 'SeatCard.counterType.doom',
  flood: 'SeatCard.counterType.flood',
  fungus: 'SeatCard.counterType.fungus',
  ki: 'SeatCard.counterType.ki',
  mining: 'SeatCard.counterType.mining',
  muster: 'SeatCard.counterType.muster',
  paw: 'SeatCard.counterType.paw',
  pin: 'SeatCard.counterType.pin',
  scream: 'SeatCard.counterType.scream',
  slime: 'SeatCard.counterType.slime',
  verse: 'SeatCard.counterType.verse',
  vortex: 'SeatCard.counterType.vortex',
  arrow: 'SeatCard.counterType.arrow',
  echo: 'SeatCard.counterType.echo',
  devotion: 'SeatCard.counterType.devotion',
  flame: 'SeatCard.counterType.flame',
} as const;

const colourVar = (name: string, hex: string): string => `var(--counter-colour-${name}, ${hex})`;

const REGISTRY: Readonly<Record<string, CounterDefinition>> = {
  '+1/+1': {
    glyph: null,
    colour: colourVar('plus', '#3d8f4a'),
    labelKey: COUNTER_LABEL_KEYS['+1/+1'],
    render: 'pt',
  },
  '-1/-1': {
    glyph: null,
    colour: colourVar('minus', '#b83a3a'),
    labelKey: COUNTER_LABEL_KEYS['-1/-1'],
    render: 'pt',
  },
  loyalty: {
    glyph: null,
    colour: colourVar('loyalty', '#5f5f5f'),
    labelKey: COUNTER_LABEL_KEYS['loyalty'],
    render: 'corner',
  },
  defense: {
    glyph: null,
    colour: colourVar('defense', '#5f5f5f'),
    labelKey: COUNTER_LABEL_KEYS['defense'],
    render: 'corner',
  },
  lore: {
    glyph: { kind: 'mana', id: 'lore' },
    colour: colourVar('lore', '#8a5a2b'),
    labelKey: COUNTER_LABEL_KEYS['lore'],
    render: 'saga',
  },
  charge: {
    glyph: { kind: 'lucide', icon: Zap },
    colour: colourVar('charge', '#6a45c0'),
    labelKey: COUNTER_LABEL_KEYS['charge'],
    render: 'token',
  },
  shield: {
    glyph: { kind: 'lucide', icon: Shield },
    colour: colourVar('shield', '#2f6db5'),
    labelKey: COUNTER_LABEL_KEYS['shield'],
    render: 'token',
  },
  time: {
    glyph: { kind: 'lucide', icon: Clock },
    colour: colourVar('time', '#34918f'),
    labelKey: COUNTER_LABEL_KEYS['time'],
    render: 'token',
  },
  oil: {
    glyph: { kind: 'lucide', icon: Droplet },
    colour: colourVar('oil', '#4b5563'),
    labelKey: COUNTER_LABEL_KEYS.oil,
    render: 'token',
  },
  stun: {
    glyph: { kind: 'mana', id: 'stun' },
    colour: colourVar('stun', '#b8901a'),
    labelKey: COUNTER_LABEL_KEYS['stun'],
    render: 'token',
  },
  finality: {
    glyph: { kind: 'mana', id: 'finality' },
    colour: colourVar('finality', '#3a3a3a'),
    labelKey: COUNTER_LABEL_KEYS['finality'],
    render: 'token',
  },
  flying: {
    glyph: { kind: 'mana', id: 'flying' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['flying'],
    render: 'token',
  },
  'first-strike': {
    glyph: { kind: 'mana', id: 'first-strike' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['first-strike'],
    render: 'token',
  },
  'double-strike': {
    glyph: { kind: 'mana', id: 'double-strike' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['double-strike'],
    render: 'token',
  },
  deathtouch: {
    glyph: { kind: 'mana', id: 'deathtouch' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['deathtouch'],
    render: 'token',
  },
  hexproof: {
    glyph: { kind: 'mana', id: 'hexproof' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['hexproof'],
    render: 'token',
  },
  indestructible: {
    glyph: { kind: 'mana', id: 'indestructible' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['indestructible'],
    render: 'token',
  },
  lifelink: {
    glyph: { kind: 'mana', id: 'lifelink' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['lifelink'],
    render: 'token',
  },
  menace: {
    glyph: { kind: 'mana', id: 'menace' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['menace'],
    render: 'token',
  },
  reach: {
    glyph: { kind: 'mana', id: 'reach' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['reach'],
    render: 'token',
  },
  trample: {
    glyph: { kind: 'mana', id: 'trample' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['trample'],
    render: 'token',
  },
  vigilance: {
    glyph: { kind: 'mana', id: 'vigilance' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['vigilance'],
    render: 'token',
  },
  haste: {
    glyph: { kind: 'mana', id: 'haste' },
    colour: colourVar('keyword', '#4a5568'),
    labelKey: COUNTER_LABEL_KEYS['haste'],
    render: 'token',
  },
  brick: {
    glyph: { kind: 'mana', id: 'brick' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['brick'],
    render: 'token',
  },
  doom: {
    glyph: { kind: 'mana', id: 'doom' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['doom'],
    render: 'token',
  },
  flood: {
    glyph: { kind: 'mana', id: 'flood' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['flood'],
    render: 'token',
  },
  fungus: {
    glyph: { kind: 'mana', id: 'fungus' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['fungus'],
    render: 'token',
  },
  ki: {
    glyph: { kind: 'mana', id: 'ki' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['ki'],
    render: 'token',
  },
  mining: {
    glyph: { kind: 'mana', id: 'mining' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['mining'],
    render: 'token',
  },
  muster: {
    glyph: { kind: 'mana', id: 'muster' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['muster'],
    render: 'token',
  },
  paw: {
    glyph: { kind: 'mana', id: 'paw' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['paw'],
    render: 'token',
  },
  pin: {
    glyph: { kind: 'mana', id: 'pin' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['pin'],
    render: 'token',
  },
  scream: {
    glyph: { kind: 'mana', id: 'scream' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['scream'],
    render: 'token',
  },
  slime: {
    glyph: { kind: 'mana', id: 'slime' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['slime'],
    render: 'token',
  },
  verse: {
    glyph: { kind: 'mana', id: 'verse' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['verse'],
    render: 'token',
  },
  vortex: {
    glyph: { kind: 'mana', id: 'vortex' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['vortex'],
    render: 'token',
  },
  arrow: {
    glyph: { kind: 'mana', id: 'arrow' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['arrow'],
    render: 'token',
  },
  echo: {
    glyph: { kind: 'mana', id: 'echo' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['echo'],
    render: 'token',
  },
  devotion: {
    glyph: { kind: 'mana', id: 'devotion' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['devotion'],
    render: 'token',
  },
  flame: {
    glyph: { kind: 'mana', id: 'flame' },
    colour: colourVar('misc', '#5a4a7a'),
    labelKey: COUNTER_LABEL_KEYS['flame'],
    render: 'token',
  },
};

/** Grey of the "+N" overflow token. */
export const OVERFLOW_COLOUR = colourVar('overflow', '#5f5f5f');

/** Lower-cased, with spaces, underscores and hyphens folded to one hyphen ("First Strike" -> "first-strike"). */
export function normalizeCounterType(type: string): string {
  return type.trim().toLowerCase().replace(/[\s_-]+/g, '-');
}

/** The registry entry for a counter type (case-insensitive), or undefined when the type has none. */
export function counterDefinition(type: string): CounterDefinition | undefined {
  return REGISTRY[normalizeCounterType(type)];
}

/** How the type is drawn; types without an entry draw as fallback tokens. */
export function counterRender(type: string): CounterRender {
  return counterDefinition(type)?.render ?? 'token';
}

export interface CounterFallback {
  /** First two letters, first upper-case ("Oi"). */
  letters: string;
  /** Deterministic colour hashed from the name. */
  colour: string;
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (Math.imul(hash, 31) + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** Token face for a type with no registry glyph: two letters on a colour hashed from the lower-cased name. */
export function fallbackFor(type: string): CounterFallback {
  const trimmed = type.trim();
  const chars = Array.from(trimmed).slice(0, 2).join('');
  const letters = chars.charAt(0).toUpperCase() + chars.slice(1).toLowerCase();
  const hue = hashString(trimmed.toLowerCase()) % 360;
  return { letters, colour: `hsl(${hue}, 55%, 40%)` };
}

/**
 * Counter ids the server gives these canonical types (server `CANONICAL_COUNTERS`). Only for sending
 * an "add counter" command, which the protocol addresses by id until CTR-S1; every read keys on the name.
 */
export const CANONICAL_COUNTER_IDS: Readonly<Record<string, number>> = {
  '+1/+1': 100,
  '-1/-1': 101,
  loyalty: 102,
  lore: 103,
  defense: 104,
  charge: 105,
  shield: 106,
  stun: 107,
  oil: 108,
  time: 109,
  finality: 110,
};

/** Types offered by the "add counter type" menu, in menu order. */
export const ADDABLE_COUNTER_TYPES = [
  '+1/+1', '-1/-1', 'loyalty', 'defense', 'lore', 'charge', 'shield', 'stun', 'time', 'finality', 'oil',
] as const;
