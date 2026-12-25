import { renderHook, waitFor } from '@testing-library/react';

import {
  describeBuild,
  formatVersion,
  parseBuildInfo,
  parseRecentCommits,
  releaseNotesUrl,
  resetBuildInfoCache,
  useBuildInfo,
  useVersion,
  type BuildInfo,
} from './useVersion';

const SHA = 'adfdc6a5d46f6f967474408318511f2ef5fb0664';
const info = (patch: Partial<BuildInfo>): BuildInfo => ({
  commit: SHA, version: null, channel: null, codename: null, releaseTag: null, recentCommits: [], ...patch,
});

describe('build info formatting', () => {
  test('formats prod with its codename, pre-releases without', () => {
    expect(formatVersion(info({ version: '1.4.0', channel: 'prod', codename: 'Azurite' }))).toBe('v1.4.0 (Azurite)');
    expect(formatVersion(info({ version: '1.4.0-beta.12', channel: 'beta' }))).toBe('v1.4.0-beta.12');
    expect(formatVersion(info({ version: '1.4.0-dev.37', channel: 'dev' }))).toBe('v1.4.0-dev.37');
    expect(formatVersion(info({}))).toBeNull();
    expect(formatVersion(null)).toBeNull();
  });

  test('describes the build for reports', () => {
    expect(describeBuild(info({ version: '1.4.0-beta.12', channel: 'beta' }))).toBe(`v1.4.0-beta.12 (${SHA})`);
    expect(describeBuild(info({}))).toBe(SHA);
    expect(describeBuild(null)).toBeNull();
  });

  test('links release notes by channel', () => {
    expect(releaseNotesUrl(info({ version: '1.4.0', channel: 'prod', releaseTag: '@autotrice/web@1.4.0-beta.12' })))
      .toBe('https://github.com/Autotrice/autotrice-web/releases/tag/%40autotrice%2Fweb%401.4.0-beta.12');
    expect(releaseNotesUrl(info({ version: '1.4.0', channel: 'prod' }))).toBeNull();
    expect(releaseNotesUrl(info({ version: '1.4.0-beta.12', channel: 'beta' })))
      .toBe('https://github.com/Autotrice/autotrice-web/releases/tag/%40autotrice%2Fweb%401.4.0-beta.12');
    expect(releaseNotesUrl(info({ version: '1.4.0-dev.3', channel: 'dev' }))).toBeNull();
    expect(releaseNotesUrl(info({ version: '1.4.0' }))).toBeNull();
  });

  test('parses version.json defensively', () => {
    expect(parseBuildInfo({
      commit: SHA, version: '1.4.0', channel: 'prod', codename: 'Azurite', releaseTag: '@autotrice/web@1.4.0-beta.12',
    })).toEqual(info({ version: '1.4.0', channel: 'prod', codename: 'Azurite', releaseTag: '@autotrice/web@1.4.0-beta.12' }));
    expect(parseBuildInfo({ commit: SHA, version: null, channel: 'weird', codename: '' })).toEqual(info({}));
    expect(parseBuildInfo({})).toBeNull();
    expect(parseBuildInfo('nope')).toBeNull();
  });

  test('parses the recent commits (#650) defensively', () => {
    const other = 'B'.repeat(40);
    expect(parseBuildInfo({
      commit: SHA,
      recentCommits: [
        { sha: SHA, date: '2026-12-21T10:29:00-06:00', subject: 'feat: one' },
        { sha: other, date: 'yesterday', subject: ' fix: two ' },
        { sha: SHA, date: '2026-12-20', subject: 'feat: date only' },
        { sha: SHA, date: '2026-13-45T10:29:00Z', subject: 'fix: no such day' },
        { sha: 'abc', subject: 'short sha' },
        { sha: SHA, subject: '' },
        null,
        'junk',
      ],
    })?.recentCommits).toEqual([
      { sha: SHA, date: '2026-12-21T10:29:00-06:00', subject: 'feat: one' },
      { sha: 'b'.repeat(40), date: null, subject: 'fix: two' },
      { sha: SHA, date: '2026-12-20', subject: 'feat: date only' },
      { sha: SHA, date: null, subject: 'fix: no such day' },
    ]);
    expect(parseBuildInfo({ commit: SHA })?.recentCommits).toEqual([]);
    expect(parseRecentCommits({ sha: SHA })).toEqual([]);
    const many = Array.from({ length: 50 }, () => ({ sha: SHA, subject: 'x' }));
    expect(parseRecentCommits(many)).toHaveLength(20);
  });
});

describe('useBuildInfo', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    resetBuildInfoCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('reads version.json', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ commit: SHA, version: '1.4.0-beta.2', channel: 'beta' })));
    const { result } = renderHook(() => useBuildInfo());
    await waitFor(() => expect(result.current?.version).toBe('1.4.0-beta.2'));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/version\.json$/), { cache: 'no-cache' });
  });

  test('falls back to version.txt', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response(`${SHA}\n`));
    const { result } = renderHook(() => useVersion());
    await waitFor(() => expect(result.current).toBe(SHA));
  });

  test('fetches once per page load', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ commit: SHA })));
    const first = renderHook(() => useBuildInfo());
    await waitFor(() => expect(first.result.current?.commit).toBe(SHA));
    const second = renderHook(() => useBuildInfo());
    await waitFor(() => expect(second.result.current?.commit).toBe(SHA));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
