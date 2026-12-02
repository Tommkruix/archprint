import { literalGlob } from '../scanner/globs.js';

const dirAndFile = (names: readonly string[]): string[] =>
  names.flatMap((name) => [`**/${name}/**`, `**/${name}.{ts,tsx}`]);

export const TEST_GLOBS: readonly string[] = [
  '**/*.{test,spec,e2e-spec,e2e}.{ts,tsx}',
  '**/__tests__/**',
  '**/__mocks__/**',
  '**/e2e/**',
  '**/cypress/**',
  '**/playwright/**',
  '**/test/**',
  '**/tests/**',
];

const atAppRoot = (appPath: string): boolean => appPath === '.' || appPath === '';

/** An app file's path from the repository root, where archprint wire puts the reference. */
export const repoPath = (file: string, appPath: string): string =>
  atAppRoot(appPath) ? file : `${appPath}/${file}`;

export { literalGlob };

/** Test files as globs: the test paths, and each file a test runner config names to run around the tests. */
export const testGlobs = (setupFiles: readonly string[]): string[] => [
  ...TEST_GLOBS,
  ...setupFiles.map(literalGlob),
];

/**
 * The globs that exempt one app file for a config at the repository root and for a config inside the app.
 * A file glob (from literalGlob) is prefixed with the escaped app path; a ** glob passes through.
 */
export const exemptionGlobs = (glob: string, appPath: string): string[] =>
  glob.includes('**') || atAppRoot(appPath) ? [glob] : [`${literalGlob(appPath)}/${glob}`, glob];

export const CLI_GLOBS: readonly string[] = dirAndFile(['cli', 'scripts', 'bin', 'tools']);

export const CONFIG_GLOBS: readonly string[] = [
  ...dirAndFile(['config', 'env', 'environment']),
  '**/*.config.{ts,tsx}',
];
