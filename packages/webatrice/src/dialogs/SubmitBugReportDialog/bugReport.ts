import type { SubmitIssueReportResult } from '@autotrice/sockatrice';
import { ServerInfo_User_UserLevelFlag as Level } from '@autotrice/sockatrice/generated';

/** Server limits for Command_SubmitIssueReport. */
export const BUG_REPORT_MAX_TITLE = 120;
export const BUG_REPORT_MAX_DESCRIPTION = 8000;

const SECONDS_PER_HOUR = 3600;

/** Guests cannot send server reports; they get the GitHub form. */
export function canSubmitBugReport(userLevel: number | null | undefined): boolean {
  return ((userLevel ?? 0) & Level.IsRegistered) !== 0;
}

export type BugReportTarget = 'server' | 'github';

/**
 * Where a "Report a bug" entry goes. Signed-in users on a server that takes reports file through the server;
 * guests, and servers that said they cannot take reports (NOT_CONFIGURED or an unknown command), get the GitHub flow.
 */
export function bugReportTarget(userLevel: number | null | undefined, serverCannotTake: boolean): BugReportTarget {
  return canSubmitBugReport(userLevel) && !serverCannotTake ? 'server' : 'github';
}

export type BugReportProblem = 'no-title' | 'no-description' | 'title-too-long' | 'description-too-long';

export function bugReportProblems(title: string, description: string): BugReportProblem[] {
  const problems: BugReportProblem[] = [];
  const t = title.trim();
  const d = description.trim();
  if (!t) {
    problems.push('no-title');
  } else if (t.length > BUG_REPORT_MAX_TITLE) {
    problems.push('title-too-long');
  }
  if (!d) {
    problems.push('no-description');
  } else if (d.length > BUG_REPORT_MAX_DESCRIPTION) {
    problems.push('description-too-long');
  }
  return problems;
}

export interface BugReportAttachments {
  gameId: number | null;
  clientVersion: string | null;
}

/** The game id is sent only when the box is ticked and a game is known. */
export function bugReportAttachments(
  includeGame: boolean,
  gameId: number | null,
  clientVersion: string | null,
): BugReportAttachments {
  return { gameId: includeGame ? gameId : null, clientVersion: clientVersion?.trim() || null };
}

/** What the dialog shows for a server answer. `github` means the server cannot take reports (point at the form). */
export type BugReportUi =
  | { kind: 'sent'; itemId: string }
  | { kind: 'rate-limited'; hours: number }
  | { kind: 'invalid'; message: string }
  | { kind: 'failed'; message: string }
  | { kind: 'github' };

export function bugReportUi(result: SubmitIssueReportResult): BugReportUi {
  switch (result.kind) {
    case 'ok':
      return { kind: 'sent', itemId: result.itemId };
    case 'rate-limited':
      return { kind: 'rate-limited', hours: Math.max(1, Math.ceil(result.retryAfterSeconds / SECONDS_PER_HOUR)) };
    case 'invalid':
      return { kind: 'invalid', message: result.message };
    case 'not-configured':
    case 'refused':
      return { kind: 'github' };
    default:
      return { kind: 'failed', message: result.message };
  }
}
