import { games } from '@cockatrice/datatrice';

import { storageEditConflict, storageEditDraft, storageEditKind, type DeckStorageEdit } from './deckStorageEdits';
import type { HydratedDeck } from './types';

const cod = ({ name = 'Deck', banner = 'Island', tags = ['Ramp'], playmat, cards = '<card number="4" name="Swamp"/>' }: {
  name?: string;
  banner?: string;
  tags?: string[];
  playmat?: string;
  cards?: string;
} = {}) =>
  '<cockatrice_deck version="1">'
  + `<deckname>${name}</deckname><bannerCard providerId="">${banner}</bannerCard>`
  + (playmat === undefined ? '' : `<playmatCard>${playmat}</playmatCard>`)
  + `<tags>${tags.map((tag) => `<tag>${tag}</tag>`).join('')}</tags>`
  + `<zone name="main">${cards}</zone></cockatrice_deck>`;

const deck = (patch: Partial<HydratedDeck> = {}): HydratedDeck => ({
  name: 'Deck', format: 'modern', meta: { v: 1, updatedAt: '' }, cards: [], ...patch,
});

describe('storageEditKind', () => {
  it('round-trips every edit kind', () => {
    const edits: DeckStorageEdit[] = [{ name: 'New' }, { tags: ['Ramp'] }, { banner: null }, { playmat: null }];
    expect(edits.map(storageEditKind)).toEqual(['rename', 'tags', 'banner', 'playmat']);
  });
});

describe('storageEditDraft', () => {
  it('reads the playmat stored on the deck', () => {
    const playmatXml = '<playmatCard providerId="p1" zoom="1.5000">Island</playmatCard>';
    expect(storageEditDraft('playmat', deck({ playmatXml }), 'Fallback')).toEqual({
      playmat: { cardName: 'Island', cardProviderId: 'p1', params: { ...games.DEFAULT_PLAYMAT_PARAMS, zoom: 1.5 } },
    });
    expect(storageEditDraft('playmat', deck(), 'Fallback')).toEqual({ playmat: null });
  });
});

describe('storageEditConflict', () => {
  it('finds no conflict when the stored file is unchanged', () => {
    expect(storageEditConflict(cod(), cod(), { name: 'New' })).toBe(false);
  });

  it('refuses when the card list changed elsewhere, whatever is being edited', () => {
    const changed = cod({ cards: '<card number="3" name="Swamp"/>' });
    expect(storageEditConflict(cod(), changed, { name: 'New' })).toBe(true);
    expect(storageEditConflict(cod(), changed, { tags: [] })).toBe(true);
    expect(storageEditConflict(cod(), changed, { banner: null })).toBe(true);
    expect(storageEditConflict(cod(), changed, { playmat: null })).toBe(true);
  });

  it('refuses when the field being edited changed elsewhere', () => {
    expect(storageEditConflict(cod(), cod({ name: 'Renamed' }), { name: 'Mine' })).toBe(true);
    expect(storageEditConflict(cod(), cod({ tags: ['Burn'] }), { tags: ['Mine'] })).toBe(true);
    expect(storageEditConflict(cod(), cod({ banner: 'Swamp' }), { banner: null })).toBe(true);
    expect(storageEditConflict(cod(), cod({ playmat: 'Swamp' }), { playmat: null })).toBe(true);
  });

  it('lets an edit through when only another field changed, since only the edited element is patched', () => {
    expect(storageEditConflict(cod(), cod({ tags: ['Burn'] }), { name: 'Mine' })).toBe(false);
    expect(storageEditConflict(cod(), cod({ name: 'Renamed' }), { banner: null })).toBe(false);
    expect(storageEditConflict(cod(), cod({ playmat: 'Swamp' }), { tags: ['Mine'] })).toBe(false);
  });
});
