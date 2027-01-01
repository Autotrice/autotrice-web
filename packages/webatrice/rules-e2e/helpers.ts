// Shared prologue for the rules specs: two players log in to the local
// servatrice (authentication "none": any name works), one creates a game with
// "Automate card effects" on or off, both load fixtures/decks/rules.cod, ready
// up and land on the board. Reuses the main e2e suite's page objects.

import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

import { GamePage, LoginPage, RoomsPage } from '../e2e/pages';
import { joinFirstRoom } from '../e2e/fixtures/flows';
import { WS_PORT } from './ports';

export const RULES_DECK = resolve(__dirname, 'fixtures', 'decks', 'rules.cod');
/** Cards drawn by drawAll: the rest (5) stays in the library so draw effects have cards to draw. */
export const DRAWN = 55;
export const HOST_LABEL = 'rules-e2e';

/** A per-spec deck: card names (each needs a script under fixtures/cardsfolder) and copies. */
export type DeckSpec = ReadonlyArray<readonly [name: string, count: number]>;

export interface StartOptions {
  /** Deck for both players, or `{ host, guest }` for one each. Default: the shared 60-card rules.cod. */
  deck?: DeckSpec | { host?: DeckSpec; guest?: DeckSpec };
}

/** Write a deck file for a spec to a temp dir and return its path. */
export function writeDeck(cards: DeckSpec, name = 'Spec deck'): string {
  const lines = cards.map(([card, count]) => `    <card number="${count}" name="${card}"/>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<cockatrice_deck version="1">
  <deckname>${name}</deckname>
  <zone name="main">
${lines}
  </zone>
</cockatrice_deck>
`;
  const file = join(mkdtempSync(join(tmpdir(), 'rules-e2e-deck-')), 'deck.cod');
  writeFileSync(file, xml);
  return file;
}

export interface Player {
  /** Cards in a custom deck (undefined for the shared deck); `drawAll` draws all of them. */
  deckSize: number | undefined;
  page: Page;
  rooms: RoomsPage;
  game: GamePage;
  name: string;
}

export async function login(page: Page): Promise<Player> {
  const loginPage = new LoginPage(page);
  const rooms = new RoomsPage(page);
  const name = `rules_${randomBytes(3).toString('hex')}`;
  await loginPage.goto();
  await loginPage.addHost(HOST_LABEL, '127.0.0.1', WS_PORT);
  await loginPage.selectHost(HOST_LABEL);
  await loginPage.login(name, 'password123');
  // A rules server newer than the vendored protocol makes the app show an
  // "additional features" notice (Information dialog); close it like a player would.
  const notice = page.getByRole('dialog').filter({ hasText: /supports additional features/i });
  await notice.getByRole('button', { name: /^ok$/i }).click({ timeout: 15_000 }).catch(() => undefined);
  await rooms.waitForRoomList();
  await joinFirstRoom(page, rooms);
  return { page, rooms, game: new GamePage(page), name, deckSize: undefined };
}

/** Create a game from the room's dialog with the "Automate card effects" switch set as asked. */
export async function createGame(host: Player, description: string, automate: boolean, seats = 2): Promise<void> {
  const { page } = host;
  await page.getByRole('main').getByRole('button', { name: /^create game$/i }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: /create a game in/i });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/^description$/i).fill(description);
  await dialog.getByLabel(/^seats$/i).fill(String(seats));
  const automation = dialog.getByRole('switch', { name: /automate card effects/i });
  await expect(automation).toBeEnabled();
  if ((await automation.getAttribute('aria-checked')) !== String(automate)) {
    await automation.click();
  }
  await expect(automation).toHaveAttribute('aria-checked', String(automate));
  await dialog.getByRole('button', { name: /^create game$/i }).click();
  await expect(page.getByTestId('game-container').or(page.getByTestId('game-lobby'))).toBeVisible({ timeout: 30_000 });
}

/** Two players in a started game; the host's seat is first to act. */
export async function startGame(
  newContext: () => Promise<BrowserContext>,
  automate: boolean,
  options: StartOptions = {},
): Promise<{ host: Player; guest: Player; description: string }> {
  const [hostPage, guestPage] = await Promise.all([
    newContext().then((c) => c.newPage()),
    newContext().then((c) => c.newPage()),
  ]);
  const [host, guest] = await Promise.all([login(hostPage), login(guestPage)]);
  const description = `rules-${randomBytes(3).toString('hex')}`;
  await createGame(host, description, automate);
  await guest.rooms.joinGame(description);
  await Promise.all([host.game.deckSelect.waitForOpen(), guest.game.deckSelect.waitForOpen()]);
  const decks = options.deck !== undefined && Array.isArray(options.deck)
    ? { host: options.deck as DeckSpec, guest: options.deck as DeckSpec }
    : ((options.deck ?? {}) as { host?: DeckSpec; guest?: DeckSpec });
  for (const [p, spec] of [[host, decks.host], [guest, decks.guest]] as const) {
    if (spec) {
      p.deckSize = spec.reduce((sum, [, n]) => sum + n, 0);
    }
    await p.game.deckSelect.loadDeckFile(spec ? writeDeck(spec) : RULES_DECK);
    await p.game.deckSelect.submitDeck();
  }
  await Promise.all([host.game.deckSelect.setReady(), guest.game.deckSelect.setReady()]);
  await Promise.all([host.game.waitForBoard(), guest.game.waitForBoard()]);
  return { host, guest, description };
}

export function handCards(player: Player): Locator {
  return player.page.locator('[data-card][data-zone="hand"]');
}

/**
 * Draw through the "Draw cards" dialog so specs can pick cards by name. Default deck: 55 of 60 cards (a few
 * stay for draw effects). Custom deck: the whole deck, so the hand is exactly the deck list; pass `count` to
 * keep cards in the library (the library is shuffled, so use putOnLibraryTop to fix what is drawn next).
 */
export async function drawAll(player: Player, count?: number): Promise<number> {
  const { page } = player;
  const drawn = count ?? (player.deckSize ?? DRAWN);
  await page.getByRole('button', { name: /^draw n/i }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: /draw cards/i });
  await dialog.getByLabel('Number of cards').first().fill(String(drawn));
  await dialog.getByRole('button', { name: /^draw$/i }).click();
  await expect(dialog).toBeHidden();
  await expect(handCards(player)).toHaveCount(drawn);
  return drawn;
}

/**
 * Hand context menu > Move to > Top of library (random order): fixes the next draw when the library is otherwise
 * empty, as after drawAll on a custom deck.
 */
export async function putOnLibraryTop(player: Player, cardName: string): Promise<void> {
  const card = player.game.handCard(cardName);
  await card.scrollIntoViewIfNeeded();
  await card.click({ button: 'right' });
  await player.page.getByRole('menuitem', { name: /^move to$/i }).click();
  await player.page.getByRole('menuitem', { name: /^top of library/i }).click();
}

/** Hand context menu > Play (lands go to the battlefield, spells to the stack). */
export async function playFromHand(player: Player, cardName: string): Promise<void> {
  const card = player.game.handCard(cardName);
  await card.scrollIntoViewIfNeeded();
  await card.click({ button: 'right' });
  await player.page.getByRole('menuitem', { name: /^play$/i }).click();
}

export function stackCards(player: Player): Locator {
  return player.page.locator('[data-zone="stack"] [data-card], [data-card][data-zone="stack"]');
}

/** Right-click a card in the shared stack and pick a menu item. */
export async function stackMenu(player: Player, cardName: string | RegExp, item: RegExp): Promise<void> {
  const card = player.page.getByTestId('shared-stack').getByRole('option').filter({ hasText: cardName }).first();
  await card.click({ button: 'right' });
  await player.page.getByRole('menuitem', { name: item }).click();
}

export function battlefieldCard(player: Player, name: string): Locator {
  return player.game.cardsOnBoard().filter({ hasText: name });
}
