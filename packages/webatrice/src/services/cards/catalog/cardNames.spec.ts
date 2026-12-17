import { dexieService } from '../../dexie';
import { findCardName, suggestCardNames } from './cardNames';

vi.mock('../../dexie', () => ({ dexieService: { cards: { where: vi.fn(), count: vi.fn() } } }));

const cards = vi.mocked(dexieService.cards);
const row = (name: string) => ({ name: { value: name } });

function index(methods: Record<string, unknown>) {
  cards.where.mockReturnValue(methods as never);
}

describe('suggestCardNames', () => {
  it('returns names that start with the typed text', async () => {
    const toArray = vi.fn().mockResolvedValue([row('Sol Ring'), row('Sol Talisman')]);
    const limit = vi.fn(() => ({ toArray }));
    const startsWithIgnoreCase = vi.fn(() => ({ limit }));
    index({ startsWithIgnoreCase });
    expect(await suggestCardNames(' sol ', 5)).toEqual(['Sol Ring', 'Sol Talisman']);
    expect(startsWithIgnoreCase).toHaveBeenCalledWith('sol');
    expect(limit).toHaveBeenCalledWith(5);
  });

  it('suggests nothing for empty input or an unreadable database', async () => {
    expect(await suggestCardNames('  ')).toEqual([]);
    cards.where.mockImplementation(() => {
      throw new Error('closed');
    });
    expect(await suggestCardNames('sol')).toEqual([]);
  });
});

describe('findCardName', () => {
  const lookup = (found: unknown) => index({ equalsIgnoreCase: () => ({ first: () => Promise.resolve(found) }) });

  it('finds a card ignoring case and returns its own spelling', async () => {
    lookup(row('Sol Ring'));
    expect(await findCardName('sol ring')).toEqual({ status: 'found', name: 'Sol Ring' });
  });

  it('says missing when the database has cards but not this one', async () => {
    lookup(undefined);
    cards.count.mockResolvedValue(10);
    expect(await findCardName('Nobody Home')).toEqual({ status: 'missing' });
  });

  it('says unknown when the database is empty', async () => {
    lookup(undefined);
    cards.count.mockResolvedValue(0);
    expect(await findCardName('Sol Ring')).toEqual({ status: 'unknown' });
  });
});
