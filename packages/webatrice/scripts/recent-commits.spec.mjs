// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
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
    const stdout = `${SHA_A}\x1f2026-12-21T10:29:00-06:00\x1ffeat: one\x1e\n${SHA_B}\x1f2026-12-20T23:05:00+00:00\x1ffix: two\x1e\n`;
    expect(parseGitLog(stdout)).toEqual([
      { sha: SHA_A, date: '2026-12-21T10:29:00-06:00', subject: 'feat: one' },
      { sha: SHA_B, date: '2026-12-20T23:05:00+00:00', subject: 'fix: two' },
    ]);
  });

  it('drops malformed records and caps long subjects', () => {
    const long = 'x'.repeat(500);
    const stdout = `nope\x1f2026-12-21T10:29:00-06:00\x1fbad sha\x1e${SHA_A}\x1f\x1f\x1e${SHA_B}\x1f\x1f${long}\x1e`;
    expect(parseGitLog(stdout)).toEqual([{ sha: SHA_B, date: null, subject: 'x'.repeat(200) }]);
    expect(parseGitLog('')).toEqual([]);
    expect(parseGitLog(undefined)).toEqual([]);
  });

  it('asks git for the requested number of commits', () => {
    expect(gitLogArgs(3)).toEqual(['log', '-n3', '--format=%H\x1f%cI\x1f%s\x1e']);
  });

  it('yields an empty list when git fails or is missing', async () => {
    const failing = (_cmd, _args, _opts, cb) => cb(new Error('not a git repository'), '');
    await expect(getRecentCommits({ run: failing, env: {} })).resolves.toEqual([]);
    const throwing = () => {
      throw new Error('spawn git ENOENT');
    };
    await expect(getRecentCommits({ run: throwing, env: {} })).resolves.toEqual([]);
  });

  it('deepens a shallow Pages clone before reading the log', async () => {
    const calls = [];
    const run = (_cmd, args, _opts, cb) => {
      calls.push(args.join(' '));
      if (args[0] === 'rev-parse') {
        cb(null, 'true\n');
      } else if (args[0] === 'fetch') {
        cb(null, '');
      } else {
        cb(null, `${SHA_A}\x1f2026-12-21T10:29:00-06:00\x1ffeat: one\x1e`);
      }
    };
    await expect(getRecentCommits({ run, count: 5, env: { CF_PAGES: '1' } })).resolves.toHaveLength(1);
    expect(calls).toEqual([
      'rev-parse --is-shallow-repository',
      'fetch --quiet --no-tags --deepen=5 origin',
      gitLogArgs(5).join(' '),
    ]);
  });

  it('still lists the commits it has when deepening fails, and leaves other builds alone', async () => {
    const calls = [];
    const run = (_cmd, args, _opts, cb) => {
      calls.push(args[0]);
      if (args[0] === 'rev-parse') {
        cb(null, 'true\n');
      } else if (args[0] === 'fetch') {
        cb(new Error('no network'), '');
      } else {
        cb(null, `${SHA_A}\x1f2026-12-21T10:29:00-06:00\x1ffeat: one\x1e`);
      }
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(getRecentCommits({ run, env: { CF_PAGES: '1' } })).resolves.toHaveLength(1);
      expect(calls).toEqual(['rev-parse', 'fetch', 'log']);
    } finally {
      warn.mockRestore();
    }
    calls.length = 0;
    await getRecentCommits({ run, env: {} });
    expect(calls).toEqual(['log']);
  });

  it('yields an empty list outside a git checkout', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'recent-commits-'));
    try {
      await expect(getRecentCommits({ cwd: dir, env: {} })).resolves.toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!inGitCheckout)('reads this checkout', async () => {
    const commits = await getRecentCommits({ cwd: import.meta.dirname, count: 2, env: {} });
    expect(commits.length).toBeGreaterThanOrEqual(1);
    expect(commits.length).toBeLessThanOrEqual(2);
    expect(commits[0].sha).toMatch(/^[0-9a-f]{40}$/);
    expect(commits[0].date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/);
  });
});
