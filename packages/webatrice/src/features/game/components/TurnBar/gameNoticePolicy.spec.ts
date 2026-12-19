import { Event_GameLogNotice_NoticeType as N } from '@autotrice/sockatrice/generated';

import { policyForGameNotice } from './gameNoticePolicy';

describe('policyForGameNotice (server rules notices)', () => {
  it.each([
    [N.MANA_REFUSED, 'actor', 'warning'],
    [N.UNDO_MANA_FAILED, 'actor', 'warning'],
    [N.TRIGGER_FLOOD_CAPPED, 'all', 'info'],
  ])('notice %s is a toast (%s, %s)', (type, audience, severity) => {
    expect(policyForGameNotice(type)).toEqual({ tier: 'toast', audience, toastSeverity: severity });
  });

  it.each([
    N.EOT_BUFFS_CLEARED, N.SPELL_COUNTERED, N.ENTERED_TAPPED, N.PHASED_OUT, N.PHASED_IN, N.ENTERED_ATTACKING, N.MANA_ADDED, N.MANA_UNDONE,
    N.COMBAT_REFUSED, N.COMBAT_DAMAGE_DEALT, N.COMBAT_DAMAGE_UNDONE,
  ])('notice %s is log-only', (type) => {
    expect(policyForGameNotice(type).tier).toBe('log');
  });
});
