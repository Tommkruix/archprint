import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { AllowError, runAllow } from './allow.js';
import { InvalidAllowError, LEGACY_ALLOW_FILE } from './allowed-exceptions.js';
import { adoptedAllowances, excludeAllowed } from './allowed-evidence.js';
import { InvalidRulesError, LEGACY_RULES_FILE } from './adopted-rules.js';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { referenceGraphs } from '../detector/reference-graph.js';
import { checkSelfConsistency } from '../detector/self-consistency.js';
import { discoverAppDirs } from '../scanner/app-dirs.js';
import { detectEnforcers, type InstalledEnforcers } from '../scanner/enforcers.js';
import { hasTsConfig, scanRepo, type ScanResult, type ScannedPattern } from './scan.js';
import {
  renderExplain,
  renderInit,
  renderReport,
  renderRecommendations,
  renderRuleExplain,
} from './report.js';
import { findRule, ruleNames } from './rule-ref.js';
import { buildRecommendations, detectStack } from './recommend.js';
import { renderAppsTable, renderShortReport } from './short-report.js';
import { summarizeRules, toScanSummary } from './summary.js';
import { ARCHPRINT_DIR, FAMILY_NAMES, emitOne } from './generate.js';
import { writeLayout } from './layout.js';
import { runEslintCheck } from './eslint-check.js';
import { formatExceptions } from './ratchet.js';
import { CONFIG_FILE, readConfig, recordManagedFiles } from './archprint-config.js';
import { assertRealDirectory, ownedPath, staysInsideItsFolder } from '../generator/owned-paths.js';
import { stripAdoptionSection } from './adoption-readme.js';
import { removeIgnoreEntry } from './ignore-file.js';
import { OUTPUTS_MANIFEST_FILE, readOutputs, removeIfEmpty } from './outputs-manifest.js';
import { LEGACY_DIR, hasLegacyLayout, runMigration } from './migrate.js';
import { WIRING_TOOLS } from './wiring.js';
import {
  checkExitCode,
  checkJson,
  githubAnnotations,
  githubSummary,
  renderCheckText,
  runCheck,
  type FailOn,
} from './check.js';
import { CheckSetupError } from './check-git.js';
import { parseMappingJson } from './declared-mapping.js';
import {
  describeDeclared,
  findDeclared,
  isDeclaredRef,
  renderDeclaredExplain,
} from './declared-adoption.js';
import { buildGapReport, renderGapReport } from './gap-report.js';

const LEGACY_ROOT_CONFIG = 'archprint.json';

export function readVersion(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return (
    JSON.parse(readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8')) as {
      version: string;
    }
  ).version;
}

function countStructuralAuto(scan: ScanResult): number {
  const groups = [
    scan.layerBoundaries,
    scan.roleLayering.boundaries,
    scan.featureSlices.groups,
    scan.appIsolation.groups,
  ];
  const singles = [
    scan.entryPurity,
    scan.envAccess,
    scan.workspacePackageApi,
    scan.storiesIsolation,
    scan.uiDataIsolation,
    scan.serverClient,
  ];
  return (
    groups.reduce((n, g) => n + g.filter((x) => x.gate.status === 'AUTO').length, 0) +
    singles.filter((s) => s.gate.status === 'AUTO').length
  );
}

const EMIT_TARGETS = ['eslint', 'dependency-cruiser', 'all'];

function applyEmitOverride(detected: InstalledEnforcers, emit?: string): InstalledEnforcers {
  switch (emit) {
    case 'eslint':
      return { ...detected, eslint: true, dependencyCruiser: false };
    case 'dependency-cruiser':
      return { ...detected, eslint: false, dependencyCruiser: true };
    case 'all':
      return { ...detected, eslint: true, dependencyCruiser: true };
    default:
      return detected;
  }
}

function resolveApp(input: string): string {
  const appDir = path.resolve(input);
  if (hasTsConfig(appDir)) return appDir;
  const discovered = discoverAppDirs(appDir);
  if (discovered.length === 1) return discovered[0]!;
  if (discovered.length > 1) {
    const list = discovered.map((dir) => `  ${displayPath(dir, appDir)}`).join('\n');
    throw new Error(
      `No tsconfig.json in ${displayPath(appDir)}, but found ${discovered.length} app directories. Point archprint at one (e.g. \`${displayPath(discovered[0]!, appDir)}\`):\n${list}`,
    );
  }
  throw new Error(
    `No tsconfig.json in ${appDir}. Point archprint at an app directory (for a monorepo, e.g. apps/web).`,
  );
}

function reportFolded(folded: readonly string[], configPath: string): void {
  if (folded.length > 0) console.log(`Moved ${folded.join(' and ')} into ${configPath}.`);
}

function displayPath(target: string, cwd: string = process.cwd()): string {
  const relative = path.relative(cwd, target);
  return relative === '' ? '.' : relative.startsWith('..') ? target : relative;
}

const splitIds = (list: string | undefined): string[] | undefined =>
  list
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean);

/** Whether a flag other than --check and --out was given, so `generate --check` writes before it checks. */
function generationFlagsPassed(command: Command): boolean {
  return command.options
    .map((option) => option.attributeName())
    .some(
      (name) => name !== 'check' && name !== 'out' && command.getOptionValueSource(name) === 'cli',
    );
}

function findPattern(
  input: string,
  id: string,
  deep: boolean,
): { appDir: string; pattern: ScannedPattern } {
  const appDir = resolveApp(input);
  const pattern = scanRepo(appDir, { deep }).patterns.find(
    (candidate) => candidate.config.id.toLowerCase() === id.toLowerCase(),
  );
  if (!pattern) throw new Error(`No pattern "${id}" found in ${appDir}.`);
  return { appDir, pattern };
}

export function buildProgram(version = readVersion()): Command {
  const program = new Command();
  program
    .name('archprint')
    .description(
      'Mine the architecture rules your repo already enforces, with the evidence attached.',
    )
    .version(version)
    .exitOverride();

  program
    .command('init')
    .description(
      'Set up archprint for this repo: detect the stack, enforce the rules your code already follows, and record what to adopt next',
    )
    .argument('[path]', 'app directory', '.')
    .option('-o, --out <dir>', 'output directory for the generated rules', ARCHPRINT_DIR)
    .option('--fast', 'skip barrel/alias resolution (faster, less accurate)')
    .option(
      '--include-structural',
      'also enforce the structural-inference families (held for review by default)',
    )
    .option('--expand', 'also write the per-family files, rule cards, and fixtures')
    .option('--readme', 'also add an archprint section to README.md listing the adopted rules')
    .option('--force', `overwrite an existing ${ARCHPRINT_DIR}/${CONFIG_FILE} and rules`)
    .action(
      (
        input: string,
        options: {
          out: string;
          fast?: boolean;
          includeStructural?: boolean;
          expand?: boolean;
          readme?: boolean;
          force?: boolean;
        },
      ) => {
        const appDir = resolveApp(input);
        const cwd = process.cwd();
        if (hasLegacyLayout(cwd)) {
          console.error(
            `Found an older archprint layout (${LEGACY_DIR}/). Run 'archprint migrate' to upgrade it first.`,
          );
          process.exitCode = 1;
          return;
        }
        const outDir = path.resolve(options.out);
        if (readConfig(outDir) !== null && !options.force) {
          console.error(
            `${path.join(options.out, CONFIG_FILE)} already exists. Re-run with --force to overwrite, or use 'archprint generate' directly.`,
          );
          process.exitCode = 1;
          return;
        }
        const scan = excludeAllowed(
          scanRepo(appDir, { deep: !options.fast }),
          adoptedAllowances(outDir),
        );
        const issues = checkSelfConsistency(scan);
        /* v8 ignore start -- defensive guardrail: fires only if a detector regresses into inconsistency */
        if (issues.length > 0) {
          console.error(
            'Refusing to init: a rule failed the self-consistency check (its evidence does not match what it would enforce):',
          );
          for (const issue of issues) console.error(`  - ${issue.rule}: ${issue.problem}`);
          process.exitCode = 1;
          return;
        }
        /* v8 ignore stop */
        const structural = options.includeStructural ?? false;
        const enforcers = detectEnforcers(scan.appDir);
        const recommendations = buildRecommendations(scan, detectStack(appDir), enforcers);
        const { files, folded, configPath, touched } = writeLayout(scan, outDir, {
          structural,
          enforcers,
          expand: options.expand,
          mode: options.fast ? 'fast' : 'deep',
          version,
          recommendations,
          app: displayPath(appDir, cwd),
          cwd,
          readme: options.readme,
          reset: true,
        });
        const config = readConfig(outDir);
        /* v8 ignore next -- writeLayout always writes a readable config */
        if (config === null) return;
        console.log(renderInit(config, touched, files.length, structural, version));
        reportFolded(folded, displayPath(configPath, cwd));
        if (options.fast) {
          console.log(
            '\nWarning: rules came from a fast specifier-level scan; re-run without --fast before enforcing.',
          );
        }
      },
    );

  program
    .command('scan')
    .description('Scan an app and report the rules it already follows')
    .argument('[path]', 'app directory (contains tsconfig.json)', '.')
    .option('--deep', 'resolve imports through barrels/aliases (slower, more accurate)')
    .option('--json', 'emit a machine-readable JSON summary instead of the human report')
    .option('--full', 'print the full report: every rule with its evidence, for every app')
    .action((input: string, options: { deep?: boolean; json?: boolean; full?: boolean }) => {
      const root = path.resolve(input);
      const appDirs = discoverAppDirs(root);
      if (appDirs.length === 0) {
        throw new Error(
          `No tsconfig.json found under ${root}. Point archprint at an app directory (a directory with a tsconfig.json); a monorepo root is fine.`,
        );
      }
      const references = referenceGraphs();
      if (options.json) {
        const apps = appDirs.map((appDir) => ({
          app: displayPath(appDir, root),
          ...toScanSummary(scanRepo(appDir, { deep: options.deep, references })),
        }));
        console.log(JSON.stringify({ archprintVersion: version, apps }, null, 2));
        return;
      }
      if (!options.full) {
        const apps = appDirs.map((appDir) => ({
          app: displayPath(appDir, root),
          argument: displayPath(appDir),
          summary: toScanSummary(scanRepo(appDir, { deep: options.deep, references })),
          enforcers: detectEnforcers(appDir),
        }));
        const report = { version, deep: options.deep === true };
        console.log(
          apps.length === 1
            ? renderShortReport(apps[0]!, {
                ...report,
                setUp: readConfig(path.resolve(ARCHPRINT_DIR)) !== null,
              })
            : renderAppsTable(apps, displayPath(root), report),
        );
        return;
      }
      const started = performance.now();
      const reports = appDirs.map((appDir) => {
        const scan = scanRepo(appDir, { deep: options.deep, references });
        const label = appDirs.length > 1 ? `### ${path.relative(root, appDir) || '.'}\n` : '';
        return label + renderReport(scan, version, undefined, options.deep);
      });
      console.log(reports.join('\n\n'));
      if (appDirs.length > 1) {
        const elapsed = ((performance.now() - started) / 1000).toFixed(1);
        console.log(`\nScanned ${appDirs.length} app directories in ${elapsed}s.`);
      }
    });

  program
    .command('generate')
    .description('Write the archprint rules for every AUTO pattern (resolves the graph by default)')
    .argument('[path]', 'app directory', '.')
    .option('-o, --out <dir>', 'output directory', ARCHPRINT_DIR)
    .option(
      '--fast',
      'skip barrel/alias resolution (faster, may mint a rule the full graph rejects)',
    )
    .option(
      '--include-structural',
      'also emit the structural-inference families (layer, role, entry-purity, ui/data, server/client, feature-slice, app-isolation, stories, env, workspace-package) as AUTO. Held for review by default: the Phase A audit found their inferred layers/roles can be wrong; review before enforcing.',
    )
    .option(
      '--rule <id>',
      'emit a single rule by id (e.g. AP-001) after reviewing its evidence with `explain`, including a SUGGEST rule',
    )
    .option(
      '--emit <target>',
      'force the output format regardless of detected tooling: eslint, dependency-cruiser, or all',
    )
    .option('--no-graph', 'skip the layer dependency graph (Mermaid and Graphviz, with --expand)')
    .option('--expand', 'also write the per-family files, rule cards, fixtures, and graph')
    .option('--readme', 'also add an archprint section to README.md summarizing what is enforced')
    .option(
      '--only <family>',
      `adopt one rule family, keeping the rules adopted before (${FAMILY_NAMES.join(', ')})`,
    )
    .option(
      '--rules <ids>',
      'adopt these rules, keeping the rules adopted before (comma-separated ids, e.g. AP-002,import-style,no-lib-to-app)',
    )
    .option(
      '--baseline',
      'with --rules: adopt the named rules even below the confidence gate, recording what breaks them today as exceptions that generate then only removes as they are fixed',
    )
    .option(
      '--declare <mapping>',
      'adopt the rules your CLAUDE.md or AGENTS.md states, from the mapping your agent wrote for archprint gap-report (a JSON file, "-" reads it from stdin); with --baseline, also those the code breaks today',
    )
    .option(
      '--reset',
      'start from the default rule set instead of keeping the rules adopted before, and list the ones it removes',
    )
    .option(
      '--remove <ids>',
      'remove these adopted rules (comma-separated ids); later runs leave them out until you adopt them again with --rules or --declare',
    )
    .option(
      '--check',
      'run the generated eslint rules against the repo and report pass/fail; on its own it checks the rules already generated and writes nothing',
    )
    .action(
      async (
        input: string,
        options: {
          out: string;
          fast?: boolean;
          includeStructural?: boolean;
          rule?: string;
          emit?: string;
          graph?: boolean;
          expand?: boolean;
          readme?: boolean;
          only?: string;
          rules?: string;
          reset?: boolean;
          remove?: string;
          baseline?: boolean;
          declare?: string;
          check?: boolean;
        },
        command: Command,
      ) => {
        if (options.check && !generationFlagsPassed(command)) {
          await runEslintCheck(resolveApp(input), path.resolve(options.out));
          return;
        }
        if (options.emit !== undefined && !EMIT_TARGETS.includes(options.emit)) {
          console.error(
            `Invalid --emit target '${options.emit}'. Use: ${EMIT_TARGETS.join(', ')}.`,
          );
          process.exitCode = 1;
          return;
        }
        if (
          options.only !== undefined &&
          !(FAMILY_NAMES as readonly string[]).includes(options.only)
        ) {
          console.error(
            `Invalid --only family '${options.only}'. Use one of: ${FAMILY_NAMES.join(', ')}.`,
          );
          process.exitCode = 1;
          return;
        }
        if (hasLegacyLayout(process.cwd())) {
          console.error(
            `Found an older archprint layout (${LEGACY_DIR}/). Run 'archprint migrate' to upgrade it first.`,
          );
          process.exitCode = 1;
          return;
        }
        if (options.rule !== undefined) {
          const cwd = process.cwd();
          const outDir = path.resolve(options.out);
          assertRealDirectory(outDir);
          const { appDir, pattern } = findPattern(input, options.rule, !options.fast);
          const dir = emitOne(pattern, appDir, outDir);
          recordManagedFiles(outDir, cwd, version, [dir]);
          console.log(`generated ${path.relative(cwd, dir)}/`);
          if (options.fast) {
            console.log(
              'Warning: generated from a fast specifier-level scan; re-run without --fast to confirm no barrel/alias-hidden violations before enforcing.',
            );
          }
          return;
        }
        const scan = excludeAllowed(
          scanRepo(resolveApp(input), { deep: !options.fast }),
          adoptedAllowances(path.resolve(options.out)),
        );
        const issues = checkSelfConsistency(scan);
        /* v8 ignore start -- defensive guardrail: fires only if a detector regresses into inconsistency */
        if (issues.length > 0) {
          console.error(
            'Refusing to generate: a rule failed the self-consistency check (its evidence does not match what it would enforce):',
          );
          for (const issue of issues) console.error(`  - ${issue.rule}: ${issue.problem}`);
          process.exitCode = 1;
          return;
        }
        /* v8 ignore stop */
        const cwd = process.cwd();
        const outDir = path.resolve(options.out);
        const structural = options.includeStructural ?? false;
        const heldStructuralAuto = structural ? 0 : countStructuralAuto(scan);
        const enforcers = applyEmitOverride(detectEnforcers(scan.appDir), options.emit);
        const recommendations = buildRecommendations(scan, detectStack(scan.appDir), enforcers);
        const ruleIds = splitIds(options.rules);
        const removeIds = splitIds(options.remove);
        if (options.baseline && ruleIds === undefined && options.declare === undefined) {
          console.error(
            '--baseline adopts only the rules you name; pass them with --rules (or --declare), e.g. --rules no-lib-to-hooks --baseline.',
          );
          process.exitCode = 1;
          return;
        }
        if (ruleIds !== undefined && ruleIds.length === 0) {
          console.error('--rules needs at least one rule id, e.g. --rules AP-002,no-lib-to-app.');
          process.exitCode = 1;
          return;
        }
        if (removeIds !== undefined && removeIds.length === 0) {
          console.error('--remove needs at least one rule id, e.g. --remove AP-002,no-lib-to-app.');
          process.exitCode = 1;
          return;
        }
        if (removeIds !== undefined && options.reset) {
          console.error(
            '--reset already removes every adopted rule; use --remove on its own to remove some of them.',
          );
          process.exitCode = 1;
          return;
        }
        const {
          files,
          removed,
          folded,
          configPath,
          adopted,
          kept,
          dropped,
          reset,
          removedRules,
          fixed,
          firstRecorded,
          remeasured,
          baselined,
          declared,
        } = writeLayout(scan, outDir, {
          structural,
          enforcers,
          graph: options.graph,
          expand: options.expand,
          only: options.only,
          ruleIds,
          reset: options.reset,
          remove: removeIds,
          baseline: options.baseline,
          declare:
            options.declare === undefined
              ? undefined
              : parseMappingJson(
                  readFileSync(options.declare === '-' ? 0 : options.declare, 'utf8'),
                ),
          mode: options.fast ? 'fast' : 'deep',
          version,
          recommendations,
          app: displayPath(scan.appDir, cwd),
          cwd,
          readme: options.readme,
        });
        if (removed.length > 0) {
          console.log(
            `Refreshed: removed ${removed.length} stale archprint output(s) before writing.`,
          );
        }
        reportFolded(folded, displayPath(configPath, cwd));
        if (adopted.length > 0)
          console.log(`Adopted ${adopted.length} rule(s): ${adopted.join(', ')}.`);
        if (kept.length > 0)
          console.log(`Kept ${kept.length} previously adopted rule(s): ${kept.join(', ')}.`);
        if (dropped.length > 0)
          console.log(
            `Dropped ${dropped.length} previously adopted rule(s) the current scan no longer generates: ${dropped.join(', ')}. Review their evidence with 'archprint scan --full'.`,
          );
        if (reset.length > 0)
          console.log(
            `Reset to the default rules: removed ${reset.length} previously adopted rule(s): ${reset.join(', ')}.`,
          );
        if (removedRules.length > 0)
          console.log(
            `Removed ${removedRules.length} adopted rule(s): ${removedRules.join(', ')}. Later runs of generate leave them out; adopt one again with --rules <id> (a rule your context files state, with --declare).`,
          );
        if (fixed.length > 0)
          console.log(
            `Fixed since the last run, so the rules now apply to them:\n${formatExceptions(fixed)}`,
          );
        if (baselined.length > 0)
          console.log(
            `Adopted with a baseline: these break the rules today and are recorded as exceptions, which generate only removes as they are fixed:\n${formatExceptions(baselined)}`,
          );
        for (const line of describeDeclared(declared, enforcers.eslint)) console.log(line);
        if (remeasured.length > 0)
          console.log(
            `Measured again, since these rules were adopted from a ${options.fast ? 'full' : 'fast'} scan and this run is ${options.fast ? 'fast' : 'full'}; run in the rule's mode to compare:\n${formatExceptions(remeasured)}`,
          );
        if (firstRecorded.length > 0)
          console.log(
            `Recorded the existing exceptions of rules adopted by an earlier archprint; from now on generate only removes them as they are fixed:\n${formatExceptions(firstRecorded)}`,
          );
        if (files.length === 0) {
          if (heldStructuralAuto > 0) {
            console.log(
              `No mechanical AUTO rules to generate. ${heldStructuralAuto} structural rule(s) are held for review; pass --include-structural to emit them (review before enforcing).`,
            );
          } else {
            console.log('No AUTO rules to generate.');
          }
          return;
        }
        for (const file of files) {
          const relative = path.relative(cwd, file);
          console.log(`generated ${relative.startsWith('..') ? file : relative}`);
        }
        if (heldStructuralAuto > 0) {
          console.log(
            `Held ${heldStructuralAuto} structural rule(s) for review (layer / role / entry-purity / ui-data / server-client / ...): their inferred layers/roles can be wrong. Review with 'archprint scan --full', then pass --include-structural to emit them.`,
          );
        }
        if (options.fast) {
          console.log(
            'Warning: generated from a fast specifier-level scan; re-run without --fast to confirm no barrel/alias-hidden violations before enforcing.',
          );
        }
        if (options.check) await runEslintCheck(scan.appDir, outDir);
      },
    );

  program
    .command('recommend')
    .description('Recommend a rule set for this repo (or a fresh one) from its stack and evidence')
    .argument('[path]', 'app directory', '.')
    .option('--json', 'emit a machine-readable JSON summary instead of the human report')
    .action((input: string, options: { json?: boolean }) => {
      const root = path.resolve(input);
      const appDirs = discoverAppDirs(root);
      if (appDirs.length === 0) {
        throw new Error(
          `No tsconfig.json found under ${root}. Point archprint at an app directory (a directory with a tsconfig.json); a monorepo root is fine.`,
        );
      }
      const references = referenceGraphs();
      const recommendFor = (appDir: string) =>
        buildRecommendations(
          scanRepo(appDir, { deep: false, references }),
          detectStack(appDir),
          detectEnforcers(appDir),
        );
      if (options.json) {
        const apps = appDirs.map((appDir) => ({
          app: displayPath(appDir, root),
          ...recommendFor(appDir),
        }));
        console.log(JSON.stringify({ archprintVersion: version, apps }, null, 2));
        return;
      }
      const reports = appDirs.map((appDir) => {
        const label = appDirs.length > 1 ? `### ${path.relative(root, appDir) || '.'}\n` : '';
        return label + renderRecommendations(recommendFor(appDir), version);
      });
      console.log(reports.join('\n\n'));
    });

  program
    .command('explain')
    .description('Show the gate evidence behind a rule')
    .argument(
      '<rule>',
      'rule id, label or ESLint name, e.g. AP-002, no-lib-to-app, "lib !-> app" or archprint/no-lib-to-app',
    )
    .argument('[path]', 'app directory', '.')
    .option('--deep', 'resolve imports through barrels/aliases (slower, more accurate)')
    .action((ref: string, input: string, options: { deep?: boolean }) => {
      if (isDeclaredRef(ref)) {
        const declared = findDeclared(ref, path.resolve(ARCHPRINT_DIR));
        if (declared === undefined) {
          throw new Error(
            `No declared rule "${ref}" in ${ARCHPRINT_DIR}/config.json. Adopt one with archprint generate --declare <mapping>.`,
          );
        }
        console.log(renderDeclaredExplain(declared));
        return;
      }
      const appDir = resolveApp(input);
      const scan = scanRepo(appDir, { deep: Boolean(options.deep) });
      const pattern = findRule(
        ref,
        scan.patterns.map((candidate) => ({ ...candidate, id: candidate.config.id })),
      );
      if (pattern !== undefined) {
        console.log(renderExplain(pattern, appDir));
        return;
      }
      const rules = summarizeRules(scan);
      const rule = findRule(ref, rules);
      if (rule === undefined) {
        throw new Error(
          `No rule "${ref}" found in ${appDir}. Rules found: ${ruleNames(rules).join(', ') || 'none'}.`,
        );
      }
      console.log(renderRuleExplain(rule));
    });

  program
    .command('gap-report')
    .description(
      'Verify the rules your context files state (CLAUDE.md, AGENTS.md) against the code: your agent maps each rule-like sentence to a template, archprint checks the mapping and measures what follows or breaks it. Writes nothing.',
    )
    .argument('<mapping>', 'the mapping your agent wrote, a JSON file ("-" reads it from stdin)')
    .argument('[path]', 'repository root, where the context files are', '.')
    .option('--json', 'print the report as JSON')
    .action((mapping: string, input: string, options: { json?: boolean }) => {
      const text = readFileSync(mapping === '-' ? 0 : mapping, 'utf8');
      const report = buildGapReport(input, parseMappingJson(text));
      console.log(options.json ? JSON.stringify(report, null, 2) : renderGapReport(report));
    });

  program
    .command('wire')
    .description(
      "Reference archprint's generated rules from the enforcement tools your repo uses (managed, reversible)",
    )
    .option('-o, --out <dir>', 'output directory that holds the generated rules', ARCHPRINT_DIR)
    .option('--dry-run', 'show what would change without writing')
    .action((options: { out: string; dryRun?: boolean }) => {
      const cwd = process.cwd();
      const outDir = path.resolve(options.out);
      const active = WIRING_TOOLS.filter((tool) => tool.hasOutputs(outDir));
      if (active.length === 0) {
        console.error(
          `No generated rules in ${displayPath(outDir)}. Run 'archprint generate' (or 'archprint init') first.`,
        );
        process.exitCode = 1;
        return;
      }
      for (const tool of active) {
        const aggregate = tool.aggregatePath(outDir);
        const configPath = tool.findConfig(cwd);
        if (!configPath || !tool.canEdit(configPath)) {
          const reference = tool.reference(configPath ? path.dirname(configPath) : cwd, aggregate);
          const where = configPath
            ? `${displayPath(configPath)} cannot be edited automatically`
            : `no ${tool.name} config found`;
          console.log(`[${tool.name}] ${where}. Add this manually:`);
          console.log('');
          console.log(tool.snippet(reference));
          console.log('');
          continue;
        }
        const reference = tool.reference(path.dirname(configPath), aggregate);
        const result = tool.apply(readFileSync(configPath, 'utf8'), reference);
        if (!result.changed) {
          console.log(
            result.reason === 'already-wired'
              ? `[${tool.name}] ${displayPath(configPath)} is already wired.`
              : `[${tool.name}] could not edit ${displayPath(configPath)} (${result.reason}). Add this manually:\n\n${tool.snippet(reference)}\n`,
          );
          continue;
        }
        if (options.dryRun) {
          console.log(
            `[${tool.name}] would wire ${displayPath(configPath)} -> ${displayPath(aggregate)}.`,
          );
          continue;
        }
        if (!staysInsideItsFolder(configPath)) {
          console.log(
            `[${tool.name}] ${displayPath(configPath)} links outside the repository, so archprint leaves it alone.`,
          );
          continue;
        }
        writeFileSync(configPath, result.content!);
        console.log(
          `[${tool.name}] wired ${displayPath(configPath)} -> ${displayPath(aggregate)}.`,
        );
      }
      if (!options.dryRun) console.log("Run 'archprint eject' to undo.");
    });

  program
    .command('eject')
    .description("Remove archprint's generated files, its config, and any wired references")
    .option('-o, --out <dir>', 'output directory that holds the generated rules', ARCHPRINT_DIR)
    .option('--dry-run', 'list what would be removed without deleting anything')
    .action((options: { out: string; dryRun?: boolean }) => {
      const cwd = process.cwd();
      const outDir = path.resolve(options.out);
      assertRealDirectory(outDir);
      if (!ownedPath(cwd, outDir)) {
        throw new Error(
          `--out must be a folder inside ${cwd}, not the folder itself or outside it.`,
        );
      }
      const config = readConfig(outDir);
      const targets: string[] = [];
      const add = (file: string | null): void => {
        if (file !== null && existsSync(file) && !targets.includes(file)) targets.push(file);
      };
      if (config)
        for (const relative of config.managed.files)
          add(ownedPath(outDir, path.resolve(cwd, relative)));
      for (const relative of readOutputs(outDir)) add(ownedPath(outDir, relative));
      add(ownedPath(outDir, OUTPUTS_MANIFEST_FILE));
      add(ownedPath(outDir, CONFIG_FILE));
      add(ownedPath(outDir, LEGACY_RULES_FILE));
      add(ownedPath(outDir, LEGACY_ALLOW_FILE));
      add(path.resolve(cwd, LEGACY_ROOT_CONFIG));
      const legacyDir = path.resolve(cwd, LEGACY_DIR);
      if (legacyDir !== outDir) {
        for (const relative of readOutputs(legacyDir)) add(ownedPath(legacyDir, relative));
        add(ownedPath(legacyDir, OUTPUTS_MANIFEST_FILE));
      }
      const wired = WIRING_TOOLS.map((tool) => ({ tool, configPath: tool.findConfig(cwd) })).filter(
        (entry) =>
          entry.configPath !== null && entry.tool.isWired(readFileSync(entry.configPath, 'utf8')),
      );
      const readmePath = path.join(cwd, 'README.md');
      const stripReadme = config?.managed.readme === true;
      if (targets.length === 0 && wired.length === 0 && !stripReadme) {
        console.log('Nothing to eject: no archprint outputs found here.');
        return;
      }
      if (options.dryRun) {
        console.log('Would remove:');
        for (const target of targets) console.log(`  ${displayPath(target)}`);
        for (const { configPath } of wired) console.log(`  unwire ${displayPath(configPath!)}`);
        if (stripReadme) console.log(`  strip archprint section from ${displayPath(readmePath)}`);
        return;
      }
      for (const { tool, configPath } of wired)
        if (staysInsideItsFolder(configPath!))
          writeFileSync(configPath!, tool.remove(readFileSync(configPath!, 'utf8')));
      for (const target of targets) rmSync(target, { recursive: true, force: true });
      removeIfEmpty(outDir);
      if (legacyDir !== outDir) removeIfEmpty(legacyDir);
      if (stripReadme) stripAdoptionSection(readmePath, config!.managed.readmeCreated);
      if (config?.managed.prettierignore)
        removeIgnoreEntry(path.join(cwd, '.prettierignore'), {
          deleteIfEmpty: config.managed.prettierignoreCreated,
        });
      if (config?.managed.npmignore)
        removeIgnoreEntry(path.join(cwd, '.npmignore'), {
          deleteIfEmpty: config.managed.npmignoreCreated,
        });
      console.log(`Ejected ${targets.length + wired.length} archprint artifact(s):`);
      for (const target of targets) console.log(`  removed ${displayPath(target)}`);
      for (const { configPath } of wired) console.log(`  unwired ${displayPath(configPath!)}`);
    });

  program
    .command('mcp')
    .description(
      'Run archprint as an MCP server for Claude, Cursor, and other agents. Read-only tools: scan, recommend, explain, check, gap report. Serves over stdio by default; --http runs a remote server that scans a public repo by URL (scan, recommend, explain).',
    )
    .option('--http', 'serve over HTTP (Streamable HTTP) instead of stdio, for remote clients')
    .option('--port <port>', 'port for --http', process.env.PORT ?? '8848')
    .option('--host <host>', 'host for --http', '0.0.0.0')
    /* v8 ignore start -- thin glue: dynamic import + start a blocking server */
    .action(async (options: { http?: boolean; port: string; host: string }) => {
      if (options.http) {
        const { createRemoteHttpServer } = await import('../mcp/remote/http.js');
        const port = Number(options.port) || 8848;
        createRemoteHttpServer(version).listen(port, options.host, () => {
          console.error(`archprint MCP server listening on http://${options.host}:${port}/mcp`);
        });
        return;
      }
      const { startMcpServer } = await import('../mcp/server.js');
      await startMcpServer(version);
    });
  /* v8 ignore stop */

  program
    .command('check')
    .description(
      'Report the violations of your adopted rules that a change introduces, compared with a base branch or commit. For CI: warning only unless --fail-on new.',
    )
    .argument('[path]', 'app directory (defaults to the app recorded in .archprint/config.json)')
    .option('--base <ref>', 'branch or commit to compare against (default: origin/HEAD)')
    .option('--fail-on <mode>', 'exit 1 on new violations with "new"; "none" never fails', 'none')
    .option('--format <format>', 'text, json, or github (annotations and a step summary)', 'text')
    .option('-o, --out <dir>', 'directory that holds the generated rules', ARCHPRINT_DIR)
    .action(
      (
        input: string | undefined,
        options: { base?: string; failOn: string; format: string; out: string },
      ) => {
        if (options.failOn !== 'none' && options.failOn !== 'new') {
          throw new Error(`--fail-on must be "none" or "new", not "${options.failOn}".`);
        }
        if (!['text', 'json', 'github'].includes(options.format)) {
          throw new Error(`--format must be text, json, or github, not "${options.format}".`);
        }
        const failOn = options.failOn as FailOn;
        let result;
        try {
          result = runCheck({
            cwd: process.cwd(),
            out: options.out,
            path: input,
            base: options.base,
          });
        } catch (error) {
          if (!(error instanceof CheckSetupError)) throw error;
          console.error(`archprint check could not run: ${error.message}`);
          process.exitCode = 2;
          return;
        }
        if (options.format === 'json') {
          console.log(JSON.stringify(checkJson(result, version), null, 2));
        } else if (options.format === 'github') {
          for (const line of githubAnnotations(result, failOn)) console.log(line);
          const summaryFile = process.env.GITHUB_STEP_SUMMARY;
          if (summaryFile) writeFileSync(summaryFile, githubSummary(result), { flag: 'a' });
          console.log(renderCheckText(result));
        } else {
          console.log(renderCheckText(result));
        }
        process.exitCode = checkExitCode(result, failOn);
      },
    );

  program
    .command('allow')
    .description(
      'Allow one adopted rule to be broken in one file, with a reason. archprint check accepts it, lists it in the pull request, and archprint generate stops the generated rules flagging it.',
    )
    .argument(
      '<rule>',
      'adopted rule id or ESLint name, e.g. AP-001, console-isolation or archprint/no-lib-to-app',
    )
    .argument('<file>', 'file the rule reports, relative to the current directory')
    .option('--reason <text>', 'why this file is an exception (required)')
    .option('--remove', 'remove the exception instead')
    .option('-o, --out <dir>', 'directory that holds the adopted rules', ARCHPRINT_DIR)
    .action(
      (rule: string, file: string, options: { reason?: string; remove?: boolean; out: string }) => {
        try {
          console.log(runAllow({ cwd: process.cwd(), rule, file, ...options }));
        } catch (error) {
          if (
            !(error instanceof AllowError) &&
            !(error instanceof InvalidAllowError) &&
            !(error instanceof InvalidRulesError)
          )
            throw error;
          console.error(`archprint allow: ${error.message}`);
          process.exitCode = 1;
        }
      },
    );

  program
    .command('migrate')
    .alias('upgrade')
    .description(
      'Migrate an older archprint setup (archprint-rules/) to the current .archprint layout. Run after updating the package.',
    )
    .option('--dry-run', 'show what would change without writing')
    .action((options: { dryRun?: boolean }) => {
      const result = runMigration(process.cwd(), version, { dryRun: options.dryRun });
      if (result.status === 'nothing') {
        console.log('Nothing to migrate: no older archprint layout found here.');
        return;
      }
      if (result.status === 'aborted') {
        console.error(`Migration stopped, nothing changed. ${result.reason}`);
        process.exitCode = 1;
        return;
      }
      console.log(
        options.dryRun
          ? 'Would migrate to the .archprint layout:'
          : 'Migrated to the .archprint layout:',
      );
      for (const file of result.written)
        console.log(`  ${options.dryRun ? 'write' : 'wrote'} ${file}`);
      for (const edit of result.edited)
        console.log(`  ${options.dryRun ? 'rewire' : 'rewired'} ${edit}`);
      for (const target of result.removed)
        console.log(`  ${options.dryRun ? 'remove' : 'removed'} ${target}`);
      if (!options.dryRun) console.log("Run 'archprint eject' to undo.");
    });

  return program;
}
