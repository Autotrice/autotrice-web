import fs from 'node:fs';
import path from 'node:path';

const disk = vi.hoisted(() => ({
  cache: undefined as string | undefined,
  directories: [] as string[],
  writes: [] as Array<[string, string]>,
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const isCache = (file: unknown) => String(file).replaceAll('\\', '/')
    .endsWith('/node_modules/.cache/webatrice/board-styles.css');
  const readFileSync = ((file: fs.PathOrFileDescriptor, options?: { encoding?: BufferEncoding } | BufferEncoding) => {
    if (!isCache(file)) {
      return actual.readFileSync(file, options as never);
    }
    if (disk.cache === undefined) {
      throw Object.assign(new Error(`ENOENT: no such file or directory, open '${String(file)}'`), { code: 'ENOENT' });
    }
    return disk.cache;
  }) as typeof fs.readFileSync;
  const mocked = {
    ...actual,
    readFileSync,
    mkdirSync: (directory: fs.PathLike) => {
      disk.directories.push(String(directory));
    },
    writeFileSync: (file: fs.PathLike, content: string) => {
      disk.writes.push([String(file), String(content)]);
    },
  };
  return { ...mocked, default: mocked };
});

const compiler = vi.hoisted(() => ({
  root: {
    walkDecls: vi.fn(),
    toString: () => 'track .fade { transition: opacity 1s; }\n.scale:hover { --tw-scale-x: 1.1; }',
  },
  process: vi.fn(),
}));

vi.mock('postcss', () => {
  const parse = (css: string) => ({
    walkAtRules: (_name: string, _callback: (rule: unknown) => void) => {},
    toString: () => css,
  });
  const postcss = Object.assign(vi.fn(() => ({ process: compiler.process })), { parse });
  return { default: postcss };
});

vi.mock('tailwindcss', () => ({ default: vi.fn(() => 'tailwind') }));

async function loadBoardStyles() {
  vi.resetModules();
  return import('./boardStyles');
}

const compiled = 'track .fade { transition: opacity 1s; }\n.scale[data-test-hover] { --tw-scale-x: 1.1; }';

beforeEach(() => {
  disk.cache = undefined;
  disk.directories.length = 0;
  disk.writes.length = 0;
  compiler.process.mockReset();
  compiler.process.mockResolvedValue({ root: compiler.root });
  document.head.innerHTML = '';
});

describe('board styles helper', () => {
  it('compiles the stylesheet once for two mounts when the cache is absent', async () => {
    const { mountBoardStyles } = await loadBoardStyles();
    const first = await mountBoardStyles();
    const second = await mountBoardStyles();
    expect(compiler.process).toHaveBeenCalledTimes(1);
    expect(first.textContent).toBe(compiled);
    expect(second.textContent).toBe(compiled);
    expect(document.head.querySelectorAll('style')).toHaveLength(2);
  });

  it('reads a pre-written cache file without invoking the compiler', async () => {
    disk.cache = 'cached board styles';
    const { mountBoardStyles } = await loadBoardStyles();
    const first = await mountBoardStyles();
    const second = await mountBoardStyles();
    expect(compiler.process).not.toHaveBeenCalled();
    expect(first.textContent).toBe('cached board styles');
    expect(second.textContent).toBe('cached board styles');
  });

  it('falls back to one compile when the cache file is missing', async () => {
    const { mountBoardStyles } = await loadBoardStyles();
    const style = await mountBoardStyles();
    expect(compiler.process).toHaveBeenCalledTimes(1);
    expect(style.textContent).toContain('[data-test-hover]');
  });

  it('global setup writes the compiled sheet to the cache path', async () => {
    const { boardStylesCachePath, setup } = await loadBoardStyles();
    await setup();
    expect(boardStylesCachePath.replaceAll('\\', '/')).toMatch(/\/node_modules\/\.cache\/webatrice\/board-styles\.css$/);
    expect(disk.directories).toEqual([path.dirname(boardStylesCachePath)]);
    expect(disk.writes).toEqual([[boardStylesCachePath, compiled]]);
  });

  it('keeps the cache path under gitignored node_modules', async () => {
    const { boardStylesCachePath } = await loadBoardStyles();
    const ignore = fs.readFileSync(path.resolve(__dirname, '../../../../.gitignore'), 'utf8');
    expect(String(ignore).split(/\r?\n/)).toContain('node_modules');
    expect(boardStylesCachePath).toContain(`${path.sep}node_modules${path.sep}`);
  });
});
