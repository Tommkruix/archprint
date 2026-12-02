import picomatch from 'picomatch';

/** A glob compiled to a regular expression, as `source` and `flags`, so a generated ESLint rule can rebuild it. */
export interface GlobPattern {
  source: string;
  flags: string;
}

/** Dotfiles match, as in ESLint's `files` and `ignores` (@eslint/config-array). */
const GLOB_OPTIONS = { dot: true } as const;

/** A pattern no path matches: what ESLint's minimatch makes of an empty glob or a `#` comment. */
const NEVER: GlobPattern = { source: '$.', flags: '' };

const EXTGLOB_PREFIXES = new Set(['@', '!', '+', '*', '?']);

/**
 * The glob with each parenthesis outside an extglob (`@(..)`, `!(..)`, `+(..)`, `*(..)`, `?(..)`) escaped, and each
 * `|` outside one. Minimatch, which ESLint uses, reads such parentheses as plain characters, so `app/(marketing)/**`
 * names a Next.js route group; picomatch would read them as a regular expression group and match `app/marketing`.
 */
function literalParentheses(glob: string): string {
  const groups: boolean[] = [];
  let out = '';
  let inClass = false;
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!;
    if (char === '\\') {
      out += char + (glob[index + 1] ?? '');
      index++;
    } else if (inClass) {
      out += char;
      inClass = char !== ']';
    } else if (char === '[') {
      out += char;
      inClass = true;
    } else if (char === '(') {
      const extglob = EXTGLOB_PREFIXES.has(glob[index - 1] ?? '');
      groups.push(extglob);
      out += extglob ? char : '\\(';
    } else if (char === ')') {
      out += groups.pop() === true ? char : '\\)';
    } else if (char === '|' && groups.at(-1) !== true) {
      out += '\\|';
    } else {
      out += char;
    }
  }
  return out;
}

/**
 * A glob as the one regular expression the scan, `check` and the generated ESLint rules all test, so they agree
 * on every path, read with minimatch's syntax as ESLint reads `files`. A leading `./` is dropped, as ESLint drops it.
 */
export function globPattern(glob: string): GlobPattern {
  const pattern = glob.replace(/^\.\//, '');
  if (pattern === '' || pattern.startsWith('#')) return NEVER;
  const regex = picomatch.makeRe(literalParentheses(pattern), GLOB_OPTIONS);
  return { source: regex.source, flags: regex.flags };
}

const compiled = new Map<string, RegExp>();

function regexFor(glob: string): RegExp {
  let regex = compiled.get(glob);
  if (regex === undefined) {
    const { source, flags } = globPattern(glob);
    regex = new RegExp(source, flags);
    compiled.set(glob, regex);
  }
  return regex;
}

/** Whether a forward-slash path matches a glob, read as ESLint reads `files`. */
export const matchesGlob = (filePath: string, glob: string): boolean =>
  regexFor(glob).test(filePath);

export const matchesAnyGlob = (filePath: string, globs: readonly string[]): boolean =>
  globs.some((glob) => matchesGlob(filePath, glob));

/**
 * A glob that matches exactly `file`, whose path may hold characters globs read as syntax: Next.js `[id]`,
 * `[...slug]`, `(group)` and `@slot` folders. Brackets escape them on every platform; braces and a leading `!`
 * have no bracket form, so they take a backslash, which ESLint 9 on Windows reads as a separator.
 */
export const literalGlob = (file: string): string =>
  file
    .replace(/[*?[\]()+@]/g, '[$&]')
    .replace(/[{}]/g, '\\$&')
    .replace(/^!/, '\\!');

const viteCompiled = new Map<string, RegExp>();

/**
 * Whether a path matches an `import.meta.glob` pattern read with picomatch's syntax, which Vite uses, so parentheses
 * group alternatives. The folder a pattern is resolved from must come in through `literalGlob`.
 */
export function matchesViteGlob(filePath: string, glob: string): boolean {
  let regex = viteCompiled.get(glob);
  if (regex === undefined) {
    regex = picomatch.makeRe(glob, GLOB_OPTIONS);
    viteCompiled.set(glob, regex);
  }
  return regex.test(filePath);
}
