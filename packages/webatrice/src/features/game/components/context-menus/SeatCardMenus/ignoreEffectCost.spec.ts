import { ignoreSearchBanCost } from './ignoreEffectCost';

const ARBITER = 'Players can\'t search libraries. Any player may pay {2} for that player to ignore this effect until end of turn.';

describe('ignoreSearchBanCost', () => {
  it('reads the amount from a search ban any player may pay to ignore', () => {
    expect(ignoreSearchBanCost(ARBITER)).toBe('{2}');
    expect(ignoreSearchBanCost(`Flash\n${ARBITER.replace('\'', '\u2019')}`)).toBe('{2}');
  });

  it('is null for a ban without a payment, a payment that is not mana, another effect, and no text', () => {
    expect(ignoreSearchBanCost('Players can\'t search libraries.')).toBeNull();
    expect(ignoreSearchBanCost(ARBITER.replace('pay {2}', 'sacrifice a permanent'))).toBeNull();
    expect(ignoreSearchBanCost(
      'Enchanted creature can\'t attack or block. That creature\'s controller may sacrifice a permanent for that player '
      + 'to ignore this effect until end of turn.',
    )).toBeNull();
    expect(ignoreSearchBanCost(undefined)).toBeNull();
  });
});
