import type { ActionId } from '@app/feature-widgets/shortcuts';
import { catalogT } from '../../../__test-utils__/catalogT';
import menuText from '../menus.i18n.json';
import zoneText from '../../../dialogs/shared/zoneLabels.i18n.json';
import seatCardText from '../../ui/SeatCard/SeatCard.i18n.json';

import { counterColorForId } from '../../ui/SeatCard/counterColors';
import {
  buildCardContextMenu,
  buildOpponentCardMenu,
  type BuildCardContextMenuArgs,
  type BuildOpponentCardMenuArgs,
} from './cardContextMenu.model';
import type { ContextMenuItem as CardMenuItem } from '../ContextMenu/ContextMenu';

const menuShortcut = (id: ActionId) => ({ shortcut: `<${id}>`, keyShortcuts: '' });
const t = catalogT(menuText, zoneText, seatCardText);

function makeArgs(overrides: Partial<BuildCardContextMenuArgs> = {}): BuildCardContextMenuArgs {
  const handler = () => vi.fn();
  return {
    t,
    menuShortcut,
    faceDown: false,
    doesntUntap: false,
    isAttached: false,
    onTapUntap: handler(),
    onFlip: handler(),
    onPeek: handler(),
    onSkipUntapping: handler(),
    onClone: handler(),
    onSetAnnotation: handler(),
    onSetDamage: handler(),
    onClearDamage: handler(),
    onDestroy: handler(),
    onMoveToTop: handler(),
    onMoveToBottom: handler(),
    onMoveToTable: handler(),
    onMoveToHand: handler(),
    onMoveToGrave: handler(),
    onMoveToExile: handler(),
    onMoveToXCardsFromTop: handler(),
    onIncP: handler(),
    onDecP: handler(),
    onFlowP: handler(),
    onIncT: handler(),
    onDecT: handler(),
    onFlowT: handler(),
    onIncPT: handler(),
    onDecPT: handler(),
    onSetPT: handler(),
    onResetPT: handler(),
    onAttachToCard: handler(),
    onUnattach: handler(),
    onDrawArrow: handler(),
    onReduceLifeByPower: handler(),
    onSelectAll: handler(),
    onSelectRow: handler(),
    onAddCardCounter: handler(),
    onSetCardCounter: handler(),
    onAddCardCounters: handler(),
    onReportIssue: handler(),
    ...overrides,
  };
}

function tree(items: CardMenuItem[], depth = 0): string[] {
  return items.flatMap((item) => {
    const pad = '  '.repeat(depth);
    if ('divider' in item) {
      return [`${pad}---`];
    }
    const line = [
      item.label,
      item.shortcut ? `[${item.shortcut}]` : '',
      item.checked ? '✓' : '',
      item.swatch ? `(${item.swatch})` : '',
    ].filter(Boolean).join(' ');
    return [`${pad}${line}`, ...(item.submenu ? tree(item.submenu, depth + 1) : [])];
  });
}

const find = (items: CardMenuItem[], ...path: string[]): Exclude<CardMenuItem, { divider: true }> => {
  let level = items;
  let found: CardMenuItem | undefined;
  for (const label of path) {
    found = level.find((i) => !('divider' in i) && i.label === label);
    if (!found || 'divider' in found) {
      throw new Error(`no menu row ${path.join(' > ')}`);
    }
    level = found.submenu ?? [];
  }
  return found as Exclude<CardMenuItem, { divider: true }>;
};

describe('buildCardContextMenu', () => {
  it('builds the own face-up battlefield card menu', () => {
    expect(tree(buildCardContextMenu(makeArgs()))).toEqual([
      'Tap / Untap [<game.tapCard>]',
      'Skip untapping [<game.doesntUntap>]',
      'Turn Over [<game.flipCard>]',
      '---',
      'Clone [<game.cloneCard>]',
      'Move to',
      '  Top of library in random order [<game.moveSelectedToLibraryTop>]',
      '  X cards from the top of library...',
      '  Bottom of library in random order [<game.moveSelectedToLibraryBottom>]',
      '  ---',
      '  Table [<game.moveSelectedToBattlefield>]',
      '  Hand [<game.moveSelectedToHand>]',
      '  ---',
      '  Graveyard [<game.moveSelectedToGrave>]',
      '  Exile [<game.moveSelectedToExile>]',
      '---',
      'Attach to card... [<game.attachCard>]',
      'Draw arrow... [<game.drawArrow>]',
      '---',
      'Power / toughness',
      '  Increase power [<game.incP>]',
      '  Decrease power [<game.decP>]',
      '  Increase power and decrease toughness [<game.flowP>]',
      '  ---',
      '  Increase toughness [<game.incT>]',
      '  Decrease toughness [<game.decT>]',
      '  Decrease power and increase toughness [<game.flowT>]',
      '  ---',
      '  Increase power and toughness [<game.incPT>]',
      '  Decrease power and toughness [<game.decPT>]',
      '  ---',
      '  Set power and toughness... [<game.setCardPT>]',
      '  Reset power and toughness [<game.resetPT>]',
      'Set annotation... [<game.setAnnotation>]',
      'Set damage...',
      'Clear damage',
      '---',
      'Reduce life by power [<game.reduceLifeByPower>]',
      '---',
      'Select All [<game.selectAllBattlefield>]',
      'Select Row [<game.selectRowBattlefield>]',
      '---',
      'Card counters',
      '  Add +1/+1 counter',
      '  Add -1/-1 counter',
      '  Add loyalty counter',
      '  Add defense counter',
      '  Add lore counter',
      '  Add charge counter',
      '  Add shield counter',
      '  Add stun counter',
      '  Add time counter',
      '  Add finality counter',
      '  Add oil counter',
      '  ---',
      '  Add several counters',
      '    +1/+1 counters...',
      '    -1/-1 counters...',
      '    loyalty counters...',
      '    defense counters...',
      '    lore counters...',
      '    charge counters...',
      '    shield counters...',
      '    stun counters...',
      '    time counters...',
      '    finality counters...',
      '    oil counters...',
      '  Set typed counters',
      '    +1/+1 counters...',
      '    -1/-1 counters...',
      '    loyalty counters...',
      '    defense counters...',
      '    lore counters...',
      '    charge counters...',
      '    shield counters...',
      '    stun counters...',
      '    time counters...',
      '    finality counters...',
      '    oil counters...',
      '  Generic counters (A–F)',
      ...['A', 'B', 'C', 'D', 'E', 'F'].flatMap((letter, i) => [
        ...(i > 0 ? ['    ---'] : []),
        `    Add counter (${letter}) [<game.addCounter${letter}>] (${counterColorForId(i)})`,
        `    Set counters (${letter})... [<game.setCounter${letter}>] (${counterColorForId(i)})`,
      ]),
      '---',
      'Report issue',
    ]);
  });

  it('labels oil in the add-counter submenu like the other counters', () => {
    const rows = tree(buildCardContextMenu(makeArgs()));
    expect(rows).toContain('  Add oil counter');
  });

  it('surfaces active card counters with remove and set actions at the top of Card counters', () => {
    const onRemoveCardCounter = vi.fn();
    const onSetCardCounter = vi.fn();
    const items = buildCardContextMenu(makeArgs({
      existingCounters: [
        { id: 102, counterType: 'loyalty', value: 3 },
        { id: 0, value: 2 },
        { id: 100, counterType: '+1/+1', value: 0 },
      ],
      onRemoveCardCounter,
      onSetCardCounter,
    }));
    const lines = tree(items);
    const start = lines.indexOf('Card counters') + 1;
    expect(lines.slice(start, start + 6)).toEqual([
      '  Remove loyalty counter',
      '  Set loyalty counters...',
      `  Remove A counter (${counterColorForId(0)})`,
      `  Set A counters... (${counterColorForId(0)})`,
      '  ---',
      '  Add +1/+1 counter',
    ]);
    const countersMenu = items.find((i) => 'label' in i && i.label === 'Card counters') as { submenu: CardMenuItem[] };
    find(countersMenu.submenu, 'Remove loyalty counter').onClick?.();
    expect(onRemoveCardCounter).toHaveBeenCalledWith(102);
    find(countersMenu.submenu, 'Set loyalty counters...').onClick?.();
    expect(onSetCardCounter).toHaveBeenCalledWith(102);
  });

  it('enables Clear damage and offers Destroy only while damage is lethal', () => {
    const marked = tree(buildCardContextMenu(makeArgs({ damage: 2 })));
    expect(marked).toContain('Clear damage');
    expect(marked).not.toContain('Destroy');
    const lethal = tree(buildCardContextMenu(makeArgs({ damage: 3, lethalDamage: true })));
    expect(lethal).toContain('Destroy');
  });

  it('offers Change art after Set annotation for a face-up card with a handler, and not for a face-down one', () => {
    const onChangeArt = vi.fn();
    const lines = tree(buildCardContextMenu(makeArgs({ onChangeArt })));
    expect(lines.indexOf('Change art…')).toBe(lines.indexOf('Set annotation... [<game.setAnnotation>]') + 1);
    const item = buildCardContextMenu(makeArgs({ onChangeArt })).find((i) => !('divider' in i) && i.label === 'Change art…');
    (item as { onClick: () => void }).onClick();
    expect(onChangeArt).toHaveBeenCalledTimes(1);
    expect(tree(buildCardContextMenu(makeArgs({ onChangeArt, faceDown: true })))).not.toContain('Change art…');
    expect(tree(buildCardContextMenu(makeArgs()))).not.toContain('Change art…');
  });

  it('wires the damage rows to their handlers', () => {
    const args = makeArgs({ damage: 3, lethalDamage: true });
    const items = buildCardContextMenu(args);
    const find = (label: string) => items.find((i) => 'label' in i && i.label === label) as CardMenuItem & { onClick: () => void };
    find('Set damage...').onClick();
    find('Clear damage').onClick();
    find('Destroy').onClick();
    expect(args.onSetDamage).toHaveBeenCalledOnce();
    expect(args.onClearDamage).toHaveBeenCalledOnce();
    expect(args.onDestroy).toHaveBeenCalledOnce();
  });

  it('offers Phase out, or Phase in once the card is phased out, and calls the toggle', () => {
    const onTogglePhasedOut = vi.fn();
    const out = buildCardContextMenu(makeArgs({ onTogglePhasedOut }));
    find(out, 'Phase out').onClick?.();
    expect(onTogglePhasedOut).toHaveBeenCalledOnce();
    const phased = buildCardContextMenu(makeArgs({ onTogglePhasedOut, phasedOut: true }));
    expect(tree(phased)).toContain('Phase in');
    expect(tree(phased)).not.toContain('Phase out');
  });

  it('adds peek and the face-up label for a face-down card, unattach for an attached one, and checks skip-untapping', () => {
    const rows = tree(buildCardContextMenu(makeArgs({ faceDown: true, isAttached: true, doesntUntap: true })));
    expect(rows.slice(0, 4)).toEqual([
      'Tap / Untap [<game.tapCard>]',
      'Skip untapping [<game.doesntUntap>] ✓',
      'Turn Over (face up) [<game.flipCard>]',
      'Peek at card face [<game.peekCard>]',
    ]);
    expect(rows).toContain('Unattach [<game.unattachCard>]');
    expect(rows.indexOf('Unattach [<game.unattachCard>]')).toBe(rows.indexOf('Attach to card... [<game.attachCard>]') + 1);
  });

  it('offers Turn Face Up (pay cost) only when faceDown is true and onTurnFaceUpPaid is provided', () => {
    const onTurnFaceUpPaid = vi.fn();
    const faceDownMenu = buildCardContextMenu(makeArgs({ faceDown: true, onTurnFaceUpPaid }));
    const downRows = tree(faceDownMenu);
    expect(downRows.slice(2, 5)).toEqual([
      'Turn Over (face up) [<game.flipCard>]',
      'Turn Face Up (pay cost)',
      'Peek at card face [<game.peekCard>]',
    ]);
    find(faceDownMenu, 'Turn Face Up (pay cost)').onClick!();
    expect(onTurnFaceUpPaid).toHaveBeenCalledOnce();

    const faceUpRows = tree(buildCardContextMenu(makeArgs({ faceDown: false, onTurnFaceUpPaid })));
    expect(faceUpRows).not.toContain('Turn Face Up (pay cost)');
  });

  it('appends related-card items after a divider, and nothing for an empty list', () => {
    const token: CardMenuItem = { label: 'Token: 1/1 Soldier' };
    expect(tree(buildCardContextMenu(makeArgs({ tokenItems: [token] }))).slice(-4))
      .toEqual(['---', 'Token: 1/1 Soldier', '---', 'Report issue']);
    expect(tree(buildCardContextMenu(makeArgs({ tokenItems: [] }))).slice(-3))
      .toEqual([expect.stringMatching(/^ {4}Set counters \(F\)/), '---', 'Report issue']);
  });

  it('places "View related cards" between Card counters and the token items', () => {
    const rows = tree(buildCardContextMenu(makeArgs({
      relatedViewItems: [{ divider: true }, { label: 'View related cards', submenu: [{ label: 'Spark Elemental' }] }],
      tokenItems: [{ label: 'Token: 1/1 Soldier' }],
    })));
    expect(rows.slice(-7)).toEqual(['---', 'View related cards', '  Spark Elemental', '---', 'Token: 1/1 Soldier', '---', 'Report issue']);
  });

  it('offers Select All Tapped after Select All and Select Same Name after Select Row only with their callbacks', () => {
    const onSelectAllTapped = vi.fn();
    const onSelectSameName = vi.fn();
    const menu = buildCardContextMenu(makeArgs({ onSelectAllTapped, onSelectSameName }));
    const rows = tree(menu);
    const all = rows.indexOf('Select All [<game.selectAllBattlefield>]');
    expect(rows.slice(all, all + 4)).toEqual([
      'Select All [<game.selectAllBattlefield>]',
      'Select All Tapped',
      'Select Row [<game.selectRowBattlefield>]',
      'Select Same Name',
    ]);
    find(menu, 'Select All Tapped').onClick!();
    find(menu, 'Select Same Name').onClick!();
    expect(onSelectAllTapped).toHaveBeenCalledOnce();
    expect(onSelectSameName).toHaveBeenCalledOnce();

    const plain = tree(buildCardContextMenu(makeArgs()));
    expect(plain).not.toContain('Select All Tapped');
    expect(plain).not.toContain('Select Same Name');
  });

  it('wires each row to its handler, passing the counter slot', () => {
    const args = makeArgs();
    const menu = buildCardContextMenu(args);
    find(menu, 'Move to', 'Graveyard').onClick!();
    find(menu, 'Power / toughness', 'Increase power and decrease toughness').onClick!();
    find(menu, 'Card counters', 'Generic counters (A–F)', 'Add counter (C)').onClick!();
    find(menu, 'Card counters', 'Generic counters (A–F)', 'Set counters (E)...').onClick!();
    find(menu, 'Report issue').onClick!();

    expect(args.onMoveToGrave).toHaveBeenCalledTimes(1);
    expect(args.onFlowP).toHaveBeenCalledTimes(1);
    expect(args.onAddCardCounter).toHaveBeenCalledWith(2);
    expect(args.onSetCardCounter).toHaveBeenCalledWith(4);
    expect(args.onReportIssue).toHaveBeenCalledTimes(1);
    find(menu, 'Card counters', 'Add shield counter').onClick!();
    expect(args.onAddCardCounter).toHaveBeenCalledWith(106);
    find(menu, 'Card counters', 'Add several counters', '+1/+1 counters...').onClick!();
    expect(args.onAddCardCounters).toHaveBeenCalledWith(expect.any(Number), '+1/+1');
  });
});

describe('buildOpponentCardMenu', () => {
  const opponentArgs = (overrides: Partial<BuildOpponentCardMenuArgs> = {}): BuildOpponentCardMenuArgs => ({
    t,
    menuShortcut,
    onDrawArrow: vi.fn(),
    onClone: vi.fn(),
    onReduceLifeByPower: vi.fn(),
    onSelectAll: vi.fn(),
    onSelectRow: vi.fn(),
    onReportIssue: vi.fn(),
    ...overrides,
  });

  it('offers only the actions that leave the other player\'s cards alone', () => {
    expect(tree(buildOpponentCardMenu(opponentArgs()))).toEqual([
      'Draw arrow... [<game.drawArrow>]',
      'Clone [<game.cloneCard>]',
      '---',
      'Reduce life by power [<game.reduceLifeByPower>]',
      '---',
      'Select All [<game.selectAllBattlefield>]',
      'Select Row [<game.selectRowBattlefield>]',
      '---',
      'Report issue',
    ]);
  });

  it('never offers counter add, remove or set on an opponent card', () => {
    const rows = tree(buildOpponentCardMenu(opponentArgs()));
    expect(rows.filter((r) => /counter/i.test(r))).toEqual([]);
  });

  it('ends with the related-card views, then the token items after a divider', () => {
    const rows = tree(buildOpponentCardMenu(opponentArgs({
      relatedViewItems: [{ divider: true }, { label: 'View related cards' }],
      tokenItems: [{ label: 'Token: 0/1 Plant' }],
    })));
    expect(rows.slice(-7)).toEqual([
      'Select Row [<game.selectRowBattlefield>]', '---', 'View related cards', '---', 'Token: 0/1 Plant', '---', 'Report issue',
    ]);
    expect(tree(buildOpponentCardMenu(opponentArgs({ tokenItems: [] }))).slice(-3))
      .toEqual(['Select Row [<game.selectRowBattlefield>]', '---', 'Report issue']);
  });

  it('puts the card\'s own actions first', () => {
    const rows = tree(buildOpponentCardMenu(opponentArgs({ abilityItems: [{ label: 'Pay {2}' }] })));
    expect(rows.slice(0, 2)).toEqual(['Pay {2}', '---']);
    expect(tree(buildOpponentCardMenu(opponentArgs({ abilityItems: [] })))).toEqual(tree(buildOpponentCardMenu(opponentArgs())));
  });

  it('wires each row to its handler', () => {
    const args = opponentArgs();
    const menu = buildOpponentCardMenu(args);
    for (const label of ['Draw arrow...', 'Clone', 'Reduce life by power', 'Select All', 'Select Row', 'Report issue']) {
      find(menu, label).onClick!();
    }
    const handlers = [args.onDrawArrow, args.onClone, args.onReduceLifeByPower, args.onSelectAll, args.onSelectRow, args.onReportIssue];
    for (const handler of handlers) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });
});
