#!/usr/bin/env node
// App versioning from Conventional Commits (#552).
//
// The app's version is never committed. It is derived from the last `prod-X.Y.Z` tag and the conventional commits
// since it:
//   breaking change (`type!:` or a `BREAKING CHANGE:` footer) -> major
//   feat                                                     -> minor
//   fix, perf                                                -> patch
//   anything else                                            -> no new prod version
// Builds between prod releases are pre-releases of the next version: `X.Y.Z-beta.N` (main) or `X.Y.Z-dev.N`
// (develop), N = commits since the last prod tag. With only non-releasing commits the pre-release line sits on the
// next patch, so it still sorts after the last prod release, and Promote refuses it.
//
// Usage:
//   node scripts/release/semver.mjs version [--channel prod|beta|dev] [--ref HEAD] [--json]
//   node scripts/release/semver.mjs check-title "<PR title>"
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RELEASE_TYPES = { feat: 'minor', fix: 'patch', perf: 'patch' };
export const OTHER_TYPES = ['docs', 'test', 'ci', 'chore', 'build', 'style', 'refactor', 'revert'];
export const TYPES = [...Object.keys(RELEASE_TYPES), ...OTHER_TYPES];
const LEVELS = ['none', 'patch', 'minor', 'major'];

// type(scope)!: summary. Scope is optional, `!` marks a breaking change.
const HEADER_RE = /^(?<type>[a-z]+)(?:\((?<scope>[^()\s][^()]*)\))?(?<breaking>!)?: (?<summary>\S.*)$/;
const BREAKING_FOOTER_RE = /^BREAKING[ -]CHANGE: /m;

/** Parse a commit subject (or PR title). Returns null when it is not a conventional header. */
export function parseHeader(subject) {
  const m = HEADER_RE.exec(subject.trim());
  if (!m || !TYPES.includes(m.groups.type)) {
    return null;
  }
  return { type: m.groups.type, scope: m.groups.scope ?? null, breaking: !!m.groups.breaking, summary: m.groups.summary };
}

/** The bump one commit message asks for: 'major' | 'minor' | 'patch' | 'none'. Non-conforming commits are 'none'. */
export function commitLevel(message) {
  const [subject, ...rest] = message.split('\n');
  const header = parseHeader(subject);
  if (!header) {
    return 'none';
  }
  if (header.breaking || BREAKING_FOOTER_RE.test(rest.join('\n'))) {
    return 'major';
  }
  return RELEASE_TYPES[header.type] ?? 'none';
}

export function highestLevel(messages) {
  return messages.reduce((acc, msg) => {
    const level = commitLevel(msg);
    return LEVELS.indexOf(level) > LEVELS.indexOf(acc) ? level : acc;
  }, 'none');
}

export function parseVersion(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) {
    throw new Error(`Not an X.Y.Z version: ${version}`);
  }
  return m.slice(1).map(Number);
}

export function bump(version, level) {
  const [major, minor, patch] = parseVersion(version);
  switch (level) {
    case 'major': return `${major + 1}.0.0`;
    case 'minor': return `${major}.${minor + 1}.0`;
    case 'patch': return `${major}.${minor}.${patch + 1}`;
    case 'none': return version;
    default: throw new Error(`Unknown level: ${level}`);
  }
}

export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

/**
 * The version for a build.
 * @param {object} input
 * @param {string} input.lastProd  last prod version, X.Y.Z
 * @param {string[]} input.messages full commit messages since the last prod tag (all parents, not first-parent)
 * @param {'prod'|'beta'|'dev'} input.channel
 * @returns {{version: string|null, next: string, level: string, count: number, lastProd: string}}
 *   `version` is null on the prod channel when no commit asks for a release.
 */
export function computeVersion({ lastProd, messages, channel }) {
  const level = highestLevel(messages);
  const count = messages.length;
  const next = bump(lastProd, level === 'none' ? 'patch' : level);
  let version;
  if (channel === 'prod') {
    version = level === 'none' ? null : next;
  } else if (channel === 'beta' || channel === 'dev') {
    version = `${next}-${channel}.${count}`;
  } else {
    throw new Error(`Unknown channel: ${channel}`);
  }
  return { version, next, level, count, lastProd };
}

/** Why a PR title would be rejected, or null when it is fine. */
export function titleProblem(title) {
  if (parseHeader(title)) {
    return null;
  }
  const m = /^([a-zA-Z]+)(\([^)]*\))?!?:/.exec(title.trim());
  if (m && !TYPES.includes(m[1])) {
    return `"${m[1]}" is not a commit type. Use one of: ${TYPES.join(', ')}.`;
  }
  return `The title must look like "type(scope): summary" (scope optional, "!" after it for a breaking change), with type one of: ${TYPES.join(', ')}.`;
}

// ---- git -------------------------------------------------------------------------------------------------------

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const PROD_TAG_RE = /^prod-(\d+\.\d+\.\d+)$/;

/** The highest `prod-X.Y.Z` tag that is an ancestor of ref, or null. */
export function lastProdTag(ref = 'HEAD') {
  const tags = git(['tag', '--merged', ref, '--list', 'prod-*'])
    .split('\n')
    .map(t => t.trim())
    .filter(t => PROD_TAG_RE.test(t))
    .sort((a, b) => compareVersions(a.slice(5), b.slice(5)));
  return tags.at(-1) ?? null;
}

/** Full messages of every commit reachable from ref and not from `since` (all parents). */
export function messagesSince(since, ref = 'HEAD') {
  const range = since ? [`${since}..${ref}`] : [ref];
  return git(['log', '--format=%B%x00', ...range])
    .split('\0')
    .map(m => m.trim())
    .filter(Boolean);
}

function seedVersion() {
  const pkg = new URL('../../packages/webatrice/package.json', import.meta.url);
  return JSON.parse(readFileSync(pkg, 'utf8')).version;
}

export function versionFromGit({ channel, ref = 'HEAD' }) {
  const tag = lastProdTag(ref);
  const lastProd = tag ? tag.slice(5) : seedVersion();
  return { ...computeVersion({ lastProd, messages: messagesSince(tag, ref), channel }), tag };
}

// ---- CLI -------------------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { channel: 'prod', ref: 'HEAD', json: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--channel') opts.channel = argv[++i];
    else if (a === '--ref') opts.ref = argv[++i];
    else if (a === '--json') opts.json = true;
    else rest.push(a);
  }
  return { opts, rest };
}

function main(argv) {
  const [command, ...args] = argv;
  const { opts, rest } = parseArgs(args);
  if (command === 'version') {
    const result = versionFromGit(opts);
    if (opts.json) {
      console.log(JSON.stringify(result));
    } else if (result.version) {
      console.log(result.version);
    } else {
      console.error(`No feat, fix, perf or breaking commit since ${result.tag ?? 'the start'}; nothing to release.`);
      return 3;
    }
    return 0;
  }
  if (command === 'check-title') {
    const title = rest.join(' ');
    const problem = titleProblem(title);
    if (problem) {
      console.error(`PR title "${title}" is not a Conventional Commit. ${problem} See docs/releasing.md.`);
      return 1;
    }
    console.log(`PR title OK (${commitLevel(title)} release).`);
    return 0;
  }
  console.error('Usage: semver.mjs version [--channel prod|beta|dev] [--ref REF] [--json] | check-title "<title>"');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
