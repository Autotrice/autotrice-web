
import type { TFunction } from 'i18next';

import type { ContextMenuItem, MenuShortcutFor } from '../ContextMenu/ContextMenu';

export type HandCardMoveTarget =
  | 'libraryTop'
  | 'libraryXFromTop'
  | 'libraryBottom'
  | 'table'
  | 'hand'
  | 'grave'
  | 'exile'
  | 'command';

export interface BuildHandOrZoneCardMenuArgs {
  t: TFunction;
  menuShortcut: MenuShortcutFor;
  source: 'hand' | 'zoneView';
  canModify: boolean;
  /** True while an arrow target pick is active; locks Play / Cast entries. */
  targetingLocked?: boolean;
  commanderRules?: boolean;
  revealTargets: readonly { playerId: number; name: string }[];
  onPlay: () => void;
  onPlayFaceDown: () => void;
  /** "Cast Face Down (Morph/Disguise)" — moves the card from hand to stack face down so server {3} pricing runs. */
  onCastFaceDown?: () => void;
  /** Foretell and Plot for a card in hand, taking the companion for one in the sideboard. */
  specialActionItems?: ContextMenuItem[];
  playFlipsideItem?: ContextMenuItem;
  /** One play entry per castable face (modal DFC, adventure, split); replaces the flipside entry. */
  playFaceItems?: ContextMenuItem[];
  onReveal: (targetPlayerId: number) => void;
  onClone: () => void;
  /** Omitted hides the Copy item; the hand menu always supplies it. */
  onCopy?: () => void;
  onMove: (target: HandCardMoveTarget) => void;
  onDrawArrow: () => void;
  onSelectAll: () => void;
  /** "Select Same Name" — selects the hand or view cards sharing this card's name. */
  onSelectSameName?: () => void;
  onSelectColumn?: () => void;
  relatedViewItems?: ContextMenuItem[];
  tokenItems?: ContextMenuItem[];
}

export function buildHandOrZoneCardMenu(args: BuildHandOrZoneCardMenuArgs): ContextMenuItem[] {
  const hints = args.menuShortcut;
  const inHand = args.source === 'hand';
  const related = args.relatedViewItems ?? [];
  const tokens = inHand && args.tokenItems && args.tokenItems.length > 0
    ? [{ divider: true } as ContextMenuItem, ...args.tokenItems]
    : [];
  const selectAll: ContextMenuItem = {
    label: args.t('CardMenu.selectAll'),
    ...hints('game.selectAllBattlefield'),
    onClick: args.onSelectAll,
  };
  const selectSameName: ContextMenuItem[] = args.onSelectSameName
    ? [{ label: args.t('CardMenu.selectSameName'), onClick: args.onSelectSameName }]
    : [];

  if (!args.canModify) {
    return [
      { label: args.t('CardMenu.drawArrow'), ...hints('game.drawArrow'), onClick: args.onDrawArrow },
      { divider: true },
      { label: args.t('CardMenu.clone'), ...hints('game.cloneCard'), onClick: args.onClone },
      ...(args.onCopy ? [{ label: args.t('CardMenu.copy'), ...hints('game.copyCard'), onClick: args.onCopy }] : []),
      { divider: true },
      selectAll,
      ...selectSameName,
      ...related,
      ...tokens,
    ];
  }

  const lockProps = args.targetingLocked
    ? { disabled: true, disabledReason: args.t('CardMenu.targetingLocked') }
    : {};
  const lockItem = (item: ContextMenuItem): ContextMenuItem =>
    args.targetingLocked && 'label' in item ? { ...item, ...lockProps } : item;

  return [
    { label: args.t('CardMenu.play'), ...hints('game.playCard'), ...lockProps, onClick: args.onPlay },
    { label: args.t('CardMenu.playFaceDown'), ...hints('game.playCardFaceDown'), ...lockProps, onClick: args.onPlayFaceDown },
    ...(inHand && args.onCastFaceDown
      ? [{ label: args.t('CardMenu.castFaceDown'), ...lockProps, onClick: args.onCastFaceDown }]
      : []),
    ...(inHand && args.playFaceItems ? args.playFaceItems.map(lockItem) : []),
    ...(args.specialActionItems ?? []).map(lockItem),
    ...(inHand && args.playFlipsideItem ? [lockItem(args.playFlipsideItem)] : []),
    {
      label: args.t('CardMenu.revealTo'),
      submenu: [
        { label: args.t('CardMenu.allPlayers'), ...hints('game.revealSelectedToAll'), onClick: () => args.onReveal(-1) },
        { divider: true },
        ...args.revealTargets.map((t) => ({ label: t.name, onClick: () => args.onReveal(t.playerId) })),
      ],
    },
    { divider: true },
    { label: args.t('CardMenu.clone'), ...hints('game.cloneCard'), onClick: args.onClone },
    ...(args.onCopy ? [{ label: args.t('CardMenu.copy'), ...hints('game.copyCard'), onClick: args.onCopy }] : []),
    {
      label: args.t('CardMenu.moveTo'),
      submenu: [
        {
          label: args.t('CardMenu.topLibraryRandom'),
          ...hints('game.moveSelectedToLibraryTop'),
          onClick: () => args.onMove('libraryTop'),
        },
        { label: args.t('CardMenu.xFromTop'), onClick: () => args.onMove('libraryXFromTop') },
        {
          label: args.t('CardMenu.bottomLibraryRandom'),
          ...hints('game.moveSelectedToLibraryBottom'),
          onClick: () => args.onMove('libraryBottom'),
        },
        { divider: true },
        { label: args.t('CardMenu.table'), ...hints('game.moveSelectedToBattlefield'), onClick: () => args.onMove('table') },
        { divider: true },
        { label: args.t('ZoneLabel.title.hand'), ...hints('game.moveSelectedToHand'), onClick: () => args.onMove('hand') },
        { divider: true },
        { label: args.t('ZoneLabel.title.grave'), ...hints('game.moveSelectedToGrave'), onClick: () => args.onMove('grave') },
        { divider: true },
        { label: args.t('ZoneLabel.title.rfg'), ...hints('game.moveSelectedToExile'), onClick: () => args.onMove('exile') },
        ...(args.commanderRules
          ? [
            { divider: true } as ContextMenuItem,
            { label: args.t('ZoneLabel.title.command'), onClick: () => args.onMove('command') },
          ]
          : []),
      ],
    },
    ...(inHand
      ? [
        { divider: true } as ContextMenuItem,
        { label: args.t('CardMenu.drawArrow'), ...hints('game.drawArrow'), onClick: args.onDrawArrow },
      ]
      : []),
    { divider: true },
    selectAll,
    ...selectSameName,
    ...(args.onSelectColumn
      ? [{ label: args.t('CardMenu.selectColumn'), ...hints('game.selectColumnBattlefield'), onClick: args.onSelectColumn }]
      : []),
    ...related,
    ...tokens,
  ];
}
