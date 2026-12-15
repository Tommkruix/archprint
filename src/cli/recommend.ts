import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { ADOPTION_CATALOG } from '../data/adoption-catalog.js';
import type { GenerationStatus } from '../detector/confidence-gate.js';
import { type FamilyKey, isStableFamily } from '../detector/family-maturity.js';
import type { InstalledEnforcers } from '../scanner/enforcers.js';
import { buildWorkspacePackageMap, findWorkspaceRoot } from '../scanner/workspace-packages.js';
import { type AdoptedRule, isCycleFree } from './adopted-rules.js';
import type { ScanResult } from './scan.js';

type ToolCategory =
  | 'eslint'
  | 'dependency-cruiser'
  | 'eslint-or-depcruise'
  | 'depcruise-or-eslint'
  | 'check'
  | 'none';

const FAMILY_TOOL: Record<FamilyKey, ToolCategory> = {
  'forbidden-imports': 'eslint',
  'import-style': 'eslint',
  'console-isolation': 'eslint',
  'env-access': 'eslint',
  'workspace-package-api': 'eslint',
  'test-isolation': 'eslint-or-depcruise',
  'phantom-deps': 'depcruise-or-eslint',
  'dependency-hygiene': 'depcruise-or-eslint',
  layer: 'depcruise-or-eslint',
  'role-layering': 'dependency-cruiser',
  'public-api': 'dependency-cruiser',
  'feature-slice': 'dependency-cruiser',
  'app-isolation': 'dependency-cruiser',
  'entry-purity': 'depcruise-or-eslint',
  'stories-isolation': 'dependency-cruiser',
  'ui-data': 'dependency-cruiser',
  'server-client': 'depcruise-or-eslint',
  cycles: 'check',
  orphans: 'none',
  reachability: 'none',
};

export type AutoTier = 'enforce' | 'report-only' | 'review';

export function autoTier(key: FamilyKey): AutoTier {
  if (!isStableFamily(key)) return 'review';
  return FAMILY_TOOL[key] === 'none' ? 'report-only' : 'enforce';
}

/** The linter a family's rule is written for when the repo does not have it, or null when it can be written. */
export function missingEnforcer(
  key: FamilyKey,
  enforcers: InstalledEnforcers,
): 'eslint' | 'dependency-cruiser' | null {
  const tool = FAMILY_TOOL[key];
  if (tool === 'eslint') return enforcers.eslint || !enforcers.dependencyCruiser ? null : tool;
  if (tool === 'dependency-cruiser') return enforcers.dependencyCruiser ? null : tool;
  return null;
}

export function resolveEnforcer(key: FamilyKey, enforcers: InstalledEnforcers): string {
  const depcruise = enforcers.dependencyCruiser;
  const eslint = enforcers.eslint || !enforcers.dependencyCruiser;
  const missing = missingEnforcer(key, enforcers);
  switch (FAMILY_TOOL[key]) {
    case 'none':
      return '';
    case 'eslint':
    case 'dependency-cruiser':
      return missing === null ? FAMILY_TOOL[key] : `needs ${missing}`;
    case 'eslint-or-depcruise':
      return eslint ? 'eslint' : 'dependency-cruiser';
    case 'check':
      return 'archprint check';
    case 'depcruise-or-eslint':
      return depcruise ? 'dependency-cruiser' : 'eslint';
  }
}

type FamilyStatus = 'AUTO' | 'SUGGEST' | 'NONE';

const ADOPT_THRESHOLD = 15;

interface Family {
  title: string;
  key: FamilyKey;
  status: (scan: ScanResult) => FamilyStatus;
  /** Whether this scan adopts the family when it would be enforced; reported as followed otherwise. */
  adoptable?: (scan: ScanResult) => boolean;
}

const groupsStatus = (groups: readonly { gate: { status: GenerationStatus } }[]): FamilyStatus => {
  if (groups.some((g) => g.gate.status === 'AUTO')) return 'AUTO';
  if (groups.some((g) => g.gate.status === 'SUGGEST')) return 'SUGGEST';
  return 'NONE';
};

const gatedStatus = (population: number, status: GenerationStatus): FamilyStatus => {
  if (population === 0) return 'NONE';
  return status === 'AUTO' ? 'AUTO' : status === 'SUGGEST' ? 'SUGGEST' : 'NONE';
};

const FAMILIES: readonly Family[] = [
  {
    title: 'Forbidden imports (database client or UI in request handlers)',
    key: 'forbidden-imports',
    status: (s) => groupsStatus(s.patterns.map((p) => p.result)),
  },
  { title: 'Layer boundaries', key: 'layer', status: (s) => groupsStatus(s.layerBoundaries) },
  {
    title: 'Role layering',
    key: 'role-layering',
    status: (s) => groupsStatus(s.roleLayering.boundaries),
  },
  {
    title: 'Circular dependencies',
    key: 'cycles',
    status: (s) => gatedStatus(s.cycles.fileCount, s.cycles.gate.status),
    adoptable: isCycleFree,
  },
  {
    title: 'Public API (barrels)',
    key: 'public-api',
    status: (s) => groupsStatus(s.publicApi.groups),
  },
  {
    title: 'Feature-slice isolation',
    key: 'feature-slice',
    status: (s) => groupsStatus(s.featureSlices.groups),
  },
  {
    title: 'App isolation',
    key: 'app-isolation',
    status: (s) => groupsStatus(s.appIsolation.groups),
  },
  {
    title: 'Workspace-package API',
    key: 'workspace-package-api',
    status: (s) =>
      gatedStatus(s.workspacePackageApi.consumerCount, s.workspacePackageApi.gate.status),
  },
  {
    title: 'Test isolation',
    key: 'test-isolation',
    status: (s) => gatedStatus(s.testIsolation.testFileCount, s.testIsolation.gate.status),
  },
  {
    title: 'Dependency hygiene (no build/impl internals)',
    key: 'dependency-hygiene',
    status: (s) =>
      gatedStatus(s.dependencyInternals.externalImporterCount, s.dependencyInternals.gate.status),
  },
  {
    title: 'Dependency declaration (no phantom deps)',
    key: 'phantom-deps',
    status: (s) =>
      gatedStatus(s.phantomDependencies.externalImporterCount, s.phantomDependencies.gate.status),
  },
  {
    title: 'Entry purity',
    key: 'entry-purity',
    status: (s) => gatedStatus(s.entryPurity.entryCount, s.entryPurity.gate.status),
  },
  {
    title: 'Import style (aliases over deep relatives)',
    key: 'import-style',
    status: (s) => gatedStatus(s.deepRelative.relativeImporterCount, s.deepRelative.gate.status),
  },
  {
    title: 'Console isolation',
    key: 'console-isolation',
    status: (s) => gatedStatus(s.consoleIsolation.libraryFileCount, s.consoleIsolation.gate.status),
  },
  {
    title: 'Env access',
    key: 'env-access',
    status: (s) => gatedStatus(s.envAccess.subjectFileCount, s.envAccess.gate.status),
  },
  {
    title: 'Stories isolation',
    key: 'stories-isolation',
    status: (s) => gatedStatus(s.storiesIsolation.storyCount, s.storiesIsolation.gate.status),
  },
  {
    title: 'UI / data separation',
    key: 'ui-data',
    status: (s) => gatedStatus(s.uiDataIsolation.componentCount, s.uiDataIsolation.gate.status),
  },
  {
    title: 'Server / client boundary',
    key: 'server-client',
    status: (s) => gatedStatus(s.serverClient.clientCount, s.serverClient.gate.status),
  },
];

const FAMILY_BY_KEY: ReadonlyMap<FamilyKey, Family> = new Map(
  FAMILIES.map((family) => [family.key, family]),
);

/** The family's name as `init` and `scan` print it. */
export const familyTitle = (key: FamilyKey): string => FAMILY_BY_KEY.get(key)?.title ?? key;

/** How a family that clears the gate is adopted in this scan: enforced, followed without a rule, or held for review. */
export function adoptionTier(key: FamilyKey, scan: ScanResult): AutoTier {
  const tier = autoTier(key);
  return tier === 'enforce' && FAMILY_BY_KEY.get(key)?.adoptable?.(scan) === false
    ? 'report-only'
    : tier;
}

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function collectDeps(packageJsonPath: string, into: Set<string>): void {
  if (!existsSync(packageJsonPath)) return;
  try {
    const json = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as Record<string, unknown>;
    for (const field of DEP_FIELDS) {
      const deps = json[field];
      if (deps && typeof deps === 'object') {
        for (const name of Object.keys(deps as Record<string, unknown>)) into.add(name);
      }
    }
  } catch {
    /* v8 ignore next -- unreadable/invalid package.json contributes no dependencies */
  }
}

export function detectStack(appDir: string): Set<string> {
  const root = path.resolve(appDir);
  const deps = new Set<string>();
  collectDeps(path.join(root, 'package.json'), deps);
  const workspaceRoot = findWorkspaceRoot(root);
  if (workspaceRoot !== root) collectDeps(path.join(workspaceRoot, 'package.json'), deps);

  const has = (name: string): boolean => deps.has(name);
  const some = (prefix: string): boolean => [...deps].some((d) => d.startsWith(prefix));
  const tokens = new Set<string>();
  if (has('next')) tokens.add('next');
  if (some('@nestjs/')) tokens.add('nest');
  if (has('@sveltejs/kit') || has('svelte')) tokens.add('svelte');
  if (has('nuxt')) tokens.add('nuxt');
  if (has('@remix-run/react') || has('@remix-run/node')) tokens.add('remix');
  if (has('react')) tokens.add('react');
  if (has('vue')) tokens.add('vue');
  if (some('@angular/')) tokens.add('angular');
  if (some('@storybook/') || has('storybook')) tokens.add('storybook');
  if (Object.keys(buildWorkspacePackageMap(workspaceRoot)).length > 0) tokens.add('monorepo');
  return tokens;
}

export interface Recommendation {
  title: string;
  rate: number | null;
  enforcer: string;
}

export interface Recommendations {
  stack: string[];
  evidence: { apps: number; asOf: string };
  enforceNow: Recommendation[];
  reportOnly: Recommendation[];
  review: Recommendation[];
  adopt: Recommendation[];
}

const byRate = (a: Recommendation, b: Recommendation): number =>
  (b.rate ?? -1) - (a.rate ?? -1) || a.title.localeCompare(b.title);

function adoptionRate(title: string, stack: ReadonlySet<string>): number | null {
  const family = ADOPTION_CATALOG.families[title];
  if (!family || family.overall === null) return null;
  let best = family.overall;
  for (const token of stack) {
    const rate = family.byStack[token];
    if (rate != null && rate > best) best = rate;
  }
  return best;
}

export function buildRecommendations(
  scan: ScanResult,
  stack: ReadonlySet<string>,
  enforcers: InstalledEnforcers,
): Recommendations {
  const enforceNow: Recommendation[] = [];
  const reportOnly: Recommendation[] = [];
  const review: Recommendation[] = [];
  const adopt: Recommendation[] = [];
  for (const family of FAMILIES) {
    const status = family.status(scan);
    const tier = adoptionTier(family.key, scan);
    const entry: Recommendation = {
      title: family.title,
      rate: adoptionRate(family.title, stack),
      enforcer: tier === 'report-only' ? '' : resolveEnforcer(family.key, enforcers),
    };
    if (status === 'AUTO' && tier !== 'review')
      (tier === 'report-only' ? reportOnly : enforceNow).push(entry);
    else if (status === 'AUTO' || status === 'SUGGEST') review.push(entry);
    else if (entry.rate === null || entry.rate >= ADOPT_THRESHOLD) adopt.push(entry);
  }
  enforceNow.sort(byRate);
  reportOnly.sort(byRate);
  review.sort(byRate);
  adopt.sort(byRate);
  return {
    stack: [...stack].sort(),
    evidence: { apps: ADOPTION_CATALOG.meta.apps, asOf: ADOPTION_CATALOG.meta.asOf },
    enforceNow,
    reportOnly,
    review,
    adopt,
  };
}

const FAMILY_BY_TITLE: ReadonlyMap<string, FamilyKey> = new Map(
  FAMILIES.map((family) => [family.title, family.key]),
);

/** The recommendations as adopted: a family is enforced exactly when an adopted rule enforces it. */
export function reconcileWithAdopted(
  rec: Recommendations,
  rules: readonly AdoptedRule[],
): Recommendations {
  const families = new Set<FamilyKey>(
    rules.flatMap((rule) => (rule.family === 'declared' ? [] : [rule.family])),
  );
  const adopted = (entry: Recommendation): boolean =>
    families.has(FAMILY_BY_TITLE.get(entry.title)!);
  const followed = rec.enforceNow
    .filter((entry) => !adopted(entry))
    .map((entry) => ({ ...entry, enforcer: '' }));
  return {
    ...rec,
    enforceNow: [...rec.enforceNow, ...rec.review].filter(adopted).sort(byRate),
    reportOnly: [...rec.reportOnly, ...followed].sort(byRate),
    review: rec.review.filter((entry) => !adopted(entry)),
  };
}
