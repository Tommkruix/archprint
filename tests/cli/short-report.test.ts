import { describe, expect, it } from 'vitest';
import type { InstalledEnforcers } from '../../src/scanner/enforcers.js';
import { type AppSummary, renderAppsTable, renderShortReport } from '../../src/cli/short-report.js';
import type { RuleSummary, ScanSummary } from '../../src/cli/summary.js';

const eslintOnly: InstalledEnforcers = {
  eslint: true,
  eslintPluginImport: false,
  dependencyCruiser: false,
  biome: false,
};
const options = { version: '9.9.9', deep: true };

const rule = (
  overrides: Partial<RuleSummary> & Pick<RuleSummary, 'family' | 'id'>,
): RuleSummary => ({
  label: overrides.family,
  statement: '',
  status: 'AUTO',
  adoption: 'enforce',
  observedConformance: 1,
  confidenceFloor: 0.9398,
  observations: 60,
  violatingFiles: 0,
  exceptions: [],
  ...overrides,
});

const layer = (from: string, to: string): RuleSummary =>
  rule({
    family: 'layer',
    id: `no-${from}-to-${to}`,
    label: `${from} !-> ${to}`,
    statement: `${from} must not import ${to}`,
    adoption: 'review',
    confidenceFloor: 0.9124,
    observations: 40,
  });

const summary = (rules: RuleSummary[], fileCount = 217): ScanSummary => ({
  fileCount,
  aliasCount: 1,
  rules,
  deadCode: { orphans: [], importedOnlyByTests: [], shipped: [] },
});

const app = (path: string, scanned: ScanSummary, enforcers = eslintOnly): AppSummary => ({
  app: path,
  argument: path,
  summary: scanned,
  enforcers,
});

const rules: RuleSummary[] = [
  rule({
    family: 'forbidden-imports',
    id: 'AP-002',
    label: 'AP-002',
    statement: 'A route handler must not import UI components.',
    observations: 217,
    violatingFiles: 1,
    observedConformance: 216 / 217,
  }),
  rule({ family: 'console-isolation', id: 'console-isolation' }),
  rule({
    family: 'cycles',
    id: 'no-cycles',
    adoption: 'report-only',
    violatingFiles: 1,
    observedConformance: 59 / 60,
  }),
  rule({
    family: 'public-api',
    id: 'no-deep-import-lib-thing',
    label: 'lib/thing',
    statement: 'import lib/thing through its public entry (barrel), not its internal files',
    confidenceFloor: 0.9036,
    observations: 36,
  }),
  layer('helpers', 'views'),
  layer('helpers', 'pages'),
  layer('lib', 'views'),
  rule({ family: 'entry-purity', id: 'entry-purity', adoption: 'review' }),
  rule({ family: 'import-style', id: 'import-style', status: 'SUGGEST', adoption: 'review' }),
  rule({ family: 'env-access', id: 'env-access', status: 'SUGGEST', adoption: 'review' }),
];

describe('renderShortReport', () => {
  it('lists enforceable rules with evidence and summarises every other tier in one line', () => {
    expect(renderShortReport(app('apps/web', summary(rules)), { ...options, setUp: false })).toBe(
      [
        'Archprint v9.9.9  apps/web: 217 TypeScript files',
        'Enforceable now (2)',
        '  AP-002             A route handler must not import UI components  (216/217 files, 1 existing exception)',
        '  console-isolation  Console isolation  (60/60 files)',
        'Followed, no rule written yet (2): Circular dependencies, Public API (barrels) (needs dependency-cruiser)',
        'Held for review (4): Layer boundaries 3, Entry purity',
        'Short of the confidence gate: 2 rules',
        'Next: archprint init apps/web enforces these; archprint explain <id> apps/web shows one rule; archprint scan apps/web --full shows all the evidence.',
      ].join('\n'),
    );
  });

  it('omits the path from the hints when the app is the current directory, and notes a fast scan', () => {
    const report = renderShortReport(app('.', summary(rules.slice(0, 1))), {
      ...options,
      deep: false,
      setUp: false,
    });
    expect(report.split('\n')[0]).toBe('Archprint v9.9.9  217 TypeScript files');
    expect(report).toContain(
      'Next: archprint init enforces these; archprint explain <id> shows one rule; archprint scan --full shows all the evidence.',
    );
    expect(report).toContain(
      '(fast scan at the specifier level; --deep resolves barrels and aliases)',
    );
  });

  it('counts a single rule short of the gate in the singular', () => {
    const report = renderShortReport(app('.', summary(rules.slice(-1))), {
      ...options,
      setUp: false,
    });
    expect(report).toContain('Short of the confidence gate: 1 rule\n');
    expect(report).toContain('Nothing enforceable yet.');
  });

  it('counts a rule whose linter is installed as enforceable', () => {
    const report = renderShortReport(
      app('.', summary(rules.slice(3, 4)), { ...eslintOnly, dependencyCruiser: true }),
      { ...options, setUp: false },
    );
    expect(report).toContain('Enforceable now (1)');
    expect(report).toContain(
      '  no-deep-import-lib-thing  Public API (barrels): lib/thing  (36/36 files)',
    );
  });

  it('points at generate once the repo is set up, since init would refuse to run', () => {
    expect(
      renderShortReport(app('.', summary(rules.slice(0, 1))), { ...options, setUp: true }),
    ).toContain('Next: archprint generate enforces these;');
  });
});

describe('renderAppsTable', () => {
  it('prints one aligned row per app, with the same tiers as the single-app report', () => {
    expect(
      renderAppsTable(
        [app('apps/web', summary(rules, 1234)), app('packages/ui', summary(rules.slice(-2), 56))],
        '.',
        options,
      ),
    ).toBe(
      [
        'Archprint v9.9.9  2 apps, 1,290 TypeScript files',
        'app          files  enforce  followed  review  short',
        'apps/web     1,234        2         2       4      2',
        'packages/ui     56        0         0       0      2',
        "Next: archprint scan <app> lists one app's rules; archprint scan --full shows every app's evidence.",
      ].join('\n'),
    );
  });

  it('names the scanned root in its hints when it is not the current directory', () => {
    expect(renderAppsTable([app('app-a', summary([]))], 'repo', options)).toContain(
      "Next: archprint scan repo/<app> lists one app's rules; archprint scan repo --full shows every app's evidence.",
    );
  });
});
