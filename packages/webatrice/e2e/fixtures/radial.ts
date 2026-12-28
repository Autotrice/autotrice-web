import { expect, type Locator, type Page } from '@playwright/test';

import { navRailLink } from '../pages/Sidebar';
import { t } from './i18n';

// Helpers for the card pop-out (#686, #704): the setting that picks how it opens, the pop-out and its
// options, and the mana pool its land options add to. Every wait is on a locator or an attribute, never on a timer.

export type RadialMode = 'rightDrag' | 'leftClick' | 'middleDrag' | 'off';

/** Mana pool colours as the pool and the pop-out's options name them. */
export type PoolColor = 'Red' | 'Green';

export interface Point {
  x: number;
  y: number;
}

/** The open pop-out (one at a time). */
export function popOut(page: Page): Locator {
  return page.getByRole('menu', { name: t('RadialMenu.label'), exact: true });
}

export function popOutOption(page: Page, name: string): Locator {
  return popOut(page).getByRole('menuitem', { name, exact: true });
}

/** The box that dims the board around the pop-out's card. */
export function popOutDim(page: Page): Locator {
  return page.getByTestId('radial-menu-dim');
}

export function poolCounter(page: Page, color: PoolColor): Locator {
  return page.getByRole('group', { name: t('PlayerInfoPanel.manaPool'), exact: true }).first()
    .getByRole('spinbutton', { name: color, exact: true });
}

export async function poolCount(page: Page, color: PoolColor): Promise<number> {
  return Number(await poolCounter(page, color).getAttribute('aria-valuenow'));
}

export async function expectPool(page: Page, expected: Record<PoolColor, number>): Promise<void> {
  for (const color of ['Red', 'Green'] as const) {
    await expect(poolCounter(page, color)).toHaveAttribute('aria-valuenow', String(expected[color]), { timeout: 15_000 });
  }
}

/** A battlefield card is drawn tapped as an inline 90° rotation (see bulk-card-actions.spec.ts). */
export async function expectTapped(card: Locator, tapped: boolean): Promise<void> {
  if (tapped) {
    await expect(card).toHaveAttribute('style', /rotate\(90deg\)/, { timeout: 15_000 });
  } else {
    await expect(card).not.toHaveAttribute('style', /rotate\(90deg\)/);
  }
}

/** Settings → User Interface → "Card pop-out opens on" (#711). Leaves the page on Settings. */
export async function setRadialMode(page: Page, mode: RadialMode): Promise<void> {
  await navRailLink(page, t('NavRail.place.settings')).click();
  await page.getByRole('navigation', { name: t('Settings.jumpTo') })
    .getByRole('button', { name: t('Settings.section.userInterface') }).click();
  const select = page.getByRole('combobox', { name: t('SettingsUserInterface.radialActivationMode.label'), exact: true });
  await expect(select).toHaveValue('leftClick');
  await select.selectOption({ label: t(`SettingsUserInterface.radialActivationMode.${mode}`) });
  await expect(select).toHaveValue(mode);
}

export async function centerOf(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('centerOf: element has no bounding box (not visible?)');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * A point on the card that the card itself receives (cards played one after another overlap on the battlefield, so the
 * centre of one can be under the next, and a drawn arrow ends exactly on its target's centre). Throws when no part of it
 * is uncovered. The whole pixels around the point must be the card's too: Firefox delivers mouse input at whole pixels,
 * so a point on the very edge of an arrowhead would otherwise press the arrow there and the card elsewhere.
 */
export async function visiblePointOf(card: Locator): Promise<Point> {
  const point = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    // From the centre outwards, so the point is as far from the card's edges as the cover allows.
    const hits = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-card]') === el;
    const fractions = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88, 0.06, 0.94];
    for (const fy of fractions) {
      for (const fx of fractions) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        const pixels = [Math.floor(x), Math.ceil(x)].flatMap((px) => [Math.floor(y), Math.ceil(y)].map((py) => [px, py]));
        if (hits(x, y) && pixels.every(([px, py]) => hits(px, py))) {
          return { x, y };
        }
      }
    }
    return null;
  });
  if (!point) {
    throw new Error('visiblePointOf: the card is covered everywhere');
  }
  return point;
}

/** A left click on the uncovered part of a card, as a player would click it. */
export async function clickCard(page: Page, card: Locator, options: { clickCount?: number } = {}): Promise<void> {
  const at = await visiblePointOf(card);
  await page.mouse.click(at.x, at.y, options);
}
