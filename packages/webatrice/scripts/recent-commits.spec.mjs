// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import recentCommits from './recent-commits.cjs';

const { getRecentCommits, gitLogArgs, parseGitLog } = recentCommits;

const inGitCheckout = (() => {
  try {
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: import.meta.dirname, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

describe('recent commits (#650)', () => {
  it('parses git log records, newest first', () => {
    const stdout = `${SHA_A}\x1f2026-12-21\x1ffeat: one\x1e\n${SHA_B}\x1f2026-12-20\x1ffix: two\x1e\n`;
    expect(parseGitLog(stdout)).toEqual([
      { sha: SHA_A, date: '2026-12-21', subject: 'feat: one' },
      { sha: SHA_B, date: '2026-12-20', subject: 'fix: two' },
    ]);
  });

  it('drops malformed records and caps long subjects', () => {
    const long = 'x'.repeat(500);
    const stdout = `nope\x1f2026-12-21\x1fbad sha\x1e${SHA_A}\x1f\x1f\x1e${SHA_B}\x1f\x1f${long}\x1e`;
    expect(parseGitLog(stdout)).toEqual([{ sha: SHA_B, date: null, subject: 'x'.repeat(200) }]);
    expect(parseGitLog('')).toEqual([]);
    expect(parseGitLog(undefined)).toEqual([]);
  });

  it('asks git for the requested number of commits', () => {
    expect(gitLogArgs(3)).toEqual(['log', '-n3', '--format=%H\x1f%cs\x1f%s\x1e']);
  });

  it('yields an empty list when git fails or is missing', async () => {
    const failing = (_cmd, _args, _opts, cb) => cb(new Error('not a git repository'), '');
    await expect(getRecentCommits({ run: failing })).resolves.toEqual([]);
    const throwing = () => {
      throw new Error('spawn git ENOENT');
    };
    await expect(getRecentCommits({ run: throwing })).resolves.toEqual([]);
  });

  it('yields an empty list outside a git checkout', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'recent-commits-'));
    try {
      await expect(getRecentCommits({ cwd: dir })).resolves.toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!inGitCheckout)('reads this checkout', async () => {
    const commits = await getRecentCommits({ cwd: import.meta.dirname, count: 2 });
    expect(commits.length).toBeGreaterThanOrEqual(1);
    expect(commits.length).toBeLessThanOrEqual(2);
    expect(commits[0].sha).toMatch(/^[0-9a-f]{40}$/);
  });
});
