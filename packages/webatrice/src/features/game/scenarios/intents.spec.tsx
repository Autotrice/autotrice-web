// L2 intent tests: real card records in, the command the client sends out.
//
// Card data comes from fixtures/carddb/cards.xml, real entries extracted from a Cockatrice cards.xml
// by scripts/extract-carddb.mjs and parsed here by the app's own importer (CockatriceXmlParser) and
// catalog mapper (dexieToLookup). Nothing about a card is typed in this file except what the
// client should do with it. Each gesture is driven through the same hooks the UI uses.
//
//   npm run test:scenarios
//
// Real-card mode: SCENARIO_REAL_CARDS=1 reads the full local Cockatrice cards.xml (%LOCALAPPDATA%) instead of
// the committed slice, so the same shape table runs against the card data the app really imports (the
// entries the slice names, taken from the full file); SCENARIO_REAL_CARDS=<path to cards.xml> reads that
// file. A card missing from it fails with its name.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, waitFor } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';
import { makeCard } from '@autotrice/data/testing';
import { CardDTO, lookupCard } from '@app/services';

import { cockatriceXmlParser } from '../../../services/cardDatabase/CockatriceXmlParser';
import { dexieToLookup } from '../../../services/cards/catalog/dexieCardMapper';
import type { Card } from '../../../services/dexie/types';
import { testI18n } from '../../../__test-utils__/renderWithProviders';
import { getSettings, settingsStore } from '../../../hooks/useSettings';
import { renderSeatHook } from '../__test-utils__/seatFixtures';
import { autoPlayCard, playCardViaTableRow } from '../hooks/playCard';
import { resolveHandOrZoneCardMenu } from '../components/context-menus/CardContextMenu/handCardMenu.actions';
import { usePlayerCardCommands } from '../components/ui/GameBoardCell/usePlayerCardCommands';
import { usePlayerZoneCommands } from '../components/ui/GameBoardCell/usePlayerZoneCommands';
import { useSeatClickToPlay } from '../components/ui/PlayerBoard/useSeatClickToPlay';
import { seatCardMetaFromLookup } from '../components/ui/PlayerBoard/useSeatCardMetadata';

vi.mock('../../../services/cards/catalog/lookup', async () =>
  (await import('../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const realMode = process.env.SCENARIO_REAL_CARDS;
const cardDbPath = !realMode
  ? 'slice'
  : realMode === '1'
    ? join(process.env.LOCALAPPDATA ?? '', 'Cockatrice', 'Cockatrice', 'cards.xml')
    : realMode;

const sliceXml = readFileSync(join(__dirname, 'fixtures/carddb/cards.xml'), 'utf8');

// Real-card mode cannot parse a 60 MB file in a test worker; it takes only the entries the slice has
// (same `<card>` block shape the extract script uses) from the full file.
function fromFullDatabase(path: string): string {
  const wanted = new Set([...sliceXml.matchAll(/<name>([^<]*)<\/name>/g)].map((m) => m[1]));
  const seen = new Set<string>();
  let body = '';
  for (const m of readFileSync(path, 'utf8').matchAll(/ {8}<card>\n[\s\S]*?\n {8}<\/card>\n/g)) {
    const name = /<name>([^<]*)<\/name>/.exec(m[0])?.[1];
    if (name && wanted.has(name) && !seen.has(name)) {
      seen.add(name);
      body += m[0];
    }
  }
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n<cockatrice_carddatabase version="4">\n<cards>\n';
  return `${head}${body}</cards>\n</cockatrice_carddatabase>\n`;
}

const records = new Map<string, Card>(
  cockatriceXmlParser.parse(cardDbPath === 'slice' ? sliceXml : fromFullDatabase(cardDbPath))
    .cards!.map((c) => [c.name.value, c]),
);

function real(name: string): Card {
  const card = records.get(name);
  if (!card) {
    throw new Error(`${cardDbPath} has no ${name}; run scripts/extract-carddb.mjs (or point SCENARIO_REAL_CARDS at a full cards.xml)`);
  }
  return card;
}

type Target = { zone: typeof ZoneName.TABLE; y: number } | { zone: typeof ZoneName.STACK; y: 0 };
const LAND: Target = { zone: ZoneName.TABLE, y: 2 };
const NONCREATURE: Target = { zone: ZoneName.TABLE, y: 1 };
const CREATURE: Target = { zone: ZoneName.TABLE, y: 0 };
const SPELL: Target = { zone: ZoneName.STACK, y: 0 };

// What a hand play of each shape must send, stated once per shape.
const shapes: Array<[shape: string, name: string, target: Target]> = [
  ['basic land', 'Forest', LAND],
  ['creature', 'Grizzly Bears', CREATURE],
  ['creature land', 'Dryad Arbor', CREATURE],
  ['artifact', 'Sol Ring', NONCREATURE],
  ['equipment', 'Bonesplitter', NONCREATURE],
  ['aura', 'Pacifism', NONCREATURE],
  ['planeswalker', 'Jace Beleren', NONCREATURE],
  ['instant', 'Lightning Bolt', SPELL],
  ['sorcery', 'Divination', SPELL],
  ['adventure creature', 'Bonecrusher Giant // Stomp', CREATURE],
  ['spell // land modal card (importer data as is)', 'Valakut Awakening', SPELL],
];

// A spell // land modal card as the importer files it: type line joined from both faces, under the
// land row (lands rank first). Built from the two real records, never typed. Webatrice PR #166
// makes the client play it as its front face.
const MODAL_FILED_UNDER_LANDS = 'Valakut Awakening (filed under the land row)';
function modalFiledUnderLands() {
  const front = dexieToLookup(real('Valakut Awakening'));
  const back = dexieToLookup(real('Valakut Stoneforge'));
  return { ...front, typeLine: `${front.typeLine} // ${back.typeLine}`, tableRow: back.tableRow };
}

const click = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

beforeEach(async () => {
  const settings = await getSettings();
  settingsStore.setValue(Object.assign(settings, { playToStack: false, doubleClickToPlay: true }));
});

afterEach(() => act(() => settingsStore.reset()));

function gestures(name: string, lookup: ReturnType<typeof dexieToLookup>, target: Target, playToStack = false) {
  const card = makeCard({ id: 7, name });
  const view = { id: '7', name, scryfallId: '' };

  if (playToStack) {
    beforeEach(async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { playToStack: true }));
    });
  }

  function setup() {
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    vi.mocked(lookupCard).mockResolvedValue(lookup);
    const meta = seatCardMetaFromLookup(lookup);
    const utils = renderSeatHook(() => {
      const zone = usePlayerZoneCommands(1)!;
      const tokens = usePlayerCardCommands(1, true)!;
      const clicks = useSeatClickToPlay({
        playerId: 1,
        canAct: true, selection: null, handDisplayList: [view], stackDisplayList: [view],
        battlefieldDisplayList: [], cardMetaByName: new Map([[name, meta]]),
        setCardMetaByName: vi.fn(), zoneCommands: zone, cardCommands: tokens,
      });
      return { zone, tokens, clicks };
    }, { localPlayerId: 1, seats: [{ playerId: 1, hand: [card] }, { playerId: 2 }] });
    return { ...utils, meta };
  }

  const sent = (game: { moveCard: unknown }) => vi.mocked(game.moveCard as never as (...a: unknown[]) => void).mock.calls[0][1];

  it.each(['direct', 'auto'] as const)('%s play sends hand -> %s', async (entry) => {
    const { webClient, game } = setup();
    await act(async () => {
      const args = {
        webClient, gameId: 1, sourcePlayerId: 1, sourceZone: ZoneName.HAND,
        card, faceDown: false, isInverted: false, playToStack,
      };
      await (entry === 'direct' ? playCardViaTableRow : autoPlayCard)(args);
    });
    expect(game.moveCard).toHaveBeenCalledTimes(1);
    expect(sent(game)).toMatchObject({ targetZone: target.zone, x: -1, y: target.y });
  });

  it('hand menu Play sends the move', () => {
    const { result, meta, game } = setup();
    const menu = resolveHandOrZoneCardMenu({
      t: testI18n.t,
      menu: { kind: 'hand', playerId: 1, cardId: '7', x: 0, y: 0 },
      ownerId: 1, menuShortcut: () => ({ shortcut: '', keyShortcuts: '' }), canModify: true,
      revealTargets: [], handCards: [view], zoneViewCards: [],
      handSelection: null, setHandSelection: vi.fn(), selectedCardKeys: new Set(),
      setSelectedCardKeys: vi.fn(), cardMeta: () => meta, deckSize: 0, playToStack,
      moveCards: result().zone.moveCards, promptMoveXFromTop: vi.fn(), startArrow: vi.fn(),
      relatedViewItems: () => [], tokenItems: () => [], close: vi.fn(),
    })!;
    const play = menu.items.find((item) => 'label' in item && item.label === 'Play');
    if (!play || !('onClick' in play)) {
      throw new Error('Play menu item missing');
    }
    act(() => play.onClick!());
    expect(sent(game)).toMatchObject({ targetZone: target.zone, x: -1, y: target.y });
  });

  it('seat double-click sends the move', async () => {
    const { result, game } = setup();
    await act(async () => result().clicks.onCardDoubleClick('hand', view, click));
    await waitFor(() => expect(game.moveCard).toHaveBeenCalledTimes(1));
    expect(sent(game)).toMatchObject({ targetZone: target.zone, x: -1, y: target.y });
  });
}

describe.each(shapes)('real card, %s: %s', (_shape, name, target) => {
  gestures(name, dexieToLookup(real(name)), target);
});

describe(`real card, ${MODAL_FILED_UNDER_LANDS}`, () => {
  gestures('Valakut Awakening', modalFiledUnderLands(), SPELL);
});

// A land play never uses the stack even when "play nonlands onto the stack" is on: Dryad Arbor is filed in
// the creature row (cards.xml tablerow 2) but it is still a land.
describe('real card, creature land with playToStack on: Dryad Arbor', () => {
  gestures('Dryad Arbor', dexieToLookup(real('Dryad Arbor')), CREATURE, true);
});
