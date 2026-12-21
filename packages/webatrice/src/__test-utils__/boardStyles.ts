import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import tailwindConfig from '../../tailwind.config';

const STYLESHEET = path.resolve(__dirname, '../index.css');

/** Compiled board styles, shared by every spec file in a test run via `test.globalSetup`. */
export const boardStylesCachePath = path.resolve(__dirname, '../../node_modules/.cache/webatrice/board-styles.css');

function readStyles(file: string): string {
  const root = postcss.parse(fs.readFileSync(file, 'utf8'));
  root.walkAtRules('import', (rule) => {
    const local = rule.params.match(/^['"](\.[^'"]+)['"]$/);
    if (local) {
      rule.replaceWith(postcss.parse(readStyles(path.resolve(path.dirname(file), local[1]))));
    } else {
      rule.remove();
    }
  });
  return root.toString();
}

/** Runs the PostCSS/Tailwind pipeline over index.css and keeps only the motion declarations the board specs assert on. */
export async function compileBoardStyles(): Promise<string> {
  const { root } = await postcss([tailwindcss(tailwindConfig)])
    .process(readStyles(STYLESHEET), { from: undefined });
  root.walkDecls((decl) => {
    if (!/^(animation|transition|transform|--tw-(scale|translate|rotate|skew))/.test(decl.prop)) {
      decl.remove();
    }
  });
  return root.toString().replace(/:hover/g, '[data-test-hover]');
}

function cachedBoardStyles(): string | undefined {
  try {
    return fs.readFileSync(boardStylesCachePath, 'utf8');
  } catch {
    return undefined;
  }
}

let injected: Promise<string> | undefined;

async function boardStyles(): Promise<string> {
  injected ??= Promise.resolve(cachedBoardStyles() ?? compileBoardStyles());
  return injected;
}

/** Vitest `globalSetup`: compile once per test run and cache the sheet for every spec file. */
export async function setup(): Promise<void> {
  const css = await compileBoardStyles();
  fs.mkdirSync(path.dirname(boardStylesCachePath), { recursive: true });
  fs.writeFileSync(boardStylesCachePath, css);
}

/** Injects the cached board stylesheet (compiling only when the cache is missing). */
export async function mountBoardStyles(): Promise<HTMLStyleElement> {
  const style = document.createElement('style');
  style.textContent = await boardStyles();
  document.head.appendChild(style);
  return style;
}
