// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../../..');
const scanRoots = [
  path.join(repoRoot, 'packages/webatrice/src'),
  path.join(repoRoot, 'packages/datatrice/src'),
  path.join(repoRoot, 'packages/sockatrice/src'),
];

// Tiny, explicit allowlist of files that still carry a pre-C2 fallback or out-of-scope call site.
const allowlist = new Map<string, string>([
  [
    'packages/sockatrice/src/commands/game/costInfo.ts',
    'centralized pre-C2 fallback for older servers omitting costParts',
  ],
  ['packages/datatrice/src/common/gameLog/costWords.ts', 'pre-C2/offline display fallback and deprecated costManaTokens shim'],
  ['packages/datatrice/src/common/gameLog/index.ts', 're-exports deprecated costManaTokens for ManaCastGateContext.tsx'],
  ['packages/webatrice/src/utils/index.ts', 're-exports deprecated costManaTokens for ManaCastGateContext.tsx'],
  [
    'packages/webatrice/src/features/game/components/ui/ManaCastGateContext.tsx',
    'out of scope for W3; calls costManaTokens until migrated to costPartsManaTokens',
  ],
  [
    'packages/webatrice/src/features/game/components/ui/PlayerBoard/CastManaDialog.tsx',
    'pre-C2 fallback when serverPlan.costParts is absent',
  ],
]);

const FORGE_PART_OPEN_RE = new RegExp(
  '\\b(?:AddCounter|SubCounter|RemoveAnyCounter|PayLife|PayEnergy'
  + '|ExileFrom(?:Grave|Hand|Stack|Top)|ExileSameGrave|ExileAnyGrave'
  + '|Discard|Sac|tapXType|untapYType|Return|Reveal|Behold|Exert|Mill|Unattach)<',
);

const patterns = [
  FORGE_PART_OPEN_RE,
  /\b(?:LOYALTY_X_COST|LOYALTY_ONLY_COST)\b/,
  /\b(?:[A-Za-z_]\w*\.)?cost(?:\.trim\(\))?\.split\(/,
  /\bcostManaTokens\(/,
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return ['__test-utils__', '__mocks__'].includes(entry.name) ? [] : sourceFiles(file);
    }
    const rel = path.relative(repoRoot, file).split(path.sep).join('/');
    // Skip unit tests and static test fixtures (e.g. logCases.fixture.ts).
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.') && !entry.name.includes('.fixture.') && !allowlist.has(rel)
      ? [file]
      : [];
  });
}

function violationsIn(source: string): string[] {
  return source.split('\n').flatMap((line, index) => (
    !/^\s*(\/\/|\/?\*)/.test(line) && patterns.some((pattern) => pattern.test(line))
      ? [`${index + 1}: ${line.trim()}`]
      : []
  ));
}

describe('Forge Cost$ parsing guard', () => {
  it.each([
    'const re = /^SubCounter<X\\/LOYALTY>$/;',
    'const isSac = tok.startsWith("Sac<");',
    'const LOYALTY_ONLY_COST = /^AddCounter<1\\/LOYALTY>$/;',
    'const parts = ability.cost.split(/\\s+/);',
    'const parts = ability.cost.trim().split(/\\s+/);',
    'const mana = costManaTokens(cost);',
  ])('flags %s', (line) => {
    expect(violationsIn(line)).toEqual([`1: ${line}`]);
  });

  it('ignores comments and typed costParts checks', () => {
    expect(violationsIn('// SubCounter<X/LOYALTY>\n * ability.cost.split(/\\s+/)')).toEqual([]);
    expect(violationsIn('ability.costParts?.some((part) => part.kind === "sacrifice")')).toEqual([]);
    expect(violationsIn('costPartsManaTokens(serverPlan.costParts)')).toEqual([]);
  });

  it('keeps production client code free of raw Forge Cost$ gameplay parsing', () => {
    const problems = scanRoots.flatMap((dir) =>
      sourceFiles(dir).flatMap((file) => {
        const rel = path.relative(repoRoot, file).split(path.sep).join('/');
        return violationsIn(readFileSync(file, 'utf8')).map((hit) => `${rel}:${hit}`);
      }));
    expect(problems).toEqual([]);
  });
});
