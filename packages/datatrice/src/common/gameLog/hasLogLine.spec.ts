import { CardAttribute } from '@autotrice/sockatrice/generated';
import { describe, expect, it } from 'vitest';

import { formatLogDescriptor } from './formatLogDescriptor';
import { hasLogLine } from './hasLogLine';
import { logCaseDescriptors } from './logCases.fixture';
import type { LogDescriptor } from '../../types/gameLog';

const actor = { id: 1, name: 'Alice' };

const attrChanged = (attribute: number, value: string): LogDescriptor => ({
  kind: 'cardAttrChanged',
  params: { actor, cardName: 'Grizzly Bears', attribute, value, previousPT: '' },
});

const revealed = (mode: string, count: number) => ({
  kind: 'cardsRevealed',
  params: { actor, zoneName: 'deck', target: null, mode, count, lend: false },
}) as unknown as LogDescriptor;

const attributes = [...Object.values(CardAttribute).filter((value) => typeof value === 'number'), 99];

describe('hasLogLine', () => {
  it.each([
    ...attributes.flatMap((attribute) => ['', '0', '1', '3'].map((value) => attrChanged(attribute, value))),
    ...['zone', 'top', 'cards', 'unknown'].flatMap((mode) => [-1, 0, 1, 2].map((count) => revealed(mode, count))),
    ...logCaseDescriptors(),
  ])('agrees with formatLogDescriptor for $kind', (entry) => {
    expect(hasLogLine(entry)).toBe(Boolean(formatLogDescriptor(entry)?.text));
  });

  it.each([
    ['a card that stops attacking', attrChanged(CardAttribute.AttrAttacking, '0')],
    ['a face-down change', attrChanged(CardAttribute.AttrFaceDown, '1')],
    ['a colour change', attrChanged(CardAttribute.AttrColor, 'r')],
    ['an unknown attribute', attrChanged(99, '1')],
    ['a reveal of no cards from the top', revealed('top', 0)],
    ['a reveal of an unknown mode', revealed('unknown', 1)],
  ])('makes no line for %s', (_, entry) => {
    expect(hasLogLine(entry)).toBe(false);
  });
});
