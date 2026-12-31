import type { Page, Route } from '@playwright/test';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const escapeXml = (text: string) => text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

function cardSvg(name: string): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680" viewBox="0 0 488 680">'
    + '<rect width="488" height="680" rx="24" fill="#3b3b4f"/>'
    + '<rect x="20" y="20" width="448" height="640" rx="12" fill="none" stroke="#8a8aa3" stroke-width="4"/>'
    + `<text x="40" y="84" font-size="40" font-family="sans-serif" fill="#ffffff">${escapeXml(name)}</text>`
    + '</svg>';
}

/** A Scryfall card the harness serves as card data (oracle text, type line), by name. */
export interface ScryfallStubCard {
  id: string;
  name: string;
  type_line: string;
  oracle_text: string;
  [field: string]: unknown;
}

const SCRYFALL_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST',
  'access-control-allow-headers': 'Content-Type',
};

/**
 * Card data from `cards` (Scryfall's collection and named endpoints); every other card is "not found", so lookups
 * settle at once. An answer, even a 404, and never an abort: an aborted Scryfall request pauses the app's Scryfall
 * scheduler for 30 seconds.
 */
async function stubScryfallData(route: Route, cards: readonly ScryfallStubCard[]): Promise<boolean> {
  const request = route.request();
  const url = new URL(request.url());
  if (url.hostname !== 'api.scryfall.com' || url.searchParams.get('format') === 'image') {
    return false;
  }
  if (request.method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: SCRYFALL_CORS });
    return true;
  }
  const byName = (name: unknown) => typeof name === 'string'
    ? cards.find((card) => card.name.toLowerCase() === name.toLowerCase())
    : undefined;
  const json = (status: number, body: unknown) => route.fulfill({
    status, contentType: 'application/json', headers: SCRYFALL_CORS, body: JSON.stringify(body),
  });
  const notFound = { object: 'error', code: 'not_found', status: 404, details: 'No layout-test card data.' };
  if (url.pathname === '/cards/collection') {
    const { identifiers = [] } = (request.postDataJSON() ?? {}) as { identifiers?: { name?: string }[] };
    const data = identifiers.map((wanted) => byName(wanted.name)).filter((card) => card !== undefined);
    const missing = identifiers.filter((wanted) => !byName(wanted.name));
    await json(200, { object: 'list', not_found: missing, data });
    return true;
  }
  const named = url.pathname === '/cards/named' ? byName(url.searchParams.get('exact')) : undefined;
  await (named ? json(200, named) : json(404, notFound));
  return true;
}

async function stubExternal(route: Route, cards?: readonly ScryfallStubCard[]): Promise<void> {
  if (cards && await stubScryfallData(route, cards)) {
    return;
  }
  const url = new URL(route.request().url());
  const isImage = url.searchParams.get('format') === 'image' || url.hostname.endsWith('scryfall.io');
  if (isImage) {
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: { 'access-control-allow-origin': '*' },
      body: cardSvg(url.searchParams.get('exact') ?? 'Card'),
    });
    return;
  }
  await route.abort();
}

export interface HarnessOptions {
  players?: number;
  as?: 'player' | 'spectator';
  route?: 'game' | 'home' | 'room' | 'deck';
  previewMode?: 'image' | 'text' | 'both';
  rail?: 1 | 2;
  stack?: boolean;
  /** Load the named-counter fixture (a six-counter creature and a loyalty walker). */
  counters?: boolean;
  /**
   * Combat state: attack (declaring attackers, three declared), block (four attacks on Alex and Kess, one blocked) or
   * unblocked (the same, none blocked).
   */
  combat?: 'attack' | 'block' | 'unblocked';
  /** Mark every battlefield card summoning sick. */
  sick?: boolean;
  /** Local player's graveyard size, large enough to make the zone dialog scroll. */
  grave?: number;
  /** Local player's hand size, large enough to make the hand scroll. */
  hand?: number;
  /** Card data to serve for these cards (oracle text drives mana sources, for one); others are "not found". */
  scryfallCards?: readonly ScryfallStubCard[];
  /** Put `window.fakeRulesServer` behind the board, so cards with abilities get their pop-out. */
  cardSupport?: boolean;
  /** Turn card automation off, which `stack` and `rail` otherwise turn on: the client then asks mana colours itself. */
  manual?: boolean;
  /** Fill the turn bar as a real automated game does: turn number, land plays and a lasting effect. */
  details?: boolean;
  /** The local player controls the last seat's turn (CR 722) and plays from that seat. */
  control?: boolean;
}

export async function openHarness(page: Page, options: HarnessOptions = {}): Promise<void> {
  const {
    players = 4, as = 'player', route = 'game', previewMode = 'image', rail, stack, counters = false, combat, sick = false, grave, hand,
    scryfallCards, cardSupport = false, manual = false, details = false, control = false,
  } = options;
  await page.route((url) => !LOCAL_HOSTS.has(url.hostname), (route) => stubExternal(route, scryfallCards));
  await page.addInitScript((mode) => {
    window.localStorage.setItem('webatrice.cardPreviewMode', mode);
    window.sessionStorage.setItem('webatrice.startupTipsShown', '1');
  }, previewMode);
  const extra = `${rail ? `&rail=${rail}` : ''}${stack ? '&stack=1' : ''}${counters ? '&counters=1' : ''}`
    + `${combat ? `&combat=${combat}` : ''}` + `${sick ? '&sick=1' : ''}${grave ? `&grave=${grave}` : ''}${hand ? `&hand=${hand}` : ''}`
    + `${cardSupport ? '&support=1' : ''}${manual ? '&manual=1' : ''}${details ? '&details=1' : ''}${control ? '&control=1' : ''}`;
  await page.goto(`/layout-tests/harness.html?players=${players}&as=${as}&route=${route}${extra}`);
  if (route === 'game') {
    await page.locator('[data-battlefield-owner]').first().waitFor({ timeout: 90_000 });
  } else {
    await page.locator('#root nav, #root main').first().waitFor({ timeout: 90_000 });
  }
  await settle(page);
}

export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  await page.waitForTimeout(250);
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

export async function openChats(page: Page, open: number, minimised = 0): Promise<void> {
  await page.evaluate(([o, m]) => window.layoutHarness.openChats(o, m), [open, minimised] as const);
  await settle(page);
}

export async function closeChats(page: Page): Promise<void> {
  await page.evaluate(() => window.layoutHarness.closeChats());
  await settle(page);
}

export async function showCardInPreview(page: Page): Promise<void> {
  const card = page.locator('[data-battlefield-owner] [data-card]').first();
  await card.hover();
  await page.waitForTimeout(150);
  await page.mouse.move(2, 2);
  await page.waitForTimeout(600);
  await settle(page);
}

declare global {
  interface Window {
    layoutHarness: { openChats: (open: number, minimised?: number) => void; closeChats: () => void; say: (message: string) => void };
  }
}
