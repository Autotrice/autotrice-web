import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { ServerInfo_CardMana_Refusal, ServerInfo_CardManaSchema } from '@autotrice/sockatrice/generated';

import {
  serverManaIndicator, serverManaIsAuthoritative, serverTapOption, serverTapOptions, serverTapsOnlyForMana,
} from './serverMana';

const summary = (init: MessageInitShape<typeof ServerInfo_CardManaSchema>) => create(ServerInfo_CardManaSchema, init);

describe('serverManaIsAuthoritative', () => {
  it('is true only for a card that carries a summary', () => {
    expect(serverManaIsAuthoritative({ serverMana: summary({}) })).toBe(true);
    expect(serverManaIsAuthoritative({})).toBe(false);
  });
});

describe('serverManaIndicator', () => {
  it('unites the colors of the usable abilities in WUBRG order', () => {
    expect(serverManaIndicator(summary({
      abilities: [{ produces: 'C' }, { produces: 'GW', choose: true }],
    }))).toEqual({ colors: ['W', 'G', 'C'] });
  });

  it('shows what a summoning-sick card will make, and nothing for another refusal', () => {
    expect(serverManaIndicator(summary({
      abilities: [
        { produces: 'G', refusal: ServerInfo_CardMana_Refusal.SUMMONING_SICK },
        { produces: 'R', refusal: ServerInfo_CardMana_Refusal.CONDITION_FALSE },
      ],
    }))).toEqual({ colors: ['G'] });
    expect(serverManaIndicator(summary({
      abilities: [{ produces: 'R', refusal: ServerInfo_CardMana_Refusal.CANNOT_PAY }],
    }))).toEqual({ colors: [], dynamic: true });
  });

  it('counts the mana of one tap, for a fixed run, a multiplier and a choice', () => {
    expect(serverManaIndicator(summary({ abilities: [{ produces: 'CC' }] }))).toMatchObject({ amount: 2 });
    expect(serverManaIndicator(summary({ abilities: [{ produces: 'WU', amount: 2 }] }))).toMatchObject({ amount: 4 });
    expect(serverManaIndicator(summary({ abilities: [{ produces: 'WU', amount: 2, choose: true }] })))
      .toMatchObject({ amount: 2 });
    expect(serverManaIndicator(summary({ abilities: [{ produces: 'G' }] }))).not.toHaveProperty('amount');
  });

  it('marks a board-dependent ability dynamic', () => {
    expect(serverManaIndicator(summary({ abilities: [{ produces: 'G', dynamic: true }] }))).toMatchObject({ dynamic: true });
  });

  it('is nothing with no abilities, and an unknown ring for an unmodelled one', () => {
    expect(serverManaIndicator(summary({}))).toBeNull();
    expect(serverManaIndicator(summary({ unmodelled: true }))).toEqual({ colors: [], dynamic: true });
  });
});

describe('serverTapOptions', () => {
  it('lists one option per ability with its command fields, costs and refusal', () => {
    expect(serverTapOptions(summary({
      abilities: [{
        abilityIndex: 1, abilityKey: 'k', produces: 'WU', choose: true, amount: 2, combination: true,
        differentColors: true, manaCost: '{1}', lifeCost: 1, selfDamage: 2, triggerDamage: 3, sacrificesSelf: true,
        sacrificeCost: 'a creature', restriction: 'only creatures', taps: true, untaps: true,
        refusal: ServerInfo_CardMana_Refusal.WRONG_TIME,
      }],
    }))).toEqual([{
      abilityIndex: 1, abilityKey: 'k', produces: ['W', 'U'], choose: true, amount: 2, combination: true,
      differentColors: true, manaCost: '{1}', lifeCost: 1, selfDamage: 2, triggerDamage: 3, sacrificesSelf: true,
      sacrificeCost: 'a creature', restriction: 'only creatures', dynamic: false, taps: true, untaps: true,
      refusal: ServerInfo_CardMana_Refusal.WRONG_TIME,
    }]);
  });

  it('keeps the server index of the printed ability', () => {
    expect(serverTapOptions(summary({ abilities: [{ produces: 'G' }] }))[0]).toMatchObject({ abilityIndex: -1, abilityKey: '' });
  });
});

describe('serverTapOption', () => {
  const card = summary({ abilities: [{ abilityIndex: 0, produces: 'G' }, { abilityKey: 'grant', produces: 'R' }] });

  it('finds a printed ability by index and a granted one by key', () => {
    expect(serverTapOption(card, 0, undefined)?.produces).toEqual(['G']);
    expect(serverTapOption(card, -1, 'grant')?.produces).toEqual(['R']);
    expect(serverTapOption(card, 1, undefined)).toBeUndefined();
  });
});

describe('serverTapsOnlyForMana', () => {
  it('is true only when every tap-usable ability has a mana cost', () => {
    expect(serverTapsOnlyForMana(summary({ abilities: [{ manaCost: '{1}', taps: true }] }))).toBe(true);
    expect(serverTapsOnlyForMana(summary({ abilities: [{ manaCost: '{1}', taps: true }, { untaps: true }] }))).toBe(true);
    expect(serverTapsOnlyForMana(summary({ abilities: [{ untaps: true }] }))).toBe(false);
    expect(serverTapsOnlyForMana(summary({ abilities: [{ manaCost: '{1}', taps: true }, { taps: true }] }))).toBe(false);
    expect(serverTapsOnlyForMana(summary({ abilities: [{ manaCost: '{1}', taps: true }, { lifeCost: 3 }] }))).toBe(true);
    expect(serverTapsOnlyForMana(summary({ abilities: [{ manaCost: '{G}' }] }))).toBe(false);
    expect(serverTapsOnlyForMana(summary({}))).toBe(false);
  });
});
