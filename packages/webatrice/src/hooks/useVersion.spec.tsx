import { renderHook, waitFor } from '@testing-library/react';

import {
  describeBuild,
  formatVersion,
  parseBuildInfo,
  releaseNotesUrl,
  resetBuildInfoCache,
  useBuildInfo,
  useVersion,
  type BuildInfo,
} from './useVersion';

const SHA = 'adfdc6a5d46f6f967474408318511f2ef5fb0664';
const info = (patch: Partial<BuildInfo>): BuildInfo => ({ commit: SHA, version: null, channel: null, codename: null, ...patch });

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
    expect(releaseNotesUrl(info({ version: '1.4.0', channel: 'prod' })))
      .toBe('https://github.com/Autotrice/autotrice-web/releases/tag/prod-1.4.0');
    expect(releaseNotesUrl(info({ version: '1.4.0-beta.12', channel: 'beta' })))
      .toBe('https://github.com/Autotrice/autotrice-web/releases/tag/%40autotrice%2Fweb%401.4.0-beta.12');
    expect(releaseNotesUrl(info({ version: '1.4.0-dev.3', channel: 'dev' })))
      .toBe(`https://github.com/Autotrice/autotrice-web/commit/${SHA}`);
  });

  test('parses version.json defensively', () => {
    expect(parseBuildInfo({ commit: SHA, version: '1.4.0', channel: 'prod', codename: 'Azurite' }))
      .toEqual(info({ version: '1.4.0', channel: 'prod', codename: 'Azurite' }));
    expect(parseBuildInfo({ commit: SHA, version: null, channel: 'weird', codename: '' })).toEqual(info({}));
    expect(parseBuildInfo({})).toBeNull();
    expect(parseBuildInfo('nope')).toBeNull();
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
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/version\.json$/));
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
