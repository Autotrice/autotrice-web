import i18next from 'i18next';
import ICU from 'i18next-icu';
import type { TFunction } from 'i18next';
import { ZoneName } from '@autotrice/sockatrice';
import type { LogParamsByKind, LogPlayer } from '../../types/gameLog';
import logText from './formatLogDescriptor.i18n.json';
import { createLogContext } from './logContext';

async function translator(): Promise<TFunction> {
  const instance = i18next.createInstance().use(ICU);
  await instance.init({
    lng: 'en',
    resources: { en: { translation: { ...logText } } },
    interpolation: { escapeValue: false },
  });
  return instance.t;
}

const alice: LogPlayer = { id: 1, name: 'Alice' };
const bob: LogPlayer = { id: 2, name: 'Bob' };

function moved(overrides: Partial<LogParamsByKind['cardMoved']> = {}): LogParamsByKind['cardMoved'] {
  return {
    actor: alice,
    sourceOwner: alice,
    targetOwner: alice,
    cardName: 'Bolt',
    startZone: ZoneName.HAND,
    targetZone: ZoneName.TABLE,
    position: -1,
    targetPosition: 0,
    sourceCount: 0,
    targetCount: 0,
    faceDown: false,
    ...overrides,
  };
}

describe('createLogContext', () => {
  let context: ReturnType<typeof createLogContext>;

  beforeEach(async () => {
    context = createLogContext(await translator());
  });

  describe('playerName', () => {
    const cases: [LogPlayer, string][] = [
      [{ id: 1, name: 'Alice' }, 'Alice'],
      [{}, 'Unknown player'],
      [{ id: -1 }, 'The server'],
      [{ id: 7 }, 'Player 7'],
    ];
    it.each(cases)('names %j as %s', (player, expected) => {
      expect(context.playerName(player)).toBe(expected);
    });
  });

  describe('c', () => {
    it('marks a named card as a card segment', () => {
      expect(context.c('Bolt')).toEqual({ text: 'Bolt', kind: 'card' });
    });

    it.each(['', null, undefined])('falls back to the unknown-card label for %j', (name) => {
      expect(context.c(name)).toEqual({ text: 'a card', kind: 'plain' });
    });
  });

  describe('zone labels', () => {
    const cases: [string, string, string, string][] = [
      ['table', 'their battlefield', 'the battlefield', 'battlefield'],
      ['hand', 'their hand', 'the hand', 'hand'],
      ['grave', 'their graveyard', 'the graveyard', 'graveyard'],
      ['rfg', 'their exile', 'the exile', 'exile'],
      ['deck', 'their library', 'the library', 'library'],
      ['sideboard', 'their sideboard', 'the sideboard', 'sideboard'],
      ['stack', 'their stack', 'the stack', 'stack'],
      ['command', 'their command zone', 'the command zone', 'command zone'],
    ];
    it.each(cases)('maps %s to its own/other/bare labels', (zone, own, other, bare) => {
      expect(context.zoneLabelReveal(zone, true)).toBe(own);
      expect(context.zoneLabelReveal(zone, false)).toBe(other);
      expect(context.zoneLabelBare(zone)).toBe(bare);
    });

    it('maps the sideboard wire name as well', () => {
      expect(context.zoneLabelReveal(ZoneName.SIDEBOARD, true)).toBe('their sideboard');
      expect(context.zoneLabelBare(ZoneName.SIDEBOARD)).toBe('sideboard');
    });

    it('falls back to the custom-zone label with the raw name', () => {
      expect(context.zoneLabelReveal('weird', true)).toBe('custom zone \'weird\'');
      expect(context.zoneLabelReveal('weird', false)).toBe('custom zone \'weird\'');
      expect(context.zoneLabelBare('weird')).toBe('custom zone \'weird\'');
    });
  });

  describe('displayCounterName', () => {
    const cases: [string, string][] = [
      ['life', 'Life'],
      ['W', 'White'],
      ['u', 'Blue'],
      ['B', 'Black'],
      ['r', 'Red'],
      ['G', 'Green'],
      ['X', 'Colorless'],
      ['storm', 'Other'],
    ];
    it.each(cases)('maps %s to %s case-insensitively', (name, expected) => {
      expect(context.displayCounterName(name)).toBe(expected);
    });

    it('keeps an unknown counter name as-is and labels an empty one', () => {
      expect(context.displayCounterName('charge')).toBe('charge');
      expect(context.displayCounterName('')).toBe('counter');
    });
  });

  describe('fromContext', () => {
    const libraryCases: { own: boolean; position: number; sourceCount: number; from: string }[] = [
      { own: true, position: 0, sourceCount: 5, from: ' from the top of their library' },
      { own: true, position: 5, sourceCount: 5, from: ' from the bottom of their library' },
      { own: true, position: 2, sourceCount: 5, from: ' from their library' },
      { own: true, position: 2, sourceCount: 0, from: ' from their library' },
      { own: false, position: 0, sourceCount: 5, from: ' from the top of Bob\'s library' },
      { own: false, position: 5, sourceCount: 5, from: ' from the bottom of Bob\'s library' },
      { own: false, position: 2, sourceCount: 5, from: ' from Bob\'s library' },
    ];
    it.each(libraryCases)('describes a library source (own=$own, $position of $sourceCount)', ({ own, position, sourceCount, from }) => {
      const data = moved({ startZone: ZoneName.DECK, position, sourceCount, sourceOwner: own ? alice : bob });
      expect(context.fromContext(data, own, true)).toEqual({ from });
    });

    const hiddenCases: { own: boolean; position: number; sourceCount: number; nameOverride: string }[] = [
      { own: true, position: 0, sourceCount: 5, nameOverride: 'the top card of their library' },
      { own: false, position: 0, sourceCount: 5, nameOverride: 'the top card of Bob\'s library' },
      { own: true, position: 5, sourceCount: 5, nameOverride: 'the bottom card of their library' },
      { own: false, position: 5, sourceCount: 5, nameOverride: 'the bottom card of Bob\'s library' },
    ];
    it.each(hiddenCases)('names a hidden library card (own=$own, $position of $sourceCount)',
      ({ own, position, sourceCount, nameOverride }) => {
        const data = moved({ startZone: ZoneName.DECK, position, sourceCount, sourceOwner: own ? alice : bob });
        expect(context.fromContext(data, own, false)).toEqual({ nameOverride, from: '' });
      });

    it('keeps the plain library phrase for a hidden card at an unknown position', () => {
      const data = moved({ startZone: ZoneName.DECK, position: 2, sourceCount: 5 });
      expect(context.fromContext(data, true, false)).toEqual({ from: ' from their library' });
    });

    const sourceZoneCases: [string, string][] = [
      [ZoneName.TABLE, ' from play'],
      [ZoneName.HAND, ' from their hand'],
      [ZoneName.GRAVE, ' from their graveyard'],
      [ZoneName.EXILE, ' from exile'],
      ['sideboard', ' from sideboard'],
      [ZoneName.SIDEBOARD, ' from sideboard'],
      [ZoneName.STACK, ' from the stack'],
      ['command', ' from the command zone'],
      ['weird', ' from custom zone \'weird\''],
    ];
    it.each(sourceZoneCases)('describes a %s source', (startZone, from) => {
      expect(context.fromContext(moved({ startZone }), true, true)).toEqual({ from });
    });
  });
});
