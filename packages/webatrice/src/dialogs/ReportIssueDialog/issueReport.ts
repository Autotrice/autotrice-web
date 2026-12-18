export type IssueKind = 'bug' | 'feature' | 'card-effects';

export const ISSUE_KINDS: readonly IssueKind[] = ['bug', 'feature', 'card-effects'];

export const DEFAULT_ISSUE_REPO_URL = 'https://github.com/Autotrice/autotrice-web/issues/new';

export const MAX_GAME_LOG_LINES = 15;
export const MAX_DEBUG_LOG_LINES = 25;
export const MAX_ISSUE_URL_LENGTH = 6000;

export const ISSUE_KIND_LABELS: Record<IssueKind, readonly string[]> = {
  bug: ['bug'],
  feature: ['enhancement'],
  'card-effects': ['bug'],
};

export interface IssueGameContext {
  started: boolean;
  playerCount: number;
  maxPlayers: number;
  commanderRules: boolean;
  automateCardEffects: boolean;
  role: 'player' | 'spectator' | 'judge';
  replay: boolean;
}

export interface IssueEnvironmentContext {
  version: string | null;
  route: string;
  serverName: string | null;
  viewport: string;
  userAgent: string;
  game?: IssueGameContext;
}

export interface BuildIssueBodyParams {
  kind: IssueKind;
  description: string;
  environment?: IssueEnvironmentContext;
  gameLogLines?: readonly string[];
  debugLogLines?: readonly string[];
}

export function resolveIssueRepoUrl(configured?: string): string {
  const trimmed = configured?.trim();
  if (trimmed && /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_ISSUE_REPO_URL;
}

/** Strips numeric ids from game/room/deck routes so URLs stay clean and anonymous. */
export function sanitizeRouteForIssue(pathname: string): string {
  return pathname
    .replace(/^\/game\/\d+/, '/game/:id')
    .replace(/^\/room\/\d+/, '/room/:id')
    .replace(/^\/deck\/\d+/, '/deck/:id')
    .replace(/^\/player\/[^/]+/, '/player/:name');
}

export function buildIssueMarkdown({
  kind,
  description,
  environment,
  gameLogLines,
  debugLogLines,
}: BuildIssueBodyParams): string {
  const sections: string[] = [];
  const heading = kind === 'feature' ? '## Suggestion' : '## Description';
  const trimmedDescription = description.trim();
  sections.push(`${heading}\n\n${trimmedDescription || '_Describe what happened and what you expected._'}`);

  if (environment) {
    const rows: string[] = [
      `- **App version:** ${environment.version || 'unknown'}`,
      `- **Screen:** \`${sanitizeRouteForIssue(environment.route)}\``,
    ];
    if (environment.serverName) {
      rows.push(`- **Server:** ${environment.serverName}`);
    }
    if (environment.viewport) {
      rows.push(`- **Viewport:** ${environment.viewport}`);
    }
    if (environment.userAgent) {
      rows.push(`- **Browser:** ${environment.userAgent}`);
    }
    if (environment.game) {
      const g = environment.game;
      const flags = [
        g.commanderRules ? 'Commander rules' : null,
        g.automateCardEffects ? 'Automate card effects' : null,
        g.replay ? 'Replay' : null,
      ].filter(Boolean);
      rows.push(
        `- **Game:** ${g.started ? 'in progress' : 'lobby'} (${g.playerCount}/${g.maxPlayers} seats, role: ${g.role}`
        + `${flags.length > 0 ? `, flags: ${flags.join(', ')}` : ''})`,
      );
    }
    sections.push(`## Context\n\n${rows.join('\n')}`);
  }

  if (gameLogLines && gameLogLines.length > 0) {
    const tail = gameLogLines.slice(-MAX_GAME_LOG_LINES);
    sections.push(`## Recent game log\n\n\`\`\`text\n${tail.join('\n')}\n\`\`\``);
  }

  if (debugLogLines && debugLogLines.length > 0) {
    const tail = debugLogLines.slice(-MAX_DEBUG_LOG_LINES);
    sections.push(`## Recent debug log\n\n\`\`\`text\n${tail.join('\n')}\n\`\`\``);
  }

  return sections.join('\n\n');
}

export interface BuildGitHubIssueUrlParams {
  baseUrl?: string;
  title: string;
  body: string;
  labels?: readonly string[];
}

const TRUNCATION_NOTE = '\n\n_(Truncated for URL length — use "Copy report" in Webatrice to paste the full details.)_';

export function buildGitHubIssueUrl({
  baseUrl,
  title,
  body,
  labels,
}: BuildGitHubIssueUrlParams): { url: string; truncated: boolean } {
  const resolvedBase = resolveIssueRepoUrl(baseUrl);
  const encode = (candidateBody: string) => {
    const target = new URL(resolvedBase);
    if (title.trim()) {
      target.searchParams.set('title', title.trim());
    }
    if (labels && labels.length > 0) {
      target.searchParams.set('labels', labels.join(','));
    }
    if (candidateBody) {
      target.searchParams.set('body', candidateBody);
    }
    return target.toString();
  };

  const fullUrl = encode(body);
  if (fullUrl.length <= MAX_ISSUE_URL_LENGTH) {
    return { url: fullUrl, truncated: false };
  }

  // Binary search the longest prefix of `body` whose encoded URL fits under MAX_ISSUE_URL_LENGTH.
  let lo = 0;
  let hi = body.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encode(body.slice(0, mid) + TRUNCATION_NOTE).length <= MAX_ISSUE_URL_LENGTH) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return { url: encode(body.slice(0, lo) + TRUNCATION_NOTE), truncated: true };
}
