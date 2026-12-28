// Shared default so containers don't each allocate a per-render empty Set.
export const EMPTY_SELECTION: ReadonlySet<string> = new Set<string>();

/** Ids from `anchor` to `target` inclusive, in list order. Falls back to just the target. */
export function rangeBetween(orderedIds: readonly string[], anchor: string | null, target: string): string[] {
  const to = orderedIds.indexOf(target);
  if (to < 0) {
    return [];
  }
  const from = anchor == null ? -1 : orderedIds.indexOf(anchor);
  if (from < 0) {
    return [target];
  }
  return orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
}

export interface SelectionClick {
  shift: boolean;
  toggle: boolean;
}

/**
 * Selection after a click on `target` in an ordered list: shift extends a range from the anchor,
 * ctrl/cmd toggles one card, a plain click selects only that card. A shift click replaces the
 * selection with the range and keeps the anchor, as file managers do.
 */
export function applySelectionClick(
  orderedIds: readonly string[],
  selected: ReadonlySet<string>,
  anchor: string | null,
  target: string,
  click: SelectionClick,
): { ids: Set<string>; anchor: string } {
  if (click.shift) {
    // An anchor that left the list, or that outlived an emptied selection, no longer anchors anything.
    const live = anchor != null && selected.size > 0 && orderedIds.includes(anchor) ? anchor : null;
    const start = live ?? orderedIds.find((id) => selected.has(id)) ?? target;
    return { ids: new Set(rangeBetween(orderedIds, start, target)), anchor: start };
  }
  if (click.toggle) {
    const ids = new Set(selected);
    if (!ids.delete(target)) {
      ids.add(target);
    }
    return { ids, anchor: target };
  }
  return { ids: new Set([target]), anchor: target };
}

/** Ctrl/cmd+A pressed outside a text field (the game's select-all chord). */
export function isSelectAllKey(event: {
  key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; target: EventTarget | null;
}): boolean {
  if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) {
    return false;
  }
  const target = event.target as HTMLElement | null;
  return !(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
}
