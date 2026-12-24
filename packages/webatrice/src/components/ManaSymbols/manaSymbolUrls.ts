/**
 * The mana symbols are Autotrice's own SVGs (see ./symbols/README.md), bundled with the app so no
 * Wizards of the Coast artwork ships and nothing is hot-linked from Scryfall. They are imported
 * inline (data URLs inside the JS bundle) for the same reason as the card back: the service worker
 * does not precache SVG assets, so a separate file would be broken offline.
 */
const SYMBOL_URLS = import.meta.glob<string>('./symbols/*.svg', {
  query: '?inline',
  import: 'default',
  eager: true,
});

const BY_CODE: ReadonlyMap<string, string> = new Map(
  Object.entries(SYMBOL_URLS).map(([path, url]) => [path.slice('./symbols/'.length, -'.svg'.length), url]),
);

/** Codes whose file name is plain ASCII: Scryfall writes {½} and {∞}. */
const FILE_ALIAS: Readonly<Record<string, string>> = { '½': 'HALF', '∞': 'INF' };

/**
 * Width / height of the symbols that are not square (the million is a stadium shape, its SVG
 * viewBox is 1907 x 600); every other symbol is square. A test keeps this in step with the SVGs.
 */
const WIDE_ASPECT: Readonly<Record<string, number>> = { '1000000': 1907 / 600 };

function codeOf(token: string): string {
  const inner = /^\{[^}]+\}$/.test(token) ? token.slice(1, -1) : token;
  const code = inner.toUpperCase().replace(/\//g, '');
  return FILE_ALIAS[code] ?? code;
}

/** Width / height of the bundled picture for a token: 1 for the round symbols, more for the wide ones. */
export function getManaSymbolAspect(token: string): number {
  return WIDE_ASPECT[codeOf(token)] ?? 1;
}

/**
 * The bundled picture for a mana token such as `{W}`, `{2}`, `{W/U}`, `{2/W}`, `{W/U/P}`, `{C/W}`,
 * `{T}`, `{Q}`, `{S}`, `{X}`, `{½}`, `{HW}`, `{100}` or `{∞}` (braces optional, case
 * ignored), or null when there is none, in which case the caller shows the code as text.
 */
export function getManaSymbolUrl(token: string): string | null {
  const code = codeOf(token);
  const exact = BY_CODE.get(code);
  if (exact) {
    return exact;
  }
  // Hybrid colours are filed in the canonical order (WU, not UW); accept the swapped pair too.
  const pair = /^([WUBRGC])([WUBRG])(P?)$/.exec(code);
  return pair ? (BY_CODE.get(`${pair[2]}${pair[1]}${pair[3]}`) ?? null) : null;
}
