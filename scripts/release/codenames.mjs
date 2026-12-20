#!/usr/bin/env node
// Mineral codenames for prod releases (#552).
//
// Every prod release `X.Y.Z` gets a codename, shown as `v1.4.0 (Azurite)`: a mineral from MINERALS that no earlier
// release used. The used names live in docs/release-codenames.md (version, codename, date). Each prod tag's
// annotation also carries `Codename: <name>`, so a name is never reused even before its registry row is merged.
//
// Usage:
//   node scripts/release/codenames.mjs pick [<codename>] [--used <name>]...   validated name, or the next unused one
//                                                                            (also skips every prod-* tag's codename)
//   node scripts/release/codenames.mjs from-tag <tag>                        the codename in a tag's annotation, or ''
//   node scripts/release/codenames.mjs record <version> <codename> <date>    append a row to the registry
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The minerals a release may be named after, picked in this order. Append freely (a new name is used after the ones
 * above it); never remove or reorder a name that a release used.
 */
export const MINERALS = [
  'Agate', 'Alexandrite', 'Amazonite', 'Amethyst', 'Andalusite', 'Apatite', 'Aquamarine', 'Aragonite', 'Azurite',
  'Barite', 'Benitoite', 'Beryl', 'Bismuthinite', 'Bornite', 'Calcite', 'Carnelian', 'Celestine', 'Cerussite',
  'Chalcedony', 'Charoite', 'Chrysoberyl', 'Chrysocolla', 'Cinnabar', 'Citrine', 'Corundum', 'Covellite', 'Cuprite',
  'Diopside', 'Dioptase', 'Dolomite', 'Epidote', 'Feldspar', 'Fluorite', 'Galena', 'Garnet', 'Goethite', 'Gypsum',
  'Halite', 'Hematite', 'Hemimorphite', 'Iolite', 'Jadeite', 'Jasper', 'Kunzite', 'Kyanite', 'Labradorite',
  'Lazurite', 'Lepidolite', 'Magnetite', 'Malachite', 'Marcasite', 'Moonstone', 'Morganite', 'Obsidian', 'Olivine',
  'Onyx', 'Opal', 'Orthoclase', 'Peridot', 'Prehnite', 'Pyrite', 'Quartz', 'Realgar', 'Rhodochrosite', 'Rhodonite',
  'Rutile', 'Sapphire', 'Scheelite', 'Selenite', 'Serpentine', 'Smithsonite', 'Sodalite', 'Spessartine', 'Sphalerite',
  'Spinel', 'Staurolite', 'Sugilite', 'Sunstone', 'Talc', 'Tanzanite', 'Topaz', 'Tourmaline', 'Turquoise',
  'Unakite', 'Vanadinite', 'Variscite', 'Vesuvianite', 'Wavellite', 'Willemite', 'Wulfenite', 'Zincite', 'Zircon',
  'Zoisite',
];

export const REGISTRY = fileURLToPath(new URL('../../docs/release-codenames.md', import.meta.url));

const normalize = (name) => name.trim().toLowerCase();

/** Rows of the registry table: `| 1.4.0 | Azurite | 2027-01-02 |`. The codename cell may be `-` (no codename). */
export function parseRegistry(markdown) {
  const rows = [];
  for (const line of markdown.split('\n')) {
    const m = /^\|\s*(\d+\.\d+\.\d+)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*$/.exec(line);
    if (m) {
      rows.push({ version: m[1], codename: m[2] === '-' ? '' : m[2], date: m[3] });
    }
  }
  return rows;
}

/** The mineral as listed (canonical case), or null when it isn't on the list. */
export function canonicalMineral(name) {
  return MINERALS.find((m) => normalize(m) === normalize(name)) ?? null;
}

/**
 * Validates a requested codename, or suggests the first unused mineral in list order when none is given.
 * @returns {{codename: string} | {error: string}}
 */
export function pickCodename(requested, used) {
  const taken = new Set(used.filter(Boolean).map(normalize));
  if (requested && requested.trim()) {
    const mineral = canonicalMineral(requested);
    if (!mineral) {
      return { error: `"${requested.trim()}" is not on the mineral list in scripts/release/codenames.mjs.` };
    }
    if (taken.has(normalize(mineral))) {
      return { error: `${mineral} was already used by an earlier release (docs/release-codenames.md).` };
    }
    return { codename: mineral };
  }
  const next = MINERALS.find((m) => !taken.has(normalize(m)));
  return next ? { codename: next } : { error: 'Every mineral on the list is used: add more to scripts/release/codenames.mjs.' };
}

/** The registry with one row appended to its table. Refuses a version or codename that is already there. */
export function appendRow(markdown, { version, codename, date }) {
  const rows = parseRegistry(markdown);
  if (rows.some((r) => r.version === version)) {
    throw new Error(`${version} is already in the registry`);
  }
  if (rows.some((r) => r.codename && normalize(r.codename) === normalize(codename))) {
    throw new Error(`${codename} is already in the registry`);
  }
  const lines = markdown.replace(/\n+$/, '').split('\n');
  let last = -1;
  lines.forEach((line, i) => {
    if (/^\|/.test(line)) {
      last = i;
    }
  });
  if (last < 0) {
    throw new Error('No table in the registry');
  }
  lines.splice(last + 1, 0, `| ${version} | ${codename} | ${date} |`);
  return `${lines.join('\n')}\n`;
}

/** `Codename: Azurite` from a prod tag's annotation, or ''. */
export function codenameFromTagMessage(message) {
  return /^Codename:\s*(\S.*?)\s*$/m.exec(message ?? '')?.[1] ?? '';
}

/**
 * The codename of a tag given `git for-each-ref --format='%(objecttype) %(contents)'` output: only an annotated tag
 * carries one. A lightweight tag's contents are its commit's message, which must not be read as a codename.
 */
export function codenameFromRef(refOutput) {
  const text = refOutput ?? '';
  return text.startsWith('tag ') ? codenameFromTagMessage(text.slice(4)) : '';
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/** The codename on one tag, or '' (lightweight or unannotated tag, or no such tag). */
export function codenameOfTag(tag) {
  try {
    return codenameFromRef(git(['for-each-ref', `refs/tags/${tag}`, '--format=%(objecttype) %(contents)']));
  } catch {
    return '';
  }
}

/** Codenames on every `prod-*` tag. */
function prodTagCodenames() {
  let tags = [];
  try {
    tags = git(['tag', '-l', 'prod-*']).split('\n').filter(Boolean);
  } catch {
    return [];
  }
  return tags.map(codenameOfTag).filter(Boolean);
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === 'pick') {
    const used = [...parseRegistry(readFileSync(REGISTRY, 'utf8')).map((r) => r.codename), ...prodTagCodenames()];
    let requested = '';
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--used') used.push(args[++i] ?? '');
      else requested = args[i];
    }
    const result = pickCodename(requested, used);
    if ('error' in result) {
      console.error(result.error);
      return 1;
    }
    console.log(result.codename);
    return 0;
  }
  if (command === 'from-tag') {
    if (!args[0]) {
      console.error('Usage: codenames.mjs from-tag <tag>');
      return 2;
    }
    console.log(codenameOfTag(args[0]));
    return 0;
  }
  if (command === 'record') {
    const [version, codename, date] = args;
    if (!version || !codename || !date) {
      console.error('Usage: codenames.mjs record <version> <codename> <date>');
      return 2;
    }
    writeFileSync(REGISTRY, appendRow(readFileSync(REGISTRY, 'utf8'), { version, codename, date }));
    return 0;
  }
  console.error('Usage: codenames.mjs pick [<codename>] [--used <name>]... | from-tag <tag> | record <version> <codename> <date>');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
