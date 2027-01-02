/* eslint-disable local-i18n/no-untranslated-text -- card rules text in test fixtures */
// Rows and game-state helpers shared by the tap decision specs. Each spec declares its own vi.mock of the settings
// hook and the card lookup; the helpers here drive those mocks.
import { act, screen } from '@testing-library/react';
import { makeCard } from '@autotrice/data/testing';
import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';

import { PREFERENCE_DEFAULTS } from '@app/types';
import { usePreference } from '../../../hooks/useSettings';
import { lookupCard, lookupCards, lookupCardsCached } from '../../../services/cards/catalog/lookup';
import type { createMockWebClient } from '../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from './seatFixtures';

export interface Row {
  name: string;
  typeLine: string;
  text?: string;
  abilities?: Array<{ cost: string; text: string; isManaAbility?: boolean }>;
  /** What the player is asked on the card, before anything is sent (null: nothing, the card taps at once). */
  asks: string[] | null;
  /** The commands sent by the tap alone. */
  sends: string[];
}

export const TAP_ASK = ['AbilityRadial.tap', 'AbilityRadial.chip'];

export const ROWS: Row[] = [
  { name: 'Hallowed Fountain', asks: ['White', 'Blue'], sends: [], typeLine: 'Land — Plains Island' },
  { name: 'Forest', asks: null, sends: ['tapForMana'], typeLine: 'Basic Land — Forest' },
  {
    name: 'Any Storage', asks: ['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}, Remove X storage counters from Any Storage: Add X mana of any one color.',
  },
  { name: 'Sol Ring', asks: null, sends: ['tapForMana'], typeLine: 'Artifact', text: '{T}: Add {C}{C}.' },
  {
    name: 'Mystic Server', asks: null, sends: ['tapForMana'], typeLine: 'Artifact',
    text: '{T}: Add one mana of any type that a land you control could produce.',
  },
  { name: 'Ashnod\'s Altar', asks: null, sends: ['tapForMana'], typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' },
  {
    name: 'Prodigal Pyromancer', asks: TAP_ASK, sends: [],
    typeLine: 'Creature — Human Wizard',
    text: '{T}: Deal 1 damage to any target.',
    abilities: [{ cost: 'T', text: 'Deal 1 damage to any target.' }],
  },
  {
    // Its one mana is no choice of its own, but the pop-out its other ability opens says what the tap gives.
    name: 'Utility Land', asks: ['AbilityRadial.tapForMana', 'AbilityRadial.chip'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}: Draw a card.',
    abilities: [{ cost: 'T', text: 'Draw a card.' }],
  },
  { name: 'Grizzly Bears', asks: null, sends: ['setCardAttr'], typeLine: 'Creature — Bear', text: '' },
  {
    // The ability that costs mana is a choice of its own beside the free one (#872).
    name: 'Rugged Prairie', asks: ['AbilityRadial.tapForMana', 'AbilityRadial.chip'], sends: [],
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{R/W}, {T}: Add {R}{R}, {R}{W}, or {W}{W}.',
    abilities: [
      { cost: 'T', text: 'Add {C}.', isManaAbility: true },
      { cost: 'RW T', text: 'Add {R}{R}, {R}{W}, or {W}{W}.', isManaAbility: true },
    ],
  },
];

export const ALTAR_TWO: Row = {
  name: 'Phyrexian Altar', typeLine: 'Artifact', text: 'Sacrifice a creature: Add one mana of any color.',
  asks: null, sends: ['tapForMana'],
};

/** Its only ability does not tap it, so tapping it is no choice. */
export const PETAL: Row = {
  name: 'Lotus Petal', typeLine: 'Artifact', text: '{2}: Draw a card.', asks: null, sends: ['setCardAttr'],
};

export const PINGER_TWO: Row = {
  name: 'Prodigal Sorcerer', typeLine: 'Creature — Human Wizard', text: '{T}: Deal 1 damage to any target.',
  abilities: [{ cost: 'T', text: 'Deal 1 damage to any target.' }], asks: TAP_ASK, sends: [],
};

export const ALL_ROWS: Row[] = [...ROWS, ALTAR_TWO, PINGER_TWO, PETAL];

export const MODES = ['leftClick', 'rightDrag', 'middleDrag', 'off'] as const;
export type Mode = (typeof MODES)[number];

export type Entry = 'click' | 'shortcut' | 'contextMenu' | 'actionBar' | 'mobileBar' | 'doubleClick';
export const ENTRIES: Entry[] = ['click', 'doubleClick', 'contextMenu', 'shortcut', 'actionBar', 'mobileBar'];

export const CARD_ID = 10;

/** Settings the next mounted game reads; a test that changes one restores it. */
export const gameSettings: { automation: boolean; opponentTable: ServerInfo_Card[] } = { automation: true, opponentTable: [] };

function spec(...rows: Row[]): SeatGameSpec {
  return {
    localPlayerId: 1,
    automateCardEffects: gameSettings.automation,
    server31: true,
    seats: [
      { playerId: 1, table: rows.map((row, index) => makeCard({ id: CARD_ID + index, name: row.name, x: index, y: 0 })), deckCount: 40 },
      { playerId: 2, table: gameSettings.opponentTable, handCount: 5, deckCount: 33 },
    ],
  };
}

export function setPrefs(mode: Mode, doubleClickToPlay: boolean) {
  vi.mocked(usePreference).mockImplementation(((key: keyof typeof PREFERENCE_DEFAULTS) => {
    if (key === 'radialActivationMode') {
      return mode;
    }
    if (key === 'doubleClickToPlay') {
      return doubleClickToPlay;
    }
    return PREFERENCE_DEFAULTS[key];
  }) as typeof usePreference);
}

/** Flush queued promises and React effects without macrotask `setTimeout(0)` sleep loops. */
export async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

export function sent(game: ReturnType<typeof createMockWebClient>['request']['game']) {
  return Object.entries(game)
    .filter(([method]) => !['queryValidTargets', 'queryCardSupport'].includes(method))
    .flatMap(([method, fn]) =>
      vi.isMockFunction(fn)
        ? fn.mock.calls.map(([, params], index) => ({ order: fn.mock.invocationCallOrder[index], call: [method, params] }))
        : [])
    .sort((a, b) => a.order - b.order)
    .map(({ call }) => call);
}

/** What the player is asked on the card: the menu's options (null when none is open). */
export function question(): string[] | null {
  const menu = screen.queryByRole('menu');
  if (!menu) {
    return null;
  }
  return screen.queryAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent ?? '');
}

export function configureMocks(webClient: ReturnType<typeof createMockWebClient>) {
  const lookup = async (inputs: Array<string | { name: string }>) =>
    new Map(inputs.map((i) => {
      const name = typeof i === 'string' ? i : i.name;
      const r = ALL_ROWS.find((x) => x.name === name);
      return [name, r
        ? { found: true, source: 'scryfall', name, typeLine: r.typeLine, text: r.text, printings: [] }
        : { found: false, source: 'unknown', name, printings: [] }];
    }));
  vi.mocked(lookupCards).mockImplementation(lookup as never);
  vi.mocked(lookupCard).mockImplementation((async (name: string) => (await lookup([name])).get(name)) as never);
  vi.mocked(lookupCardsCached).mockImplementation(lookup as never);
  vi.mocked(webClient.request.game.queryCardSupport).mockImplementation((async (_id: number, args: { cardName: string }) => {
    const found = ALL_ROWS.find((x) => x.name === args.cardName);
    return {
      status: 'automated',
      reasons: [],
      summary: '',
      faceNames: [],
      altCosts: [],
      abilities: (found?.abilities ?? []).map((a, index) => ({
        index,
        text: a.text,
        cost: a.cost,
        costParts: a.cost.split(/\s+/).filter(Boolean).map((tok) => (tok === 'T'
          ? {
            kind: 'tap' as const, amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}',
          }
          : {
            kind: 'mana' as const,
            amount: 0,
            amountIsX: tok === 'X',
            manaShards: [tok],
            selector: '',
            description: '',
            raw: tok,
            text: `{${tok}}`,
          })),
        isManaAbility: a.isManaAbility ?? false,
        isCycling: false,
        zone: 'table',
        abilityKey: '',
        automated: true,
        reason: '',
      })),
    };
  }) as never);
}

export function preloadedStateFor(tapped: boolean, ...rows: Row[]) {
  const preloadedState = buildSeatGameState(spec(...rows));
  preloadedState.games!.games![1]!.info.rulesCapabilities = 1n << 10n;
  if (tapped) {
    const card = preloadedState.games!.games![1]!.players![1]!.zones!.table!.byId![CARD_ID];
    if (card) {
      card.tapped = true;
    }
  }
  return preloadedState;
}
