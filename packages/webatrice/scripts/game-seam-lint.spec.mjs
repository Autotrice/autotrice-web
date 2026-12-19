// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });
const component = 'src/features/game/components/SeamFixture.ts';
const hook = 'src/features/game/hooks/useSeamFixture.ts';
const barrel = 'src/services/seamFixture.ts';
const rules = new Set(['@typescript-eslint/no-restricted-imports', 'no-restricted-syntax']);

beforeAll(async () => {
  await eslint.calculateConfigForFile(component);
}, 60000);

async function seamErrors(code, filePath) {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  expect(result.fatalErrorCount).toBe(0);
  return result.messages.filter((message) => rules.has(message.ruleId));
}

describe.each([component, hook])('game command seam in %s', (filePath) => {
  it.each([
    'import { useWebClient as client } from \'@autotrice/data/react\';',
    'import { WebClientContext as context } from \'@autotrice/data/react\';',
    'import * as react from \'@autotrice/data/react\';',
    'export { useWebClient as client } from \'@autotrice/data/react\';',
    'export * from \'@autotrice/data/react\';',
    'import { WebClient as Client } from \'@autotrice/sockatrice\';',
    'import * as socket from \'@autotrice/sockatrice\';',
    'export { WebClient as Client } from \'@autotrice/sockatrice\';',
    'export * from \'@autotrice/sockatrice\';',
    'import(\'@autotrice/data/react\');',
    'import(\'@autotrice/sockatrice\');',
    'require(\'@autotrice/data/react\');',
    'require(\'@autotrice/sockatrice\');',
  ])('rejects %s', async (code) => {
    expect(await seamErrors(code, filePath)).not.toHaveLength(0);
  });

  it('allows type-only WebClient imports', async () => {
    expect(await seamErrors('import type { WebClient } from \'@autotrice/sockatrice\';', filePath)).toEqual([]);
  });
});

describe('forwarding barrels outside the game seam', () => {
  it.each([
    'export { useWebClient as client } from \'@autotrice/data/react\';',
    'export { WebClientContext as context } from \'@autotrice/data/react\';',
    'export * from \'@autotrice/data/react\';',
    'export * as client from \'@autotrice/data/react\';',
  ])('rejects %s', async (code) => {
    expect(await seamErrors(code, barrel)).not.toHaveLength(0);
  });

  it('allows a command port to import the hook', async () => {
    expect(await seamErrors('import { useWebClient } from \'@autotrice/data/react\';',
      'src/features/game/components/ui/GameBoardCell/usePlayerTargetCommands.ts')).toEqual([]);
  });
});
