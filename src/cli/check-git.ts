import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { gitEnv } from './git-env.js';

export class CheckSetupError extends Error {}

const git = (cwd: string, args: readonly string[], env = gitEnv()): string => {
  try {
    return execFileSync('git', args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new CheckSetupError(`git ${args.join(' ')} failed${stderr ? `: ${stderr}` : ''}`);
  }
};

export const repoRoot = (cwd: string): string => git(cwd, ['rev-parse', '--show-toplevel']).trim();

export function defaultBase(root: string): string {
  try {
    return git(root, ['rev-parse', '--abbrev-ref', 'origin/HEAD']).trim();
  } catch {
    throw new CheckSetupError(
      'no --base given and origin/HEAD is not set; pass the branch or commit to compare against, for example --base origin/main',
    );
  }
}

export function mergeBase(root: string, base: string): string {
  if (base.startsWith('-')) {
    throw new CheckSetupError(`"${base}" is not a branch or commit name.`);
  }
  try {
    return git(root, ['merge-base', 'HEAD', base]).trim();
  } catch {
    throw new CheckSetupError(
      `cannot find a common ancestor of HEAD and ${base}. In CI, fetch the full history (actions/checkout with fetch-depth: 0).`,
    );
  }
}

export function fileAtCommit(root: string, commit: string, relativePath: string): string | null {
  try {
    return git(root, ['show', `${commit}:${relativePath}`]);
  } catch {
    return null;
  }
}

interface DiffEntry {
  status: string;
  from: string;
  to: string;
}

/** Each path the working tree changes against `commit`, with the path it had there (renames and copies). */
function diffEntries(root: string, commit: string): DiffEntry[] {
  const entries: DiffEntry[] = [];
  const fields = git(root, ['diff', '--name-status', '-M', '-z', commit]).split('\u0000');
  for (let index = 0; index < fields.length; index++) {
    const status = fields[index]!;
    if (status === '') continue;
    if (status.startsWith('R') || status.startsWith('C')) {
      entries.push({ status: status[0]!, from: fields[index + 1]!, to: fields[index + 2]! });
      index += 2;
    } else {
      entries.push({ status: status[0]!, from: fields[index + 1]!, to: fields[index + 1]! });
      index += 1;
    }
  }
  return entries;
}

export function renamedPaths(root: string, commit: string): Map<string, string> {
  return new Map(
    diffEntries(root, commit)
      .filter((entry) => entry.status === 'R')
      .map((entry) => [entry.from, entry.to]),
  );
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/** The lines each file under `dir` gained in the working tree against `commit`, by repo-relative path. */
export function addedLines(root: string, commit: string, dir: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>();
  let lines: Set<number> | null = null;
  const diff = git(root, [
    '-c',
    'core.quotePath=false',
    'diff',
    '-U0',
    '-M',
    '--no-color',
    '--no-ext-diff',
    '--no-prefix',
    commit,
    '--',
    dir || '.',
  ]);
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const file = line.slice(4).replace(/\t$/, '');
      lines = file === '/dev/null' ? null : new Set();
      if (lines !== null) added.set(file, lines);
      continue;
    }
    const hunk = HUNK.exec(line);
    if (hunk === null || lines === null) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let number = start; number < start + count; number++) lines.add(number);
  }
  return added;
}

export interface ChangedFile {
  /** Repo-relative, POSIX. */
  path: string;
  /** Where its content was on `commit` (absent for an added file), or null for an untracked one. */
  basePath: string | null;
}

/** Files the working tree has that differ from `commit`: changed, added, renamed or copied, and untracked ones. */
export function changedFiles(root: string, commit: string): ChangedFile[] {
  const changed = diffEntries(root, commit)
    .filter((entry) => entry.status !== 'D')
    .map((entry) => ({ path: entry.to, basePath: entry.from }));
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z'])
    .split('\u0000')
    .filter((file) => file !== '')
    .map((file) => ({ path: file, basePath: null }));
  return [...changed, ...untracked];
}

export interface BaseTree {
  root: string;
  dispose: () => void;
}

function linkNodeModules(
  headRoot: string,
  baseRoot: string,
  relativeDirs: readonly string[],
): void {
  for (const relative of new Set(relativeDirs)) {
    const source = path.join(headRoot, relative, 'node_modules');
    const target = path.join(baseRoot, relative, 'node_modules');
    if (existsSync(source) && !existsSync(target) && existsSync(path.dirname(target))) {
      symlinkSync(source, target, 'dir');
    }
  }
}

export function checkoutBase(root: string, commit: string, appRelative: string): BaseTree {
  const parent = mkdtempSync(path.join(tmpdir(), 'archprint-check-'));
  const snapshot = path.join(parent, 'base');
  const dispose = (): void => rmSync(parent, { recursive: true, force: true });
  const env = { ...gitEnv(), GIT_INDEX_FILE: path.join(parent, 'index') };
  try {
    git(root, ['read-tree', commit], env);
    // On a case-insensitive filesystem, --force lets paths that differ only in case replace one
    // another, as git checkout does.
    git(root, ['checkout-index', '--all', '--force', `--prefix=${snapshot}/`], env);
  } catch (error) {
    dispose();
    throw error;
  }
  linkNodeModules(root, snapshot, ['', appRelative]);
  return { root: snapshot, dispose };
}
