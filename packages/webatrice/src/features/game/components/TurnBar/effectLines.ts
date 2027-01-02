import { isFieldSet } from '@bufbuild/protobuf';
import {
  EffectStaticInfoSchema,
  EffectStaticInfo_DutyWhen,
  EffectStaticInfo_Kind,
  type EffectStaticInfo,
} from '@autotrice/sockatrice/generated';

/** How long a lasting effect lasts, read from typed server detail or its description. */
export type EffectDuration = 'endOfTurn' | 'nextTurn' | 'endOfCombat';

/** Readable label for each `EffectStaticInfo.Kind`. */
export type EffectKind =
  | 'static'
  | 'exileLink'
  | 'replacement'
  | 'trigger'
  | 'delayedTrigger'
  | 'emblem'
  | 'combatFog'
  | 'goad'
  | 'endStepDuty';

/** One lasting-effect line from the server, split into its source and what it does. */
export interface EffectLine {
  /** The card or emblem the line starts with: a name from the details when matched, or everything before the first ": ". */
  source: string;
  /** The rest of the line after the source separator (or `cardText` when the line has none). */
  description: string;
  /** An emblem is not a card on the battlefield, so its source cannot be looked up. */
  emblem: boolean;
  /** Authoritative card name for preview/info lookup when different from `source`. */
  lookupName?: string;
  /** Typed effect kind when supplied by `EffectStaticInfo`. */
  kind?: EffectKind;
  /** The duration the typed detail or description names, when it names one. */
  duration?: EffectDuration;
}

/** Every line of one source, merged into a single row. */
export interface EffectGroup {
  /** Stable key separating emblems from cards and distinct lookup names. */
  key: string;
  source: string;
  lookupName?: string;
  emblem: boolean;
  lines: EffectLine[];
}

const SEPARATOR = ': ';

const EFFECT_KIND_NAMES: Readonly<Record<EffectStaticInfo_Kind, EffectKind>> = {
  [EffectStaticInfo_Kind.STATIC]: 'static',
  [EffectStaticInfo_Kind.EXILE_LINK]: 'exileLink',
  [EffectStaticInfo_Kind.REPLACEMENT]: 'replacement',
  [EffectStaticInfo_Kind.TRIGGER]: 'trigger',
  [EffectStaticInfo_Kind.DELAYED_TRIGGER]: 'delayedTrigger',
  [EffectStaticInfo_Kind.EMBLEM]: 'emblem',
  [EffectStaticInfo_Kind.COMBAT_FOG]: 'combatFog',
  [EffectStaticInfo_Kind.GOAD]: 'goad',
  [EffectStaticInfo_Kind.END_STEP_DUTY]: 'endStepDuty',
};

/** Duration phrases, in match order: the first phrase found in a description wins. */
const DURATION_PHRASES: readonly (readonly [string, EffectDuration])[] = [
  ['until end of turn', 'endOfTurn'],
  ['until your next turn', 'nextTurn'],
  ['until the end of your next turn', 'nextTurn'],
  ['until end of combat', 'endOfCombat'],
];

/** Reads the duration a description names, case-insensitively; undefined for permanent effects. */
function parseDuration(description: string): EffectDuration | undefined {
  const text = description.toLowerCase();
  return DURATION_PHRASES.find(([phrase]) => text.includes(phrase))?.[1];
}

/** Reads duration from typed `END_STEP_DUTY` details, guarding proto2's default first enum value via `isFieldSet`. */
function durationFromDetail(detail: EffectStaticInfo): EffectDuration | undefined {
  if (
    detail.kind !== EffectStaticInfo_Kind.END_STEP_DUTY
    || !isFieldSet(detail, EffectStaticInfoSchema.field.dutyWhen)
  ) {
    return undefined;
  }
  switch (detail.dutyWhen) {
    case EffectStaticInfo_DutyWhen.WHEN_END_OF_COMBAT:
      return 'endOfCombat';
    case EffectStaticInfo_DutyWhen.WHEN_NEXT_END_STEP:
    case EffectStaticInfo_DutyWhen.WHEN_CLEANUP:
      return 'endOfTurn';
    default:
      return undefined;
  }
}

/** Kinds whose line starts with the affected creature ("Grizzly Bears: goaded (...)"), not with the card that caused it. */
const NAMES_SUBJECT: ReadonlySet<EffectStaticInfo_Kind> = new Set([EffectStaticInfo_Kind.GOAD, EffectStaticInfo_Kind.END_STEP_DUTY]);

/**
 * Splits a server effect line ("Source: description") using the card name in `detail` when it prefixes the line
 * (preserving colons inside card names like "Circle of Protection: Red"), or at its first ": " otherwise.
 * Never drops content, and falls back to `detail.cardText` only when the line itself has no description.
 */
export function parseEffectLine(line: string, detail?: EffectStaticInfo): EffectLine {
  const namesSubject = !!detail && NAMES_SUBJECT.has(detail.kind);
  const matchedPrefix = [namesSubject ? detail.subjectCardName : undefined, detail?.sourceCardName]
    .find((name) => name && line.startsWith(`${name}${SEPARATOR}`));
  const separator = matchedPrefix ? matchedPrefix.length : line.indexOf(SEPARATOR);
  const source = matchedPrefix ?? (separator === -1 ? line : line.slice(0, separator));
  const rawDescription = separator === -1 ? '' : line.slice(separator + SEPARATOR.length);
  const description = rawDescription || detail?.cardText || '';
  const emblem = detail
    ? detail.kind === EffectStaticInfo_Kind.EMBLEM
    : source.toLowerCase().startsWith('emblem');
  const effect: EffectLine = { source, description, emblem };
  if (detail) {
    effect.kind = EFFECT_KIND_NAMES[detail.kind];
    if (!emblem && !namesSubject && detail.sourceCardName && detail.sourceCardName !== source) {
      effect.lookupName = detail.sourceCardName;
    }
  }
  const duration = (detail ? durationFromDetail(detail) : undefined) ?? parseDuration(description);
  if (duration) {
    effect.duration = duration;
  }
  return effect;
}

/** Parses every line, pairing `details` index-for-index when lengths match and preserving order and count. */
export function parseEffectLines(
  lines: readonly string[],
  details?: readonly EffectStaticInfo[],
): EffectLine[] {
  const paired = details && details.length === lines.length ? details : undefined;
  return lines.map((line, index) => parseEffectLine(line, paired?.[index]));
}

/**
 * Merges the lines of one source into a single group, keeping first-appearance order and each
 * group's server order. Emblem groups come first: an emblem is not a card on the battlefield, so it
 * reads as its own block above the card effects.
 */
export function groupEffectLines(lines: readonly EffectLine[]): EffectGroup[] {
  const groups = new Map<string, EffectGroup>();
  for (const line of lines) {
    const key = `${line.emblem ? 'emblem' : 'card'}:${line.lookupName ?? line.source}`;
    const group = groups.get(key);
    if (group) {
      group.lines.push(line);
    } else {
      groups.set(key, {
        key,
        source: line.source,
        ...(line.lookupName ? { lookupName: line.lookupName } : {}),
        emblem: line.emblem,
        lines: [line],
      });
    }
  }
  const all = [...groups.values()];
  return [...all.filter((group) => group.emblem), ...all.filter((group) => !group.emblem)];
}
