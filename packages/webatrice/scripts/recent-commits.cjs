// Autotrice/autotrice-web#650: the last few commits of the build, written into version.json by prebuild.js so the
// client can show what changed without asking GitHub at runtime.
const { execFile } = require('node:child_process');

const RECENT_COMMIT_COUNT = 10;
const MAX_SUBJECT_LENGTH = 200;
const FIELD = '\x1f';
const RECORD = '\x1e';
const SHA_PATTERN = /^[0-9a-f]{40}$/;

/** `git log` arguments printing sha, committer date and subject, one record per commit. */
function gitLogArgs(count = RECENT_COMMIT_COUNT) {
  return ['log', `-n${count}`, `--format=%H${FIELD}%cs${FIELD}%s${RECORD}`];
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

/**
 * The build's most recent commits, newest first. A shallow clone yields only the commits it has; a build without
 * git metadata (a source tarball, no git binary) yields an empty list instead of failing the build.
 */
function getRecentCommits({ cwd, count = RECENT_COMMIT_COUNT, run = execFile } = {}) {
  return new Promise((resolve) => {
    try {
      run('git', gitLogArgs(count), { cwd, timeout: 10_000 }, (error, stdout) => {
        resolve(error ? [] : parseGitLog(stdout));
      });
    } catch {
      resolve([]);
    }
  });
}

module.exports = { RECENT_COMMIT_COUNT, gitLogArgs, getRecentCommits, parseGitLog };
