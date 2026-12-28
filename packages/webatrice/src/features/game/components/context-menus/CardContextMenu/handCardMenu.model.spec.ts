import type { ActionId } from '@app/feature-widgets/shortcuts';
import { catalogT } from '../../../__test-utils__/catalogT';
import menuText from '../menus.i18n.json';
import zoneText from '../../../dialogs/shared/zoneLabels.i18n.json';

import type { ContextMenuItem as CardMenuItem } from '../ContextMenu/ContextMenu';
import { buildHandOrZoneCardMenu, type BuildHandOrZoneCardMenuArgs } from './handCardMenu.model';

const menuShortcut = (id: ActionId) => ({ shortcut: `<${id}>`, keyShortcuts: '' });
const t = catalogT(menuText, zoneText);

function makeArgs(overrides: Partial<BuildHandOrZoneCardMenuArgs> = {}): BuildHandOrZoneCardMenuArgs {
  return {
    t,
    menuShortcut,
    source: 'hand',
    canModify: true,
    revealTargets: [{ playerId: 2, name: 'Bob' }, { playerId: 3, name: 'Cy' }],
    onPlay: vi.fn(),
    onPlayFaceDown: vi.fn(),
    onReveal: vi.fn(),
    onClone: vi.fn(),
    onCopy: vi.fn(),
    onMove: vi.fn(),
    onDrawArrow: vi.fn(),
    onSelectAll: vi.fn(),
    ...overrides,
  };
}

function tree(items: CardMenuItem[], depth = 0): string[] {
  return items.flatMap((item) => {
    const pad = '  '.repeat(depth);
    if ('divider' in item) {
      return [`${pad}---`];
    }
    const line = [item.label, item.shortcut ? `[${item.shortcut}]` : ''].filter(Boolean).join(' ');
    return [`${pad}${line}`, ...(item.submenu ? tree(item.submenu, depth + 1) : [])];
  });
}

function find(items: CardMenuItem[], ...path: string[]): Exclude<CardMenuItem, { divider: true }> {
  let level = items;
  let found: Exclude<CardMenuItem, { divider: true }> | undefined;
  for (const label of path) {
    found = level.find((i): i is Exclude<CardMenuItem, { divider: true }> => 'label' in i && i.label === label);
    if (!found) {
      throw new Error(`no item ${label}`);
    }
    level = found.submenu ?? [];
  }
  return found!;
}

const RELATED: CardMenuItem[] = [{ divider: true }, { label: 'View related cards', submenu: [{ label: 'Spark' }] }];
const TOKENS: CardMenuItem[] = [{ label: 'Token: 1/1 Soldier' }];

describe('buildHandOrZoneCardMenu', () => {
  it('builds desktop\'s hand card menu', () => {
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ relatedViewItems: RELATED, tokenItems: TOKENS })))).toMatchInlineSnapshot(`
      [
        "Play [<game.playCard>]",
        "Play Face Down [<game.playCardFaceDown>]",
        "Reveal to...",
        "  All players [<game.revealSelectedToAll>]",
        "  ---",
        "  Bob",
        "  Cy",
        "---",
        "Clone [<game.cloneCard>]",
        "Copy [<game.copyCard>]",
        "Move to",
        "  Top of library in random order [<game.moveSelectedToLibraryTop>]",
        "  X cards from the top of library...",
        "  Bottom of library in random order [<game.moveSelectedToLibraryBottom>]",
        "  ---",
        "  Table [<game.moveSelectedToBattlefield>]",
        "  ---",
        "  Hand [<game.moveSelectedToHand>]",
        "  ---",
        "  Graveyard [<game.moveSelectedToGrave>]",
        "  ---",
        "  Exile [<game.moveSelectedToExile>]",
        "---",
        "Draw arrow... [<game.drawArrow>]",
        "---",
        "Select All [<game.selectAllBattlefield>]",
        "---",
        "View related cards",
        "  Spark",
        "---",
        "Token: 1/1 Soldier",
      ]
    `);
  });

  it('drops Draw arrow and the token actions in a library or sideboard view, and adds Select Column', () => {
    const rows = tree(buildHandOrZoneCardMenu(makeArgs({
      source: 'zoneView',
      onSelectColumn: vi.fn(),
      relatedViewItems: RELATED,
      tokenItems: TOKENS,
    })));
    expect(rows).not.toContain('Draw arrow... [<game.drawArrow>]');
    expect(rows).not.toContain('Token: 1/1 Soldier');
    expect(rows.slice(-6)).toEqual([
      '---',
      'Select All [<game.selectAllBattlefield>]',
      'Select Column [<game.selectColumnBattlefield>]',
      '---',
      'View related cards',
      '  Spark',
    ]);
  });

  it('lists "All players" even with nobody else seated', () => {
    const menu = buildHandOrZoneCardMenu(makeArgs({ revealTargets: [] }));
    expect(tree(find(menu, 'Reveal to...').submenu ?? [])).toEqual(['All players [<game.revealSelectedToAll>]', '---']);
  });

  it('reveals to every player with -1 and to one player by id', () => {
    const args = makeArgs();
    const menu = buildHandOrZoneCardMenu(args);
    find(menu, 'Reveal to...', 'All players').onClick?.();
    find(menu, 'Reveal to...', 'Cy').onClick?.();
    find(menu, 'Move to', 'X cards from the top of library...').onClick?.();
    expect(vi.mocked(args.onReveal).mock.calls).toEqual([[-1], [3]]);
    expect(args.onMove).toHaveBeenCalledWith('libraryXFromTop');
  });

  it('is the read-only branch without write access', () => {
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, relatedViewItems: RELATED })))).toEqual([
      'Draw arrow... [<game.drawArrow>]',
      '---',
      'Clone [<game.cloneCard>]',
      'Copy [<game.copyCard>]',
      '---',
      'Select All [<game.selectAllBattlefield>]',
      '---',
      'View related cards',
      '  Spark',
    ]);
  });

  it('places Copy directly after Clone in both branches and calls onCopy', () => {
    const onCopy = vi.fn();
    const menu = buildHandOrZoneCardMenu(makeArgs({ onCopy }));
    const rows = tree(menu);
    const cloneAt = rows.indexOf('Clone [<game.cloneCard>]');
    expect(rows.slice(cloneAt, cloneAt + 2)).toEqual(['Clone [<game.cloneCard>]', 'Copy [<game.copyCard>]']);
    find(menu, 'Copy').onClick?.();
    expect(onCopy).toHaveBeenCalledTimes(1);

    const readOnlyRows = tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, onCopy })));
    const readOnlyCloneAt = readOnlyRows.indexOf('Clone [<game.cloneCard>]');
    expect(readOnlyRows.slice(readOnlyCloneAt, readOnlyCloneAt + 2)).toEqual(['Clone [<game.cloneCard>]', 'Copy [<game.copyCard>]']);
  });

  it('omits Copy when onCopy is undefined', () => {
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ onCopy: undefined })))).not.toContain('Copy [<game.copyCard>]');
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, onCopy: undefined })))).not.toContain('Copy [<game.copyCard>]');
  });

  it('places playFlipsideItem right after Play Face Down in hand and hides it in zone views or read-only mode', () => {
    const flipItem: CardMenuItem = { label: 'Play "Malakir Mire"', onClick: vi.fn() };
    const handRows = tree(buildHandOrZoneCardMenu(makeArgs({ playFlipsideItem: flipItem })));
    expect(handRows.slice(0, 3)).toEqual([
      'Play [<game.playCard>]',
      'Play Face Down [<game.playCardFaceDown>]',
      'Play "Malakir Mire"',
    ]);
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ source: 'zoneView', playFlipsideItem: flipItem }))))
      .not.toContain('Play "Malakir Mire"');
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, playFlipsideItem: flipItem }))))
      .not.toContain('Play "Malakir Mire"');
  });

  it('places Cast Face Down (Morph/Disguise) right after Play Face Down in hand and hides it in zone views or read-only mode', () => {
    const onCastFaceDown = vi.fn();
    const handRows = tree(buildHandOrZoneCardMenu(makeArgs({ onCastFaceDown })));
    expect(handRows.slice(0, 3)).toEqual([
      'Play [<game.playCard>]',
      'Play Face Down [<game.playCardFaceDown>]',
      'Cast Face Down (Morph/Disguise)',
    ]);
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ source: 'zoneView', onCastFaceDown }))))
      .not.toContain('Cast Face Down (Morph/Disguise)');
    expect(tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, onCastFaceDown }))))
      .not.toContain('Cast Face Down (Morph/Disguise)');
  });

  it('places Select Same Name directly after Select All in both branches only when a callback is given', () => {
    const onSelectSameName = vi.fn();
    const editable = tree(buildHandOrZoneCardMenu(makeArgs({ onSelectSameName })));
    const all = editable.indexOf('Select All [<game.selectAllBattlefield>]');
    expect(editable.slice(all, all + 2)).toEqual(['Select All [<game.selectAllBattlefield>]', 'Select Same Name']);
    find(buildHandOrZoneCardMenu(makeArgs({ onSelectSameName })), 'Select Same Name').onClick?.();
    expect(onSelectSameName).toHaveBeenCalledOnce();

    const readOnly = tree(buildHandOrZoneCardMenu(makeArgs({ canModify: false, onSelectSameName })));
    const readOnlyAll = readOnly.indexOf('Select All [<game.selectAllBattlefield>]');
    expect(readOnly.slice(readOnlyAll, readOnlyAll + 2)).toEqual([
      'Select All [<game.selectAllBattlefield>]',
      'Select Same Name',
    ]);

    expect(tree(buildHandOrZoneCardMenu(makeArgs()))).not.toContain('Select Same Name');
  });

  it('disables Play, Play Face Down, Cast Face Down, face plays, and flipside plays while targeting is locked', () => {
    const items = buildHandOrZoneCardMenu(makeArgs({
      targetingLocked: true,
      onCastFaceDown: vi.fn(),
      playFaceItems: [{ label: 'Play "Back"', onClick: vi.fn() }],
    }));
    for (const label of ['Play', 'Play Face Down', 'Cast Face Down (Morph/Disguise)', 'Play "Back"']) {
      expect(find(items, label)).toMatchObject({
        disabled: true,
        disabledReason: 'Finish or skip targeting first',
      });
    }
    expect(find(items, 'Move to').disabled).toBeUndefined();
    expect(find(items, 'Draw arrow...').disabled).toBeUndefined();
  });
});
