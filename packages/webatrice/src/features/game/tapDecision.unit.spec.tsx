// Hook-level matrix for "same action, same result": every row x radial activation mode x tap path, driven straight
// against the real hooks (see __test-utils__/TapDecisionHarness). The decision itself is pinned without rendering by
// components/ui/PlayerBoard/tapDecision.spec.ts, and the <Game /> entry points by tapDecision.guard.spec.tsx.
import { act, fireEvent, screen } from '@testing-library/react';

import { PREFERENCE_DEFAULTS } from '@app/types';
import { usePreference } from '../../hooks/useSettings';
import { mountUnitHarness, type UnitPath } from './__test-utils__/TapDecisionHarness';
import {
  Row,
  ROWS,
  PETAL,
  MODES,
  CARD_ID,
  gameSettings,
  flush,
  question,
} from './__test-utils__/tapDecisionFixtures';

vi.mock('../../hooks/useSettings');

vi.mock('../../services/cards/catalog/lookup', () => ({
  lookupCard: vi.fn(),
  lookupCards: vi.fn(),
  lookupCardsCached: vi.fn(),
  lookupCardsByIds: vi.fn(async () => new Map()),
  fetchAllPrintings: vi.fn(async () => []),
}));

vi.mock('../../services/dexie/DexieDTOs/CardDTO', () => ({
  CardDTO: { get: vi.fn(async () => ({ tablerow: { value: '1' }, prop: { value: { pt: { value: '2/2' } } } })) },
}));

afterEach(() => {
  gameSettings.automation = true;
  vi.mocked(usePreference).mockImplementation(
    ((key: keyof typeof PREFERENCE_DEFAULTS) => PREFERENCE_DEFAULTS[key]) as typeof usePreference,
  );
});

// =====================================================================================================================
// Hook matrix: full row × mode × path coverage
// =====================================================================================================================

describe('tap decision hook matrix (all rows × all activation modes × all tap paths)', () => {
  const UNIT_PATHS: UnitPath[] = ['click', 'doubleClick', 'toggleTapped'];

  for (const row of ROWS) {
    it(`${row.name}: identical question and commands across every mode and tap path`, async () => {
      for (const mode of MODES) {
        for (const path of UNIT_PATHS) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, row);
          act(() => handleRef.current!.trigger(path));
          await flush();
          expect({ row: row.name, mode, path, question: question(), wire: allWire() }).toEqual({
            row: row.name, mode, path, question: row.asks, wire: row.sends,
          });
          utils.unmount();
        }
      }
    });
  }

  it('a card whose only ability does not tap it taps once and asks nothing across all modes, before and after server answer', async () => {
    for (const mode of MODES) {
      for (const path of ['doubleClick', 'toggleTapped'] as UnitPath[]) {
        const { webClient, utils, handleRef, allWire } = mountUnitHarness(mode, true, true, PETAL);
        const answers: Array<(support: unknown) => void> = [];
        vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((() =>
          new Promise((resolve) => answers.push(resolve))) as never);
        act(() => handleRef.current!.trigger(path));
        await flush();
        expect({ mode, path, question: question(), wire: allWire() }).toEqual({
          mode, path, question: null, wire: ['setCardAttr'],
        });
        expect(answers.length).toBeGreaterThan(0);
        act(() => answers.forEach((answer) => answer({
          status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [],
          abilities: [{
            index: 0, text: 'Draw a card.', cost: '2', isManaAbility: false, isCycling: false,
            zone: 'table', abilityKey: '', automated: true, reason: '',
          }],
        })));
        await flush();
        expect({ mode, path, question: question(), wire: allWire() }).toEqual({
          mode, path, question: null, wire: ['setCardAttr'],
        });
        utils.unmount();
      }
    }
  });

  it('with card automation off, every mode and tap path matches click (and picks White before tapping)', async () => {
    const offRows: Array<{ row: Row; asks: string[] | null; wire: string[] }> = [
      { row: ROWS[0], asks: ['White', 'Blue'], wire: [] },
      { row: ROWS[1], asks: null, wire: ['incCounter', 'setCardAttr'] },
      { row: ROWS[8], asks: null, wire: ['setCardAttr'] },
    ];
    for (const { row, asks, wire } of offRows) {
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const path of UNIT_PATHS) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', false, row);
          act(() => handleRef.current!.trigger(path));
          await flush();
          expect({ row: row.name, mode, path, question: question(), wire: allWire() }).toEqual({
            row: row.name, mode, path, question: asks, wire,
          });
          if (asks) {
            act(() => {
              fireEvent.click(screen.getByRole('menuitem', { name: 'White' }));
            });
            await flush();
            expect({ row: row.name, mode, path, wire: allWire() }).toEqual({
              row: row.name, mode, path, wire: ['incCounter', 'setCardAttr'],
            });
          }
          utils.unmount();
        }
      }
    }
  });

  it('a permanent with nothing to choose never flashes any menu (not even loading) across modes', async () => {
    for (const row of [ROWS[8], ROWS[1], ROWS[3]]) {
      for (const mode of ['leftClick', 'rightDrag'] as const) {
        for (const path of ['click', 'toggleTapped'] as UnitPath[]) {
          const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, row);
          const seen: Array<string | null> = [];
          const observer = new MutationObserver(() => {
            seen.push(screen.queryByRole('menu')?.textContent ?? null);
          });
          observer.observe(document.body, { childList: true, subtree: true });
          act(() => handleRef.current!.trigger(path));
          expect(screen.queryByRole('menu')).toBeNull();
          await flush();
          observer.disconnect();
          expect({ row: row.name, mode, path, menus: seen.filter((text) => text !== null) }).toEqual({
            row: row.name, mode, path, menus: [],
          });
          expect(allWire().length).toBeGreaterThan(0);
          utils.unmount();
        }
      }
    }
  });

  it('when a required question is open, choice cards stay blocked while no-choice cards still tap across all modes', async () => {
    const choiceRow = ROWS[6];
    const bearsRow = ROWS[8];
    for (const mode of MODES) {
      for (const path of ['click', 'toggleTapped'] as UnitPath[]) {
        const { utils, handleRef, allWire } = mountUnitHarness(mode, path !== 'click', true, ROWS[5], choiceRow, bearsRow);
        act(() => handleRef.current!.openRequiredOn(CARD_ID, 'Ashnod\'s Altar'));
        await flush();
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        // Card with a choice sends nothing and keeps the required question open.
        act(() => handleRef.current!.trigger(path, CARD_ID + 1));
        await flush();
        expect({ mode, path, afterChoice: allWire() }).toEqual({ mode, path, afterChoice: [] });
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        // Card with nothing to choose still taps while the required question stays open.
        act(() => handleRef.current!.trigger(path, CARD_ID + 2));
        await flush();
        expect({ mode, path, afterBears: allWire() }).toEqual({ mode, path, afterBears: ['setCardAttr'] });
        expect(screen.getAllByTestId('radial-menu-step-caption').at(-1)!).toHaveTextContent('Ashnod\'s Altar');

        utils.unmount();
      }
    }
  });
});
