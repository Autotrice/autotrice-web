import { expect, test, type Locator, type Page } from '@playwright/test';
import type { CardAbility } from '@autotrice/sockatrice';

import { openHarness, settle, type ScryfallStubCard } from '../fixtures/harness';

// What a mouse click and a double-click do to a permanent that may have activated abilities (#733), in the default
// left-click pop-out mode. The pop-out opens on the first click and asks the server which abilities the card has, so
// the outcome must not depend on when that answer comes. The e2e suite's Servatrice cannot answer such a query; here
// `window.fakeRulesServer` does, when the test says, and records every tap sent. Runs in the CI "Tablet layout" job.

/** A card in the local seat's harness board, with an ability line in its text. */
const PETAL: ScryfallStubCard = {
  object: 'card',
  id: '00000000-0000-4000-8000-00000000a733',
  name: 'Lotus Petal',
  layout: 'normal',
  mana_cost: '{0}',
  cmc: 0,
  type_line: 'Artifact',
  oracle_text: '{2}: Draw a card.',
  colors: [],
  color_identity: [],
};

const DRAW: CardAbility = {
  index: 0, text: 'Draw a card.', cost: '2', isManaAbility: false, isCycling: false, zone: 'table', abilityKey: '',
  automated: true, reason: '',
};

const popOut = (page: Page) => page.getByRole('menu', { name: 'Card actions', exact: true });
const taps = (page: Page) => page.evaluate(() => window.fakeRulesServer.taps.map((tap) => tap.tapped));
const waiting = (page: Page) => page.evaluate(() => window.fakeRulesServer.waiting());
const answer = (page: Page, abilities: CardAbility[]) => page.evaluate((list) => window.fakeRulesServer.answer(list), abilities);

/** The board with the card's text known to the client (its pop-out opens), no pop-out up and no query answered. */
async function openBoard(page: Page): Promise<{ card: Locator; at: { x: number; y: number } }> {
  await openHarness(page, { players: 2, scryfallCards: [PETAL], cardSupport: true });
  const card = page.locator('[data-card][data-zone="battlefield"][data-card-owner="1"]')
    .filter({ has: page.locator('[title="Lotus Petal"]') });
  await expect(card).toHaveCount(1);
  await card.scrollIntoViewIfNeeded();
  await settle(page);
  const box = (await card.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Double-click to play is on by default, so a click before the text arrives only selects the card.
  await expect(async () => {
    await page.mouse.click(at.x, at.y);
    await expect(popOut(page)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(popOut(page)).toHaveCount(0);
  // The click selected the card too; a second Escape clears that.
  await expect(card).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(card).not.toHaveAttribute('data-selected', 'true');
  // Out of the way of the next click, which must not count as this one's double-click.
  await page.waitForTimeout(600);
  expect(await taps(page)).toEqual([]);
  return { card, at };
}

test.use({ reducedMotion: 'reduce', viewport: { width: 1366, height: 1024 } });

test('double-click to play on: a single click only selects a card the server has no ability for', async ({ page }) => {
  const { card, at } = await openBoard(page);
  await page.mouse.click(at.x, at.y);
  await expect(popOut(page)).toBeVisible();
  await answer(page, []);
  await expect(popOut(page)).toHaveCount(0);
  await expect(card).toHaveAttribute('data-selected', 'true');
  await settle(page);
  expect(await taps(page)).toEqual([]);
});

for (const [what, abilities] of [['no ability', []], ['an ability', [DRAW]]] as const) {
  for (const when of ['before the first click', 'between the clicks', 'after the double-click'] as const) {
    test(`double-click to play on: a double-click taps once, the server answering with ${what} ${when}`, async ({ page }) => {
      const { card, at } = await openBoard(page);
      if (when === 'before the first click') {
        await answer(page, [...abilities]);
      }
      const waitingBefore = await waiting(page);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down({ clickCount: 1 });
      await page.mouse.up({ clickCount: 1 });
      if (when === 'between the clicks') {
        await answer(page, [...abilities]);
      }
      await page.mouse.down({ clickCount: 2 });
      await page.mouse.up({ clickCount: 2 });
      await expect(card).toHaveAttribute('style', /rotate\(90deg\)/);
      if (when === 'after the double-click') {
        expect(await waiting(page)).toBeGreaterThan(waitingBefore);
        await answer(page, [...abilities]);
      }
      await settle(page);
      await expect(popOut(page)).toHaveCount(0);
      expect(await taps(page)).toEqual([true]);
      await expect(card).toHaveAttribute('style', /rotate\(90deg\)/);
    });
  }
}

test('double-click to play off: a single click taps a card the server has no ability for, once', async ({ page }) => {
  const { card, at } = await openBoard(page);
  await page.evaluate(() => window.fakeRulesServer.setDoubleClickToPlay(false));
  await page.mouse.click(at.x, at.y);
  await expect(popOut(page)).toBeVisible();
  expect(await taps(page)).toEqual([]);
  await answer(page, []);
  await expect(popOut(page)).toHaveCount(0);
  await expect(card).toHaveAttribute('style', /rotate\(90deg\)/);
  await settle(page);
  expect(await taps(page)).toEqual([true]);
});
