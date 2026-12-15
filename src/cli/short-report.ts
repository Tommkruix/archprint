import * as path from 'node:path';
import type { InstalledEnforcers } from '../scanner/enforcers.js';
import { formatCount } from './format-count.js';
import { bold, dim, green, yellow } from './paint.js';
import { type AutoTier, familyTitle, missingEnforcer } from './recommend.js';
import type { RuleSummary, ScanSummary } from './summary.js';

type Tier = AutoTier | 'short';

export interface AppSummary {
  /** The app's path relative to the scanned root, `.` for the root itself. */
  app: string;
  /** The app's path as a command argument from the current directory. */
  argument: string;
  summary: ScanSummary;
  /** The linters the app uses, which decide the rules `init` can write. */
  enforcers: InstalledEnforcers;
}

export interface ShortReportOptions {
  version: string;
  deep: boolean;
}

const withPath = (command: string, argument: string): string =>
  argument === '.' ? command : `${command} ${argument}`;

/** Where `init` puts the rule: one whose linter the app lacks is followed without a rule. */
function tierOf(rule: RuleSummary, enforcers: InstalledEnforcers): Tier {
  if (rule.status !== 'AUTO') return 'short';
  if (rule.adoption === 'enforce' && missingEnforcer(rule.family, enforcers) !== null)
    return 'report-only';
  return rule.adoption;
}

function byTier(
  rules: readonly RuleSummary[],
  enforcers: InstalledEnforcers,
): Record<Tier, RuleSummary[]> {
  const tiers: Record<Tier, RuleSummary[]> = {
    enforce: [],
    'report-only': [],
    review: [],
    short: [],
  };
  for (const rule of rules) tiers[tierOf(rule, enforcers)].push(rule);
  return tiers;
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

function ruleName(rule: RuleSummary): string {
  if (rule.family === 'forbidden-imports') return rule.statement.replace(/\.$/, '');
  const title = familyTitle(rule.family);
  return rule.label === rule.family ? title : `${title}: ${rule.label}`;
}

function evidence(rule: RuleSummary): string {
  const conforming = rule.observations - rule.violatingFiles;
  const exceptions =
    rule.violatingFiles === 0 ? '' : `, ${plural(rule.violatingFiles, 'existing exception')}`;
  return `${formatCount(conforming)}/${formatCount(rule.observations)} files${exceptions}`;
}

/** Family names, with a count when a family has several rules, in first-seen order. */
function familyCounts(
  rules: readonly RuleSummary[],
  name: (family: RuleSummary['family']) => string = familyTitle,
): string {
  const counts = new Map<string, number>();
  for (const rule of rules) {
    const title = name(rule.family);
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return [...counts].map(([title, count]) => (count > 1 ? `${title} ${count}` : title)).join(', ');
}

const fastNote = (deep: boolean): string[] =>
  deep ? [] : [dim('(fast scan at the specifier level; --deep resolves barrels and aliases)')];

/**
 * The default `scan` report for one app: the rules `init` would enforce, and how many others there are.
 * `setUp` says `.archprint/` exists already, so `generate` adds the rules (`init` would refuse to run).
 */
export function renderShortReport(
  { app, argument, summary, enforcers }: AppSummary,
  { version, deep, setUp }: ShortReportOptions & { setUp: boolean },
): string {
  const tiers = byTier(summary.rules, enforcers);
  const where = app === '.' ? '' : `${app}: `;
  const lines = [
    `${bold(`Archprint v${version}`)}  ${where}${formatCount(summary.fileCount)} TypeScript files`,
  ];
  if (tiers.enforce.length > 0) {
    lines.push(green(bold(`Enforceable now (${tiers.enforce.length})`)));
    const width = Math.max(...tiers.enforce.map((rule) => rule.id.length));
    for (const rule of tiers.enforce)
      lines.push(`  ${rule.id.padEnd(width)}  ${ruleName(rule)}  ${dim(`(${evidence(rule)})`)}`);
  } else {
    lines.push(dim('Nothing enforceable yet.'));
  }
  if (tiers['report-only'].length > 0) {
    const followed = (family: RuleSummary['family']): string => {
      const missing = missingEnforcer(family, enforcers);
      return missing === null ? familyTitle(family) : `${familyTitle(family)} (needs ${missing})`;
    };
    lines.push(
      `Followed, no rule written yet (${tiers['report-only'].length}): ${familyCounts(tiers['report-only'], followed)}`,
    );
  }
  if (tiers.review.length > 0)
    lines.push(yellow(`Held for review (${tiers.review.length}): ${familyCounts(tiers.review)}`));
  if (tiers.short.length > 0)
    lines.push(dim(`Short of the confidence gate: ${plural(tiers.short.length, 'rule')}`));
  const full = `${withPath('archprint scan', argument)} --full shows all the evidence.`;
  const adopt = withPath(setUp ? 'archprint generate' : 'archprint init', argument);
  lines.push(
    dim(
      tiers.enforce.length > 0
        ? `Next: ${adopt} enforces these; ${withPath('archprint explain <id>', argument)} shows one rule; ${full}`
        : `Next: ${full}`,
    ),
    ...fastNote(deep),
  );
  return lines.join('\n');
}

/** The default `scan` report for several apps under `root` (a command argument): one row per app. */
export function renderAppsTable(
  apps: readonly AppSummary[],
  root: string,
  { version, deep }: ShortReportOptions,
): string {
  const files = apps.reduce((total, { summary }) => total + summary.fileCount, 0);
  const rows = apps.map(({ app, summary, enforcers }) => {
    const tiers = byTier(summary.rules, enforcers);
    return [
      app,
      formatCount(summary.fileCount),
      String(tiers.enforce.length),
      String(tiers['report-only'].length),
      String(tiers.review.length),
      String(tiers.short.length),
    ];
  });
  const header = ['app', 'files', 'enforce', 'followed', 'review', 'short'];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]!.length)),
  );
  const format = (row: readonly string[]): string =>
    row
      .map((cell, column) =>
        column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!),
      )
      .join('  ');
  const oneApp = root === '.' ? '<app>' : path.join(root, '<app>');
  return [
    `${bold(`Archprint v${version}`)}  ${apps.length} apps, ${formatCount(files)} TypeScript files`,
    dim(format(header)),
    ...rows.map(format),
    dim(
      `Next: archprint scan ${oneApp} lists one app's rules; ${withPath('archprint scan', root)} --full shows every app's evidence.`,
    ),
    ...fastNote(deep),
  ].join('\n');
}
