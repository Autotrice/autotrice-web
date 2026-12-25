// Autotrice/autotrice-web#650: the last few commits of the build, written into version.json by prebuild.js so the
// client can show what changed without asking GitHub at runtime.
const { execFile } = require('node:child_process');

const RECENT_COMMIT_COUNT = 10;
const MAX_SUBJECT_LENGTH = 200;
const FIELD = '\x1f';
const RECORD = '\x1e';
const SHA_PATTERN = /^[0-9a-f]{40}$/;

/** `git log` arguments printing sha, committer time (ISO 8601 with its UTC offset) and subject, one record per commit. */
function gitLogArgs(count = RECENT_COMMIT_COUNT) {
  return ['log', `-n${count}`, `--format=%H${FIELD}%cI${FIELD}%s${RECORD}`];
}

/** Parses gitLogArgs output into `{ sha, date, subject }` records, dropping anything malformed. */
function parseGitLog(stdout) {
  return String(stdout ?? '')
    .split(RECORD)
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha = '', date = '', ...rest] = record.split(FIELD);
      const subject = rest.join(FIELD).trim();
      return { sha: sha.trim(), date: date.trim() || null, subject: subject.slice(0, MAX_SUBJECT_LENGTH) };
    })
    .filter((commit) => SHA_PATTERN.test(commit.sha) && commit.subject);
}

function git(run, args, cwd, timeout) {
  return new Promise((resolve) => {
    try {
      // Never wait on a credential prompt: fail at once and carry on.
      const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
      run('git', args, { cwd, timeout, env }, (error, stdout) => resolve(error ? null : String(stdout)));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Cloudflare Pages checks out a depth-1 clone, which would list only the build commit. There (CF_PAGES set), deepen
 * the clone just enough to list `count` commits; on any failure the build carries on with what it has.
 */
async function deepenShallowClone({ cwd, count, run, env }) {
  if (!env.CF_PAGES) {
    return;
  }
  const shallow = await git(run, ['rev-parse', '--is-shallow-repository'], cwd, 10_000);
  if (shallow?.trim() !== 'true') {
    return;
  }
  if ((await git(run, ['fetch', '--quiet', '--no-tags', `--deepen=${count}`, 'origin'], cwd, 60_000)) === null) {
    console.warn('prebuild: could not deepen the shallow clone; listing the commits it has');
  }
}

/**
 * The build's most recent commits, newest first. A shallow clone (other than on Pages) yields only the commits it has;
 * a build without git metadata (a source tarball, no git binary) yields an empty list instead of failing the build.
 */
async function getRecentCommits({ cwd, count = RECENT_COMMIT_COUNT, run = execFile, env = process.env } = {}) {
  await deepenShallowClone({ cwd, count, run, env });
  const stdout = await git(run, gitLogArgs(count), cwd, 10_000);
  return stdout === null ? [] : parseGitLog(stdout);
}

module.exports = { RECENT_COMMIT_COUNT, gitLogArgs, getRecentCommits, parseGitLog };
