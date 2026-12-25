import { useEffect, useState } from 'react';

export type ReleaseChannel = 'prod' | 'beta' | 'dev';

/** One of the build's most recent commits (#650), as prebuild.js reads it from git. */
export interface BuildCommit {
  sha: string;
  /** Committer time, ISO 8601 with a UTC offset (`YYYY-MM-DD` alone in older builds); null when unknown. */
  date: string | null;
  subject: string;
}

/**
 * What prebuild.js writes into public/version.json (served at /version.json). `version` is the semantic app version
 * (#552): `X.Y.Z` on prod, `X.Y.Z-beta.N` / `X.Y.Z-dev.N` between releases, null for local builds and branch
 * previews. `codename` is set on prod releases only.
 */
export interface BuildInfo {
  commit: string | null;
  version: string | null;
  channel: ReleaseChannel | null;
  codename: string | null;
  /** On prod: the stage release tag (`@autotrice/web@X.Y.Z-beta.N`) it was promoted from, whose notes it shows. */
  releaseTag: string | null;
  /** The build's last commits, newest first (#650); empty for builds without git history. */
  recentCommits: BuildCommit[];
}

export const RELEASES_URL = 'https://github.com/Autotrice/autotrice-web/releases';
const COMMITS_URL = 'https://github.com/Autotrice/autotrice-web/commit';

const CHANNELS: readonly string[] = ['prod', 'beta', 'dev'];
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

const MAX_RECENT_COMMITS = 20;
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2}))?$/;

export function parseRecentCommits(value: unknown): BuildCommit[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const commits: BuildCommit[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const raw = entry as Record<string, unknown>;
    const sha = text(raw.sha)?.toLowerCase() ?? null;
    const subject = text(raw.subject);
    const date = text(raw.date);
    if (sha && SHA_PATTERN.test(sha) && subject) {
      commits.push({ sha, subject, date: date && DATE_PATTERN.test(date) && !Number.isNaN(Date.parse(date)) ? date : null });
    }
    if (commits.length === MAX_RECENT_COMMITS) {
      break;
    }
  }
  return commits;
}

export function parseBuildInfo(json: unknown): BuildInfo | null {
  if (!json || typeof json !== 'object') {
    return null;
  }
  const raw = json as Record<string, unknown>;
  const channel = text(raw.channel);
  const info: BuildInfo = {
    commit: text(raw.commit),
    version: text(raw.version),
    channel: channel && CHANNELS.includes(channel) ? (channel as ReleaseChannel) : null,
    codename: text(raw.codename),
    releaseTag: text(raw.releaseTag),
    recentCommits: parseRecentCommits(raw.recentCommits),
  };
  return info.commit || info.version ? info : null;
}

/**
 * `v1.4.0 (Azurite)`, `v1.4.0-beta.12`, `v1.4.0-dev.37`; null without a version. With the flower the connected
 * server's release is named after, a named release shows both: `v1.4.0 (Azurite - Acacia)`.
 */
export function formatVersion(info: BuildInfo | null, serverCodename = ''): string | null {
  if (!info?.version) {
    return null;
  }
  const name = info.codename && serverCodename ? `${info.codename} - ${serverCodename}` : info.codename;
  return name ? `v${info.version} (${name})` : `v${info.version}`;
}

export function shortCommit(commit: string | null): string | null {
  return commit ? commit.slice(0, 7) : null;
}

/** The build as reports carry it: `v1.4.0-beta.12 (<commit>)`, or the bare commit when there is no version. */
export function describeBuild(info: BuildInfo | null): string | null {
  const version = formatVersion(info);
  if (version && info?.commit) {
    return `${version} (${info.commit})`;
  }
  return version ?? info?.commit ?? null;
}

/**
 * Release notes for a released build: on prod, the stage release it was promoted from (the `prod-X.Y.Z` tag carries
 * no notes); on beta, its own stage release. Dev and unversioned builds have no notes (the commit is linked apart).
 */
export function releaseNotesUrl(info: BuildInfo | null): string | null {
  const tagUrl = (tag: string) => `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`;
  if (info?.version && info.channel === 'prod') {
    return info.releaseTag ? tagUrl(info.releaseTag) : null;
  }
  if (info?.version && info.channel === 'beta') {
    return tagUrl(`@autotrice/web@${info.version}`);
  }
  return null;
}

export function commitUrl(commit: string): string {
  return `${COMMITS_URL}/${commit}`;
}

async function fetchBuildInfo(): Promise<BuildInfo | null> {
  const base = import.meta.env.BASE_URL;
  try {
    const r = await fetch(`${base}version.json`, { cache: 'no-cache' });
    if (r.ok) {
      const info = parseBuildInfo(await r.json());
      if (info) {
        return info;
      }
    }
  } catch {
    // Fall back to the commit-only version.txt (builds from before version.json).
  }
  try {
    const r = await fetch(`${base}version.txt`, { cache: 'no-cache' });
    const commit = r.ok ? (await r.text()).trim() : '';
    return commit ? { commit, version: null, channel: null, codename: null, releaseTag: null, recentCommits: [] } : null;
  } catch {
    return null;
  }
}

let cached: Promise<BuildInfo | null> | null = null;

/** Test hook: forget the fetched build info. */
export function resetBuildInfoCache(): void {
  cached = null;
}

/** The build's version and commit, fetched once per page load. Null until it resolves or when unavailable. */
export function useBuildInfo(): BuildInfo | null {
  const [info, setInfo] = useState<BuildInfo | null>(null);

  useEffect(() => {
    let live = true;
    cached ??= fetchBuildInfo();
    cached.then((value) => live && setInfo(value)).catch(() => live && setInfo(null));
    return () => {
      live = false;
    };
  }, []);

  return info;
}

/** The build as bug reports carry it (see describeBuild). */
export function useVersion(): string | null {
  return describeBuild(useBuildInfo());
}
