import type { BattlefieldCardViewModel } from '../../ui/PlayerBoard/playerBoard.types';

import { attachmentLinks } from './attachmentLinks';

const card = (
  id: number,
  name: string,
  extra: Partial<BattlefieldCardViewModel> = {},
): BattlefieldCardViewModel => ({
  id: String(id),
  name,
  scryfallId: '',
  slot: { row: 0, col: 0 },
  subSlot: 0,
  tapped: false,
  ...extra,
});

const attachedTo = (hostId: number, playerId: number): Partial<BattlefieldCardViewModel> => ({
  attachTargetCardId: hostId,
  attachTargetPlayerId: playerId,
});

describe('attachmentLinks', () => {
  it('sorts the names of two children attached to one host case-insensitively', () => {
    const links = attachmentLinks([
      card(1, 'Host'),
      card(2, 'Zephyr Aura', attachedTo(1, 7)),
      card(3, 'aura of might', attachedTo(1, 7)),
    ], 7);
    expect(links.get('1')).toEqual({ attachedNames: ['aura of might', 'Zephyr Aura'] });
  });

  it('ignores a child attached to another player', () => {
    const links = attachmentLinks([card(1, 'Host'), card(2, 'Their Aura', attachedTo(1, 8))], 7);
    expect(links.get('1')).toBeUndefined();
    expect(links.get('2')).toBeUndefined();
  });

  it('has no entry for an unattached card', () => {
    expect(attachmentLinks([card(1, 'Bear')], 7).get('1')).toBeUndefined();
  });

  it('reports the host of an attached card', () => {
    const links = attachmentLinks([card(1, 'Bear'), card(2, 'Aura', attachedTo(1, 7))], 7);
    expect(links.get('2')).toEqual({ attachedNames: [], attachedToName: 'Bear' });
  });

  it('leaves attachedToName undefined when the host is gone', () => {
    const links = attachmentLinks([card(2, 'Aura', attachedTo(99, 7))], 7);
    expect(links.get('2')).toEqual({ attachedNames: [] });
    expect(links.get('2')?.attachedToName).toBeUndefined();
  });

  it('keeps an own card apart from another player\'s attached card with the same id', () => {
    const links = attachmentLinks([
      card(1, 'Bear', { ownerPlayerId: 7 }),
      card(2, 'Forest', { ownerPlayerId: 7 }),
      card(2, 'Their Aura', { ownerPlayerId: 8, ...attachedTo(1, 7) }),
      card(3, 'Growth', { ownerPlayerId: 7, ...attachedTo(2, 7) }),
    ], 7);
    expect(links.get('2')).toEqual({ attachedNames: ['Growth'] });
    expect(links.get('8:2')).toEqual({ attachedNames: [], attachedToName: 'Bear' });
    expect(links.get('3')).toEqual({ attachedNames: [], attachedToName: 'Forest' });
  });
});
