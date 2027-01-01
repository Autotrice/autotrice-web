// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = __dirname;

// Files that show the game log. Nothing else may read a game's `messages` to drive UI: a server answer the UI reacts
// to is typed state (e.g. `refusals`). The replay and alert-sound entries are outside features/game, so the scan
// never reaches them; they are listed for clarity.
const allowlist = new Set([
  'ChatLog.tsx',
  'useGameLog.ts',
  'GameLogRows.tsx',
  'ReplayPreview.tsx',
  'gameEventSound.ts',
]);

const patterns = [/\bgame\??\.messages\b/, /\.messages\??\.filter\b/, /\.messages\??\.?\[/, /\bselectMessages\b/, /\bgetMessages\b/];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return ['__test-utils__', '__mocks__'].includes(entry.name) ? [] : sourceFiles(file);
    }
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.') && !allowlist.has(entry.name) ? [file] : [];
  });
}

function messageReads(source: string): string[] {
  return source.split('\n').flatMap((line, index) =>
    (!/^\s*(\/\/|\/?\*)/.test(line) && patterns.some((pattern) => pattern.test(line)) ? [`${index + 1}: ${line.trim()}`] : []));
}

describe('protocol boundary guard', () => {
  it.each([
    'const log = game.messages;',
    'const log = game?.messages ?? [];',
    'state.games[id].messages.filter((m) => m);',
    'const last = entry.messages[0];',
    'useAppSelector((state) => selectMessages(state));',
    'games.Selectors.getMessages(state, gameId);',
  ])('flags %s', (source) => {
    expect(messageReads(source)).toEqual([`1: ${source}`]);
  });

  it('ignores comments', () => {
    expect(messageReads('// reads `state.server.messages[userName]`\n * game.messages')).toEqual([]);
  });

  it('accepts typed refusal state', () => {
    expect(messageReads('games.Selectors.getRefusalsSince(state, gameId, seq);')).toEqual([]);
  });

  it('no game feature reads the message log outside the log views', () => {
    const problems = sourceFiles(root).flatMap((file) =>
      messageReads(readFileSync(file, 'utf8')).map((problem) => `${path.relative(root, file)}:${problem}`));
    expect(problems).toEqual([]);
  });
});
