import { renderHook, waitFor } from '@testing-library/react';
import type { LookupResult } from '@app/services';

import type { BattlefieldCardViewModel, SeatDeckCard } from './playerBoard.types';
import { seatCardMetaFromLookup, useSeatCardMetadata, type UseSeatCardMetadataArgs } from './useSeatCardMetadata';

const catalog = vi.hoisted(() => ({
  lookupCard: vi.fn(),
  lookupCards: vi.fn(),
  lookupCardsByIds: vi.fn(),
  resolveTokenArt: vi.fn(),
  preferences: { cardOverrides: {} as Record<string, string> },
}));

vi.mock('@app/hooks', () => ({
  useCardDataPreferences: () => ({ value: catalog.preferences }),
  useArtPacks: () => undefined,
  useNameImages: () => 0,
}));

vi.mock('@app/services', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/services')>()),
  ...catalog,
}));

const record = (name: string, extra: Partial<LookupResult> = {}): LookupResult => ({
  found: true,
  source: 'scryfall',
  name,
  printings: [{ scryfallId: `${name}-id` }],
  ...extra,
});

const BEAR = record('Bear', { typeLine: 'Creature — Bear', power: '2', toughness: '2', cmc: 2, colors: ['G'] });
const MAKER = record('Maker', { typeLine: 'Creature', related: [{ name: 'Goblin', component: 'token', origin: 'scryfall' }] });
const DFC = record('Delver', {
  layout: 'transform',
  faces: [{ name: 'Delver', imageUri: 'front.jpg' }, { name: 'Insectile Aberration', imageUri: 'back.jpg' }],
});
const RECORDS: Record<string, LookupResult> = { Bear: BEAR, Maker: MAKER, Delver: DFC };

const battlefieldCard = (id: number, name: string): BattlefieldCardViewModel => ({
  id: String(id),
  name,
  scryfallId: '',
  slot: { row: 0, col: id },
  subSlot: 0,
  tapped: false,
});

const NO_DECK: readonly SeatDeckCard[] = [];
const NO_BATTLEFIELD: readonly BattlefieldCardViewModel[] = [];

function renderMetadata(args: Partial<UseSeatCardMetadataArgs> = {}) {
  return renderHook(() => useSeatCardMetadata({
    isSelf: true,
    deckCards: NO_DECK,
    battlefieldCards: NO_BATTLEFIELD,
    ...args,
  }));
}

beforeEach(() => {
  catalog.preferences = { cardOverrides: {} };
  catalog.lookupCard.mockImplementation(async (name: string) => RECORDS[name] ?? record(name));
  catalog.lookupCards.mockImplementation(async (names: string[]) =>
    new Map(names.filter((n) => n !== 'Unknown token').map((n) => [n, record(n)])));
  catalog.resolveTokenArt.mockImplementation(async ({ name }: { name: string }) =>
    (name.startsWith('Shapeshifter') ? 'shifter-art' : null));
  catalog.lookupCardsByIds.mockImplementation(async () => new Map());
});

describe('seatCardMetaFromLookup', () => {
  it('uses the pinned printing and does not substitute for a stale pin', () => {
    expect(seatCardMetaFromLookup(record('Pinned', {
      pinnedPrintingId: 'second',
      printings: [{ scryfallId: 'first' }, { scryfallId: 'second' }],
    })).scryfallId).toBe('second');
    expect(seatCardMetaFromLookup(record('Stale', {
      pinnedPrintingId: 'missing',
      printings: [{ scryfallId: 'first' }],
    })).scryfallId).toBeUndefined();
  });

  it('keeps the catalog fields the seat reads and joins the printed P/T', () => {
    expect(seatCardMetaFromLookup(BEAR)).toEqual({
      typeLine: 'Creature — Bear',
      pt: '2/2',
      manaCost: undefined,
      cmc: 2,
      colors: ['G'],
      power: '2',
      toughness: '2',
      related: undefined,
      layout: undefined,
      faces: undefined,
      scryfallId: 'Bear-id',
    });
    expect(seatCardMetaFromLookup(record('Shock'))).toMatchObject({ typeLine: '', pt: undefined });
    expect(seatCardMetaFromLookup({ ...BEAR, tableRow: 0 })).toMatchObject({ tableRow: 0 });
  });
});

describe('useSeatCardMetadata', () => {
  it('looks up the own deck list once per name, and none for another seat', async () => {
    const deckCards: SeatDeckCard[] = [
      { name: 'Bear', scryfallId: 'b', sideboard: false, commander: false },
      { name: 'Bear', scryfallId: 'b', sideboard: false, commander: false },
      { name: 'Maker', scryfallId: '', sideboard: true, commander: false },
    ];
    const { result } = renderMetadata({ deckCards });
    await waitFor(() => expect(result.current.cardMetaByName.get('Maker')?.typeLine).toBe('Creature'));
    expect(catalog.lookupCard.mock.calls.map(([name]) => name)).toEqual(['Bear', 'Maker']);
    expect(result.current.cardMetaByName.get('Bear')?.pt).toBe('2/2');

    catalog.lookupCard.mockClear();
    renderMetadata({ isSelf: false, deckCards });
    expect(catalog.lookupCard).not.toHaveBeenCalled();
  });

  it('preloads the own main-deck images, by name when a row has no printing', () => {
    const images: string[] = [];
    const ImageSpy = vi.spyOn(window, 'Image').mockImplementation(function image(this: HTMLImageElement) {
      Object.defineProperty(this, 'src', { set: (src: string) => images.push(src) });
      return this;
    } as unknown as () => HTMLImageElement);
    renderMetadata({
      deckCards: [
        { name: 'Bear', scryfallId: 'be4a0000-0000-4000-8000-00000000000b', sideboard: false, commander: false },
        { name: 'Maker', scryfallId: '', sideboard: false, commander: false },
        { name: 'Delver', scryfallId: 'd', sideboard: true, commander: false },
      ],
    });
    expect(images).toEqual([
      'https://cards.scryfall.io/large/front/b/e/be4a0000-0000-4000-8000-00000000000b.jpg',
    ]);
    ImageSpy.mockRestore();
  });

  it('enriches battlefield cards on any seat, then the tokens they relate to', async () => {
    const { result } = renderMetadata({ isSelf: false, battlefieldCards: [battlefieldCard(1, 'Maker'), battlefieldCard(2, 'Bear')] });
    await waitFor(() => expect(result.current.tokenMetaByName.get('Goblin')?.found).toBe(true));
    expect(catalog.lookupCards).toHaveBeenCalledWith(['Goblin']);
    expect(result.current.describeCard('Bear')).toEqual({
      name: 'Bear',
      typeLine: 'Creature — Bear',
      cmc: 2,
      colors: ['G'],
      power: '2',
      toughness: '2',
    });
  });

  it('also looks up the original of a copy, but not of a face-down one', async () => {
    const battlefieldCards = [
      { ...battlefieldCard(1, 'Clone'), copyOf: 'Bear' },
      { ...battlefieldCard(2, 'Clone'), copyOf: 'Delver', faceDown: true },
    ];
    const { result } = renderMetadata({ battlefieldCards });
    await waitFor(() => expect(result.current.cardMetaByName.get('Bear')?.pt).toBe('2/2'));
    expect(catalog.lookupCard).not.toHaveBeenCalledWith('Delver');
  });

  it('retries an empty lookup when the card is seen again, and keeps the retried answer', async () => {
    catalog.lookupCard.mockResolvedValueOnce(record('Ghost'));
    const { result, rerender } = renderHook(
      ({ cards }: { cards: BattlefieldCardViewModel[] }) =>
        useSeatCardMetadata({ isSelf: true, deckCards: NO_DECK, battlefieldCards: cards }),
      { initialProps: { cards: [battlefieldCard(1, 'Ghost')] } },
    );
    await waitFor(() => expect(result.current.cardMetaByName.has('Ghost')).toBe(true));
    expect(result.current.cardMetaByName.get('Ghost')?.typeLine).toBe('');

    catalog.lookupCard.mockResolvedValueOnce(record('Ghost', { typeLine: 'Creature — Spirit' }));
    rerender({ cards: [battlefieldCard(1, 'Ghost')] });
    await waitFor(() => expect(result.current.cardMetaByName.get('Ghost')?.typeLine).toBe('Creature — Spirit'));
    expect(catalog.lookupCard).toHaveBeenCalledTimes(2);

    // A usable answer is final: another board change does not ask for it again.
    rerender({ cards: [battlefieldCard(1, 'Ghost'), battlefieldCard(2, 'Bear')] });
    await waitFor(() => expect(result.current.cardMetaByName.get('Bear')?.typeLine).toBe('Creature — Bear'));
    expect(catalog.lookupCard.mock.calls.filter(([name]) => name === 'Ghost')).toHaveLength(2);
  });

  it('stops retrying a name whose retry also comes back empty', async () => {
    catalog.lookupCard.mockResolvedValue(record('Mystery'));
    const { result, rerender } = renderHook(
      ({ cards }: { cards: BattlefieldCardViewModel[] }) =>
        useSeatCardMetadata({ isSelf: true, deckCards: NO_DECK, battlefieldCards: cards }),
      { initialProps: { cards: [battlefieldCard(1, 'Mystery')] } },
    );
    await waitFor(() => expect(result.current.cardMetaByName.has('Mystery')).toBe(true));
    rerender({ cards: [battlefieldCard(1, 'Mystery')] });
    await waitFor(() => expect(catalog.lookupCard).toHaveBeenCalledTimes(2));
    rerender({ cards: [battlefieldCard(1, 'Mystery')] });
    await waitFor(() => expect(result.current.cardMetaByName.has('Mystery')).toBe(true));
    expect(catalog.lookupCard).toHaveBeenCalledTimes(2);
  });
  it('uses the current exact-name pin for cached related-token metadata', async () => {
    catalog.preferences = { cardOverrides: { Goblin: 'pin-a' } };
    const { result, rerender } = renderMetadata({ battlefieldCards: [battlefieldCard(1, 'Maker')] });
    await waitFor(() => expect(result.current.tokenMetaByName.get('Goblin')?.pinnedPrintingId).toBe('pin-a'));
    catalog.preferences = { cardOverrides: { Goblin: 'pin-b' } };
    rerender();
    expect(result.current.tokenMetaByName.get('Goblin')?.pinnedPrintingId).toBe('pin-b');
    expect(catalog.lookupCards).toHaveBeenCalledOnce();
  });

  it('resolves same-named related tokens by scryfallId without colliding and falls back to name on miss', async () => {
    const beastMakerA = record('Maker A', {
      related: [{ name: 'Beast', component: 'token', origin: 'scryfall', scryfallId: 'beast-66' }],
    });
    const beastMakerB = record('Maker B', {
      related: [{ name: 'Beast', component: 'token', origin: 'scryfall', scryfallId: 'beast-63' }],
    });
    const offlineMaker = record('Offline Maker', {
      related: [{ name: 'Goblin', component: 'token', origin: 'scryfall', scryfallId: 'offline-goblin' }],
    });
    const cardsByName: Record<string, LookupResult> = {
      'Maker A': beastMakerA,
      'Maker B': beastMakerB,
      'Offline Maker': offlineMaker,
    };
    catalog.lookupCard.mockImplementation(async (name: string) => cardsByName[name] ?? record(name));
    catalog.lookupCardsByIds.mockImplementation(async (ids: string[]) => {
      const hits = new Map<string, LookupResult>();
      if (ids.includes('beast-66')) {
        hits.set('beast-66', record('Beast', { power: '6', toughness: '6', colors: ['G'], printings: [{ scryfallId: 'beast-66' }] }));
      }
      if (ids.includes('beast-63')) {
        hits.set('beast-63', record('Beast', { power: '6', toughness: '3', colors: ['G'], printings: [{ scryfallId: 'beast-63' }] }));
      }
      return hits;
    });
    catalog.preferences = { cardOverrides: { Beast: 'pinned-beast' } };

    const { result } = renderMetadata({
      battlefieldCards: [
        battlefieldCard(1, 'Maker A'),
        battlefieldCard(2, 'Maker B'),
        battlefieldCard(3, 'Offline Maker'),
      ],
    });
    await waitFor(() => expect(result.current.tokenMetaByName.get('beast-66')?.power).toBe('6'));
    expect(result.current.tokenMetaByName.get('beast-66')).toMatchObject({
      name: 'Beast', power: '6', toughness: '6', pinnedPrintingId: 'pinned-beast',
    });
    expect(result.current.tokenMetaByName.get('beast-63')).toMatchObject({
      name: 'Beast', power: '6', toughness: '3', pinnedPrintingId: 'pinned-beast',
    });
    expect(result.current.tokenMetaByName.get('offline-goblin')).toMatchObject({
      found: true, name: 'Goblin',
    });
    expect(catalog.lookupCardsByIds).toHaveBeenCalledWith(['beast-66', 'beast-63', 'offline-goblin']);
    expect(catalog.lookupCards).toHaveBeenCalledWith(['Goblin']);
  });

  it('caches a token the catalog does not know as unknown, so it is not asked again', async () => {
    const lonely = record('Lonely', { related: [{ name: 'Unknown token', origin: 'scryfall' }] });
    catalog.lookupCard.mockImplementation(async () => lonely);
    const { result } = renderMetadata({ battlefieldCards: [battlefieldCard(1, 'Lonely')] });
    await waitFor(() => expect(result.current.tokenMetaByName.get('Unknown token')).toEqual({
      found: false,
      source: 'unknown',
      name: 'Unknown token',
      printings: [],
    }));
  });

  it('resolves the face image of a transformed card, and nothing for a single-faced or unknown one', async () => {
    const { result, rerender } = renderMetadata({ battlefieldCards: [battlefieldCard(1, 'Delver'), battlefieldCard(2, 'Bear')] });
    await waitFor(() => expect(result.current.cardMetaByName.has('Delver')).toBe(true));
    const firstResolver = result.current.resolveFaceImageUri;
    expect(firstResolver('Insectile Aberration')).toBe('back.jpg');
    expect(firstResolver('Delver')).toBe('front.jpg');
    expect(firstResolver('Bear')).toBeUndefined();
    expect(firstResolver('Unknown')).toBeUndefined();

    // Unrelated re-render without cardMetaByName changes keeps the O(1) resolver reference stable.
    rerender();
    expect(result.current.resolveFaceImageUri).toBe(firstResolver);
  });

  it('respects a direct multi-face entry without an imageUri and resolves exact matches across multiple DFCs', async () => {
    const noImageDfc = record('Nameless Front', {
      layout: 'transform',
      faces: [{ name: 'Nameless Front' }, { name: 'Nameless Back', imageUri: 'nameless-back.jpg' }],
    });
    catalog.lookupCard.mockImplementation(async (name: string) =>
      name === 'Nameless Front' ? noImageDfc : (RECORDS[name] ?? record(name)));

    const { result } = renderMetadata({
      battlefieldCards: [battlefieldCard(1, 'Delver'), battlefieldCard(2, 'Nameless Front'), battlefieldCard(3, 'Bear')],
    });
    await waitFor(() => expect(result.current.cardMetaByName.has('Nameless Front')).toBe(true));
    expect(result.current.resolveFaceImageUri('Nameless Front')).toBeUndefined();
    expect(result.current.resolveFaceImageUri('Nameless Back')).toBe('nameless-back.jpg');
    expect(result.current.resolveFaceImageUri('Insectile Aberration')).toBe('back.jpg');
    expect(result.current.resolveFaceImageUri('Bear')).toBeUndefined();
  });

  it('draws tokens and copies of tokens by token art, and copies of real cards as those cards', async () => {
    const shifter = { ...battlefieldCard(1, 'Shapeshifter Token'), destroyOnZoneChange: true, types: 'Creature Shapeshifter' };
    const copyOfToken = { ...battlefieldCard(2, 'Shapeshifter Token'), destroyOnZoneChange: true, copyOf: 'Shapeshifter Token' };
    const persistent = battlefieldCard(3, 'Shapeshifter Token');
    const unknownToken = { ...battlefieldCard(4, 'Oddity Token'), destroyOnZoneChange: true };
    const copyOfCard = { ...battlefieldCard(5, 'Bear'), destroyOnZoneChange: true, copyOf: 'Bear' };
    const cloneOfCard = { ...battlefieldCard(6, 'Bear'), destroyOnZoneChange: true };
    const { result } = renderMetadata({
      battlefieldCards: [shifter, copyOfToken, persistent, unknownToken, copyOfCard, cloneOfCard],
    });
    await waitFor(() => expect(result.current.tokenArtFor(shifter)?.scryfallId).toBe('shifter-art'));
    expect(catalog.resolveTokenArt).toHaveBeenCalledWith(expect.objectContaining({ types: 'Creature Shapeshifter' }));
    expect(result.current.tokenArtFor(copyOfToken)?.scryfallId).toBe('shifter-art');
    expect(result.current.tokenArtFor(persistent)?.scryfallId).toBe('shifter-art');
    expect(result.current.tokenArtFor(unknownToken)).toEqual({ scryfallId: undefined, basePT: undefined });
    expect(result.current.tokenArtFor(copyOfCard)).toBeUndefined();
    expect(result.current.tokenArtFor(cloneOfCard)).toBeUndefined();
  });
});
