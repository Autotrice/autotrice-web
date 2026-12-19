import type { CreateGameParams } from '@cockatrice/sockatrice/generated';

export const DEFAULT_MAX_PLAYERS = 2;
export const DEFAULT_STARTING_LIFE = 20;
export const COMMANDER_STARTING_LIFE = 40;
export const MAX_PLAYERS_RANGE = { min: 1, max: 100 } as const;
export const STARTING_LIFE_RANGE = { min: 1, max: 99999 } as const;
export const EVENT_ROUNDS_RANGE = { min: 1, max: 10 } as const;
export const EVENT_POD_SIZE_RANGE = { min: 2, max: 4 } as const;
export const EVENT_ROUND_MINUTES_RANGE = { min: 1, max: 600 } as const;

// FORCE-ON: temporary. Commander rules and automated card effects are always on; set to false to revert.
export const FORCE_ON = true;

export interface CreateGameForm {
  description: string;
  password: string;
  maxPlayers: number;
  onlyBuddies: boolean;
  onlyRegistered: boolean;
  spectatorsAllowed: boolean;
  spectatorsNeedPassword: boolean;
  spectatorsCanTalk: boolean;
  spectatorsSeeEverything: boolean;
  joinAsSpectator: boolean;
  startingLifeTotal: number;
  shareDecklistsOnLoad: boolean;
  commanderRules: boolean;
  automateCardEffects: boolean;
  joinAsJudge: boolean;
  gameTypeId: number | null;
  /** A prerelease event lobby (webatrice#268): the server seats the whole event and plays it as Swiss best-of-3. */
  prereleaseEvent: boolean;
  /** A draft event: alone a Draft Commander pod; with a prerelease event, a regular draft followed by Swiss rounds. */
  draftEvent: boolean;
  /** A sealed Commander event: Commander decks from the sealed pool and one Commander game per pod. */
  sealedCommander: boolean;
  /** A prerelease event's Swiss rounds, and (sealed Commander) players per pod. */
  eventRounds: number;
  eventPodSize: number;
  /** Minutes per event round, shown as a clock in the lobby. */
  eventRoundMinutes: number;
  /** Reopens a saved event by its code (empty: a new event). */
  eventResumeCode: string;
  /** A Draft Commander game: the seated players draft, build decks from their pools, then play one Commander pod. */
  draftEvent: boolean;
}

export type PresetId =
  | 'commanderPod'
  | 'oneVsOne'
  | 'friendsOnly'
  | 'duelCommander'
  | 'prereleaseEvent'
  | 'sealedCommander'
  | 'draftCommander'
  | 'draft';

type PresetFields = Partial<Omit<CreateGameForm, 'description' | 'password' | 'gameTypeId' | 'joinAsJudge'>>;

export interface CreateGamePreset {
  id: PresetId;
  fields: PresetFields;
  format: 'commander' | 'other' | 'any' | 'keep';
  needsRegistration: boolean;
}

const OPEN_TABLE: PresetFields = {
  onlyRegistered: true,
  onlyBuddies: false,
  spectatorsAllowed: true,
  spectatorsCanTalk: false,
  spectatorsSeeEverything: false,
  shareDecklistsOnLoad: false,
  automateCardEffects: false,
  prereleaseEvent: false,
  draftEvent: false,
  sealedCommander: false,
  draftEvent: false,
};

export const CREATE_GAME_PRESETS: readonly CreateGamePreset[] = [
  {
    id: 'commanderPod',
    fields: { ...OPEN_TABLE, maxPlayers: 4, startingLifeTotal: 40, commanderRules: true },
    format: 'commander',
    needsRegistration: false,
  },
  {
    id: 'oneVsOne',
    fields: { ...OPEN_TABLE, maxPlayers: 2, startingLifeTotal: 20, commanderRules: false },
    format: 'any',
    needsRegistration: false,
  },
  {
    id: 'friendsOnly',
    fields: {
      onlyBuddies: true,
      spectatorsAllowed: false,
      spectatorsCanTalk: false,
      automateCardEffects: false,
      prereleaseEvent: false,
      draftEvent: false,
    },
    format: 'keep',
    needsRegistration: true,
  },
  {
    id: 'duelCommander',
    fields: { ...OPEN_TABLE, maxPlayers: 2, startingLifeTotal: 30 },
    format: 'other',
    needsRegistration: false,
  },
  {
    // The server sets the rest (seats for the whole event, 20 life, no commander rules) for an event lobby.
    id: 'prereleaseEvent',
    fields: {
      ...OPEN_TABLE, maxPlayers: 2, startingLifeTotal: 20, prereleaseEvent: true, eventRounds: 3, eventPodSize: 4,
      eventRoundMinutes: 50, eventResumeCode: '',
    },
    format: 'any',
    needsRegistration: false,
  },
  {
    // The draft pod is the seated players; the server caps it at eight. One Commander pod after the draft.
    id: 'draftCommander',
    fields: { ...OPEN_TABLE, maxPlayers: 8, startingLifeTotal: 40, commanderRules: true, draftEvent: true },
    format: 'commander',
    needsRegistration: false,
  },
  {
    // A prerelease event with Commander decks: the server pairs 4-player pods at 40 life with commander rules.
    id: 'sealedCommander',
    fields: {
      ...OPEN_TABLE, maxPlayers: 2, startingLifeTotal: 20, prereleaseEvent: true, sealedCommander: true,
      eventRounds: 3, eventPodSize: 4, eventRoundMinutes: 50, eventResumeCode: '',
    },
    format: 'any',
    needsRegistration: false,
  },
  {
    // A regular draft event: the pod drafts first, then the same Swiss rounds as a prerelease event pair 1v1
    // best-of-3 matches at 20 life with 40-card decks built from the drafted pools.
    id: 'draft',
    fields: { ...OPEN_TABLE, maxPlayers: 8, startingLifeTotal: 20, prereleaseEvent: true, draftEvent: true },
    format: 'any',
    needsRegistration: false,
  },
];

export const DEFAULT_PRESET_ID: PresetId = 'oneVsOne';

export function defaultCreateGameForm(isRegistered: boolean): CreateGameForm {
  return {
    description: '',
    password: '',
    maxPlayers: DEFAULT_MAX_PLAYERS,
    onlyBuddies: false,
    onlyRegistered: isRegistered,
    spectatorsAllowed: true,
    spectatorsNeedPassword: false,
    spectatorsCanTalk: false,
    spectatorsSeeEverything: false,
    joinAsSpectator: false,
    startingLifeTotal: DEFAULT_STARTING_LIFE,
    shareDecklistsOnLoad: false,
    commanderRules: FORCE_ON,
    automateCardEffects: FORCE_ON,
    joinAsJudge: false,
    gameTypeId: null,
    prereleaseEvent: false,
    draftEvent: false,
    sealedCommander: false,
    eventRounds: 3,
    eventPodSize: 4,
    eventRoundMinutes: 50,
    eventResumeCode: '',
    draftEvent: false,
  };
}

// Toggling commander rules also moves an untouched starting life between 20 and 40; a custom value is left alone.
export function withCommanderRules(form: CreateGameForm, commanderRules: boolean): CreateGameForm {
  const [from, to] = commanderRules
    ? [DEFAULT_STARTING_LIFE, COMMANDER_STARTING_LIFE]
    : [COMMANDER_STARTING_LIFE, DEFAULT_STARTING_LIFE];
  return { ...form, commanderRules, startingLifeTotal: form.startingLifeTotal === from ? to : form.startingLifeTotal };
}

const COMMANDER_NAMES = new Set(['commander', 'edh']);
const OTHER_NAME = 'other';

export function findCommanderGameType(gametypeMap: Record<number, string>): number | null {
  const entries = Object.entries(gametypeMap).map(([id, name]) => ({ id: Number(id), name: name.trim().toLowerCase() }));
  const exact = entries.find(({ name }) => COMMANDER_NAMES.has(name));
  if (exact) {
    return exact.id;
  }
  const word = entries.find(({ name }) => name.split(/[^a-z]+/).some((part) => COMMANDER_NAMES.has(part)));
  return word ? word.id : null;
}

export function findOtherGameType(gametypeMap: Record<number, string>): number | null {
  const match = Object.entries(gametypeMap).find(([, name]) => name.trim().toLowerCase() === OTHER_NAME);
  return match ? Number(match[0]) : null;
}

export function findGameTypeByName(gametypeMap: Record<number, string>, name: string | null): number | null {
  if (!name) {
    return null;
  }
  const match = Object.entries(gametypeMap).find(([, typeName]) => typeName === name);
  return match ? Number(match[0]) : null;
}

export function presetFields(preset: CreateGamePreset, isRegistered: boolean): PresetFields {
  if (isRegistered && !FORCE_ON) {
    return preset.fields;
  }
  const fields = { ...preset.fields };
  if (FORCE_ON) {
    delete fields.commanderRules;
    delete fields.automateCardEffects;
  }
  if (isRegistered) {
    return fields;
  }
  if (fields.onlyRegistered !== undefined) {
    fields.onlyRegistered = false;
  }
  if (fields.onlyBuddies !== undefined) {
    fields.onlyBuddies = false;
  }
  return fields;
}

export function isPresetAvailable(preset: CreateGamePreset, isRegistered: boolean): boolean {
  return isRegistered || !preset.needsRegistration;
}

type PresetContext = { gametypeMap: Record<number, string>; isRegistered: boolean };

function presetFormat(preset: CreateGamePreset, gametypeMap: Record<number, string>): number | null | undefined {
  if (preset.format === 'commander') {
    return findCommanderGameType(gametypeMap);
  }
  if (preset.format === 'other') {
    return findOtherGameType(gametypeMap);
  }
  return preset.format === 'any' ? null : undefined;
}

export function applyPreset(form: CreateGameForm, preset: CreateGamePreset, ctx: PresetContext): CreateGameForm {
  const next: CreateGameForm = { ...form, ...presetFields(preset, ctx.isRegistered) };
  const format = presetFormat(preset, ctx.gametypeMap);
  if (format !== undefined) {
    next.gameTypeId = format;
  }
  return next;
}

export function presetMatches(form: CreateGameForm, preset: CreateGamePreset, ctx: PresetContext): boolean {
  const format = presetFormat(preset, ctx.gametypeMap);
  return (
    isPresetAvailable(preset, ctx.isRegistered) &&
    (format === undefined || form.gameTypeId === format) &&
    Object.entries(presetFields(preset, ctx.isRegistered)).every(
      ([key, value]) => form[key as keyof PresetFields] === value,
    )
  );
}

export function matchingPreset(form: CreateGameForm, ctx: PresetContext): PresetId | null {
  const match = CREATE_GAME_PRESETS.find((preset) => presetMatches(form, preset, ctx));
  return match ? match.id : null;
}

export function findPreset(id: PresetId | null | undefined): CreateGamePreset | undefined {
  return CREATE_GAME_PRESETS.find((preset) => preset.id === id);
}

export function isPresetId(value: unknown): value is PresetId {
  return CREATE_GAME_PRESETS.some((preset) => preset.id === value);
}

export type InvalidField = 'maxPlayers' | 'startingLifeTotal';

const inRange = (value: number, range: { min: number; max: number }) =>
  Number.isInteger(value) && value >= range.min && value <= range.max;

export function invalidCreateGameField(form: CreateGameForm): InvalidField | null {
  if (!inRange(form.maxPlayers, MAX_PLAYERS_RANGE)) {
    return 'maxPlayers';
  }
  if (!inRange(form.startingLifeTotal, STARTING_LIFE_RANGE)) {
    return 'startingLifeTotal';
  }
  return null;
}

export function toCreateGameParams(form: CreateGameForm, isJudge: boolean): CreateGameParams {
  return {
    description: form.description,
    password: form.password,
    maxPlayers: form.maxPlayers,
    onlyBuddies: form.onlyBuddies,
    onlyRegistered: form.onlyRegistered,
    spectatorsAllowed: form.spectatorsAllowed,
    spectatorsNeedPassword: form.spectatorsAllowed && form.spectatorsNeedPassword,
    spectatorsCanTalk: form.spectatorsAllowed && form.spectatorsCanTalk,
    spectatorsSeeEverything: form.spectatorsAllowed && form.spectatorsSeeEverything,
    gameTypeIds: form.gameTypeId != null ? [form.gameTypeId] : [],
    joinAsJudge: isJudge && form.joinAsJudge,
    joinAsSpectator: form.joinAsSpectator,
    startingLifeTotal: form.startingLifeTotal,
    shareDecklistsOnLoad: form.shareDecklistsOnLoad,
    commanderRules: FORCE_ON || form.commanderRules,
    // Not forced here: the form clamps this off when the server has no card scripts, which would refuse the game.
    automateCardEffects: form.automateCardEffects,
    prereleaseEvent: form.prereleaseEvent,
    draftEvent: form.draftEvent,
    sealedCommander: form.sealedCommander,
    eventRounds: Math.min(EVENT_ROUNDS_RANGE.max, Math.max(EVENT_ROUNDS_RANGE.min, form.eventRounds || 3)),
    eventPodSize: Math.min(EVENT_POD_SIZE_RANGE.max, Math.max(EVENT_POD_SIZE_RANGE.min, form.eventPodSize || 4)),
    eventRoundMinutes: Math.min(
      EVENT_ROUND_MINUTES_RANGE.max,
      Math.max(EVENT_ROUND_MINUTES_RANGE.min, form.eventRoundMinutes || 50),
    ),
    eventResumeCode: form.eventResumeCode.trim(),
    draftEvent: form.draftEvent,
  };
}

export type SummaryAudience = 'buddies' | 'registered' | 'anyone';

export interface CreateGameSummary {
  seats: number;
  audience: SummaryAudience;
  hasPassword: boolean;
  life: number;
  format: string | null;
  spectators: { canTalk: boolean; seeEverything: boolean; needPassword: boolean } | null;
  shareDecklists: boolean;
  commanderRules: boolean;
  automateCardEffects: boolean;
  hostWatches: boolean;
  hostJudges: boolean;
  prereleaseEvent: boolean;
  draftEvent: boolean;
  sealedCommander: boolean;
  draftEvent: boolean;
}

export function summarizeCreateGame(
  form: CreateGameForm,
  ctx: { gametypeMap: Record<number, string>; isJudge: boolean },
): CreateGameSummary {
  return {
    seats: form.maxPlayers,
    audience: form.onlyBuddies ? 'buddies' : form.onlyRegistered ? 'registered' : 'anyone',
    hasPassword: form.password !== '',
    life: form.startingLifeTotal,
    format: form.gameTypeId != null ? (ctx.gametypeMap[form.gameTypeId] ?? null) : null,
    spectators: form.spectatorsAllowed
      ? {
        canTalk: form.spectatorsCanTalk,
        seeEverything: form.spectatorsSeeEverything,
        needPassword: form.spectatorsNeedPassword,
      }
      : null,
    shareDecklists: form.shareDecklistsOnLoad,
    commanderRules: form.commanderRules,
    automateCardEffects: form.automateCardEffects,
    hostWatches: form.joinAsSpectator,
    hostJudges: ctx.isJudge && form.joinAsJudge,
    prereleaseEvent: form.prereleaseEvent,
    draftEvent: form.draftEvent,
    sealedCommander: form.sealedCommander,
    draftEvent: form.draftEvent,
  };
}

export function advancedSettingCount(isJudge: boolean): number {
  return isJudge ? 13 : 12;
}
