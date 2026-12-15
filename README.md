# Archprint

[![npm version](https://img.shields.io/npm/v/archprint.svg)](https://www.npmjs.com/package/archprint)
[![CI](https://github.com/Tommkruix/archprint/actions/workflows/ci.yml/badge.svg)](https://github.com/Tommkruix/archprint/actions/workflows/ci.yml)
[![npm downloads](https://img.shields.io/npm/dm/archprint.svg)](https://www.npmjs.com/package/archprint)
[![license](https://img.shields.io/npm/l/archprint.svg)](./LICENSE)
[![docs](https://img.shields.io/badge/docs-live-blue)](https://tommkruix.github.io/archprint/)
[![Glama MCP server score](https://glama.ai/mcp/servers/Tommkruix/archprint/badges/score.svg)](https://glama.ai/mcp/servers/Tommkruix/archprint)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/tommkruix/archprint)

**Mine the architecture rules your repo already enforces, with the evidence attached.**

**[Try it in your browser](https://stackblitz.com/github/Tommkruix/archprint-demo)**, nothing to install ·
[Quick start](#quick-start) · [Use in CI](#use-in-ci) · [Use with AI agents](#use-it-with-ai-coding-agents) · [Docs](https://tommkruix.github.io/archprint/)

## What it does, in plain words

Every codebase has unwritten rules. "Pages never talk to the database directly." "Shared code never reaches back
into the app." Nobody wrote them down, but the code follows them, until one day someone (or an AI assistant)
breaks one without noticing.

Archprint reads a TypeScript project, finds the rules its code already follows, and shows you the proof for each
one: how many files follow it, which files break it, and how sure it is. The rules you trust become automatic
checks in the tools your team already runs, so a break is caught the next time lint runs (in your editor, a
pre-commit hook or CI), not weeks later in review.

Think of it as a building inspector who surveys the house first and writes down how it was actually built,
instead of handing you a rulebook from somewhere else.

- **For developers and tech leads:** inferred, evidence-backed lint rules for ESLint and dependency-cruiser,
  generated with `init`, connected with `wire`, and removed with `eject`.
- **For reviewers:** `archprint check` flags only the rule breaks a pull request introduces, inline on GitHub,
  never the existing backlog.
- **For teams using AI coding agents:** Claude Code, Cursor and other agents can ask Archprint for the project's
  rules, with the evidence, before they write code.
- **For anyone evaluating a codebase:** a quick, honest picture of how a project is actually structured.

Your `CLAUDE.md` is guidance. Your lint rules are enforcement. Archprint closes the gap by generating the
enforcement from patterns your codebase already demonstrates, so you adopt rules you can trust instead of
authoring them by hand.

## See it in action

The recordings below use [archprint-demo](https://github.com/Tommkruix/archprint-demo), a small Next.js API whose
routes reach the database only through a service layer.

**1. Find the rules your code already follows.** Each rule comes with its evidence.

![archprint scan listing the rules a Next.js API already follows, with the evidence for each](docs/public/demo/scan.gif)

**2. See why one rule is trusted.** The confidence check, step by step.

![archprint explain showing the confidence gate behind AP-001](docs/public/demo/explain.gif)

**3. Turn the rules on, watch a break get caught, and remove it all again.** Archprint writes its files, adds one
line to your ESLint config, lint flags a route that imports the database directly, and `eject` restores your
project exactly.

![archprint init and wire adding the rules to ESLint, lint catching a route that imports the database, and eject restoring the config exactly](docs/public/demo/enforce.gif)

**Try it yourself, nothing to install:** [open the demo in StackBlitz](https://stackblitz.com/github/Tommkruix/archprint-demo).
The scan runs as soon as it opens, and the [demo's README](https://github.com/Tommkruix/archprint-demo#try-it)
walks through enforcing a rule in ESLint, breaking it, and asking for the rules over MCP.

## Use it with AI coding agents

AI coding agents can ask Archprint for a project's rules through
[MCP](https://modelcontextprotocol.io), an open standard that lets agents use outside tools. You ask in plain
words; the agent calls Archprint on its own and answers with the evidence. Archprint only reports. Enforcement
still runs in your linter.

**Claude Code** lists the rules with what is enforced and what is held for review, then adds a route and checks
its own change with archprint before it reports back:

![Claude Code calling archprint to list the enforced and held-for-review rules, then adding a route and checking the change with archprint](docs/public/demo/claude-code.gif)

**Cursor works the same way.** In these recordings Cursor was set to Grok 4.7, not Claude. In the desktop app's
chat, its agent called Archprint's scan tool on its own; this screenshot shows the tool result and the answer:

![Cursor's desktop chat, running Grok 4.7, answering from archprint's scan result: the rules and lib/db.ts as the one exception](docs/public/demo/cursor-app.png)

In the terminal (`cursor-agent`), it does the same: lists the rules, then adds the route and checks it with
`archprint_check`:

![Cursor's terminal agent, running Grok 4.7, listing the enforced, held-for-review and report-only rules, then adding a route and checking it with archprint_check](docs/public/demo/cursor.gif)

### Measured: the same question with and without Archprint

We asked Claude Code (Opus 5.5) "What architecture rules does this repo already follow?" on the demo app (70
files), five runs each way. Median [range]:

|                   | Without Archprint         | With Archprint            |
| ----------------- | ------------------------- | ------------------------- |
| Tokens read       | 81k [58k to 96k]          | 52k [52k to 52k]          |
| Tokens written    | 1.1k [1.1k to 1.4k]       | 0.6k [0.6k to 0.6k]       |
| Cost per question | $0.083 [$0.078 to $0.153] | $0.037 [$0.032 to $0.076] |
| Time              | 17 s [15 to 19]           | 10 s [9 to 31]            |
| Tool calls        | 5 [4 to 10]               | 2 [2 to 2]                |

What the answers showed:

- Both found the main rule: routes reach the database only through `lib/services/`.
- With Archprint, every run gave the evidence for each rule and named the one file that breaks one (`lib/db.ts`
  reads `process.env` outside the config layer). No run without it noticed that.
- Without Archprint, Claude also described naming conventions Archprint does not check.

Read these numbers with care: about 50k of the tokens read in both columns are Claude Code's own system prompt,
and this is one small repo; larger ones are not measured yet.
[Method, harness and every answer](https://github.com/Tommkruix/archprint-demo/tree/main/bench).

Setup for Claude Desktop, Claude Code, Cursor and other clients is in [MCP setup](#mcp-setup).

## Quick start

Requires Node 20 or newer. Run these in a folder with a `tsconfig.json`, or with only named variants such as
`tsconfig.web.json`. In a monorepo, `scan` and `recommend`
also accept the root and cover every app, while `init` and `generate` work on one app at a time (for example
`apps/web`); at a root with several apps they stop, list the apps, and ask you to rerun with one.

```bash
# 1. See the rules your code already follows and which of them it can enforce now. Changes nothing.
npx archprint scan .

# 2. Ask why one rule is trusted (use a rule id from the scan)
npx archprint explain AP-001 .

# 3. Set up enforcement for the rules your code already follows cleanly,
#    and record what to review or adopt next in .archprint/config.json
npx archprint init .

# 4. Connect the generated rules to your ESLint / dependency-cruiser config (one managed line)
npx archprint wire

# 5. Run your linter as usual. Your code passes today; a new import that breaks a rule fails.
npx eslint .

# To undo everything, exactly:
npx archprint eject
```

### The rules you already wrote down

Your CLAUDE.md or AGENTS.md probably states rules already ("never call `fetch` in a component", "`packages/ui`
must not import the app"). Agents read them as guidance. `archprint gap-report` checks them against the code: your
agent maps each rule-like sentence to one of a few fixed templates, quoting it, and Archprint verifies the mapping
and measures it. Ask your agent "Which of the rules in our CLAUDE.md does the code actually follow?", or give
the CLI the mapping file your agent wrote:

```json
{
  "rules": [
    {
      "source": { "file": "CLAUDE.md", "quote": "Never call fetch directly in a component" },
      "name": "no-fetch-in-components",
      "template": "forbid-usage",
      "files": ["src/components/**"],
      "usage": ["fetch"]
    }
  ]
}
```

Each sentence comes back as enforce now (nothing breaks it today), enforce with a baseline (broken today, with the
files and lines), already an archprint rule, check the mapping (the quote is not in the file, the mapping
matches no code, or it names something the code never uses as a global), or guidance only. Archprint never calls a model: the agent only maps prose to a template, and
every number in the report is computed from your code. Adopt the ones you approve with
`archprint generate <app> --declare mapping.json` (add `--baseline` for those the code breaks today): each becomes
an ESLint rule whose error is your team's sentence, with its line in CLAUDE.md, and `archprint check` enforces it in
pull requests. As the files change, `archprint check` marks each new sentence that reads like a rule and that no
adopted rule enforces yet, on its line in the pull request, so a rule written down later does not stay guidance
unnoticed. See [the gap report](https://tommkruix.github.io/archprint/concepts#written-rules-the-gap-report) for
the templates.

**See it catch something.** After step 4, break a rule on purpose: for example, make a route file import your
database client directly, then run your linter. That is the whole loop the
[demo](https://stackblitz.com/github/Tommkruix/archprint-demo) walks through in the browser.

To keep it in the project instead of using `npx`: `npm install --save-dev archprint`.

More commands for a deliberate, step-by-step setup:

```bash
# Inspect the evidence behind one rule
archprint explain AP-002 apps/web

# Write the auto-trusted (mechanical) rules to .archprint/, only for the linters your repo uses.
# Structural-inference rules are held for review; add --include-structural to emit them too.
archprint generate apps/web

# Confirm the generated rules pass on your repo before wiring (on its own, --check writes nothing)
archprint generate apps/web --check

# Generate a single rule by id after reviewing it (including a SUGGEST rule)
archprint generate apps/web --rule AP-001

# Adopt only the rules you choose, including reviewed layer boundaries
archprint generate apps/web --include-structural --rules AP-002,no-utils-to-app

# Recommend a rule set from the evidence and the detected stack (fresh repos too)
archprint recommend apps/web

# Check the rules your CLAUDE.md or AGENTS.md states against the code, from a mapping your agent wrote
archprint gap-report mapping.json .

# Enforce the ones you approve (with --baseline, also those the code breaks today)
archprint generate apps/web --declare mapping.json

# Upgrading from 0.5.x? Move an older archprint-rules/ setup to the .archprint layout
archprint migrate
```

Or build from source:

```bash
git clone https://github.com/Tommkruix/archprint
cd archprint
npm ci
npm run build
node dist/cli.js scan <path-to-your-app>
```

## How it decides what to trust

Archprint is deliberately cautious: one wrong rule hurts more than no rule. Every candidate rule passes two checks
before it is turned on for you.

**1. Is there enough evidence?** Seeing 5 of 5 files follow a pattern is not proof; 40 of 40 is. Archprint scores
each rule with a **Wilson score lower bound**, a standard statistical measure that combines how often the rule
holds with how many files it was checked on. Each rule lands in one of three groups:

- **AUTO** (enforceable): the 95% lower bound on conformance is at least 90%, with at most 3 exceptions and a
  confidently classified role.
- **SUGGEST** (provisional): the pattern holds in at least 80% of files and the role is at least 50% certain,
  but one AUTO condition fails: the confidence floor is under 90% (too few files, or too many that break it),
  more than 3 files break it, or the role is under 80% certain. Surfaced for review, not auto-generated.
- **REJECT**: not enough signal.

**2. Could the rule itself be wrong?** A rule can pass the numbers and still be wrong if Archprint guessed a
folder's purpose incorrectly. So only the **mechanical** families, which rest on unambiguous signals, are trusted
without review: forbidden imports (AP-001, AP-002), circular dependencies, test isolation, import style, console
isolation, and public-API barrels. An adversarial correctness audit (three rounds over four real repositories)
found zero false positives in these every round. All of them except circular dependencies are written as lint
rules; a cycle-free codebase with enough files for the gate adopts "no circular dependencies", which
`archprint check` enforces on each pull request (cycles need the whole import graph, so there is no lint rule for
them).

The **structural** families infer a "layer" or "role" from paths, which can be wrong (layer and role boundaries,
UI/data separation, entry purity, server/client, feature-slice and app isolation, env access, workspace package
API, stories isolation). Dependency hygiene, whose enforcement can over-flag, and dependency declaration are held
back too. All of these are held for your review by default and written as enforcement only with
`--include-structural`, regardless of their statistical score, until they earn the same clean record. Nothing
that could be wrong is enforced without you opting in.

Generated rules are green by construction: each one lets through the few known exception files it was inferred
from, so adopting it keeps your lint green while new violations are still caught, and a self-consistency check
refuses to write a rule whose evidence does not hold together. The exceptions are recorded with the rule in
`.archprint/config.json` and only shrink: when you fix one, the next `generate` enforces the rule there too and
says so, and a file that breaks an adopted rule later is never added to its exceptions. `generate` stops instead,
names the file, and writes nothing until you fix it or accept it with `archprint allow` and a reason. To run the generated rules against your code before
connecting them, use `archprint generate --check`.

## What it can detect

**Ships as:** **Auto** = turned on as enforcement (mechanical families). **Review** = held for your review by
default; emit with `--include-structural`. **Check** = enforced by `archprint check` on each pull request. **Report** =
shown only, never enforced.

Archprint recognizes the stack (Next.js, Nest, SvelteKit, Nuxt, Remix) and classifies UI components across React
(`.tsx`), Angular (`.component.ts`, `.directive.ts`), and Vue and Svelte single-file components (it reads the
`<script>` block of `.vue`/`.svelte` files), so the component-aware rules apply regardless of framework.

| Detector                           | Rule it can infer                                                                                                          | Ships as |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| Forbidden imports (AP-001, AP-002) | AP-001: a request entry (route handler) must not import the DB client. AP-002: a server entry must not import the UI layer | Auto     |
| Circular dependencies              | The module graph should stay acyclic; adopted when there are no cycles, and `archprint check` reports a new one            | Check    |
| Test isolation                     | Production (non-test) code must not import test or spec files                                                              | Auto     |
| Dependency hygiene                 | Import third-party packages by their public entry, not a dependency's `src`/`internal` internals                           | Review   |
| Dependency declaration             | Every imported third-party package must be declared in `package.json` (no phantom/transitive deps)                         | Review   |
| Import style                       | Prefer workspace aliases over deep relative imports (`../../../`)                                                          | Auto     |
| Console isolation                  | Library (non-CLI) code must not call `console.*`                                                                           | Auto     |
| Public API (barrel) boundaries     | Files outside a feature or package must import it through its `index` barrel, not deep import its internals                | Auto     |
| Layer boundaries                   | Files in one layer must not import another, inferred from the dominant dependency direction                                | Review   |
| Role layering                      | Semantic tiers keep their direction (a REPOSITORY must not import a SERVICE, a SERVICE must not import a CONTROLLER)       | Review   |
| Entry purity                       | Framework entries (pages, routes, layouts) must not be imported by other first-party code                                  | Review   |
| UI / data separation               | Reusable UI components must not import the DB/data layer directly                                                          | Review   |
| Server / client boundary           | A Next.js `"use client"` module must not import a `server-only` module                                                     | Review   |
| Feature-slice isolation            | Sibling slices under a `features`/`modules`/`slices`/`domains` container must not import each other                        | Review   |
| App isolation                      | Sibling apps under an `apps`/`services` container must not import each other directly                                      | Review   |
| Env access                         | Read `process.env` only in the config/env layer                                                                            | Review   |
| Workspace package API              | Import a monorepo workspace package by its name or a subpath it exports, not a deep path into its source                   | Review   |
| Stories isolation                  | Storybook `.stories` files must not be imported by other code                                                              | Review   |
| Orphan modules                     | Files nothing imports and that are not framework entries (candidates to check, about a third are used)                     | Report   |
| Transitive reachability            | A layer boundary that a plain import rule passes but that leaks through an intermediary layer                              | Report   |

`recommend` (and `init`) sort every rule family into tiers: rules your code already follows (enforce now), rules
your code follows that Archprint reports but does not write, rules with thin
evidence (review and adopt), and rules that comparable repos commonly follow but yours does not yet (adopt from day
one). Each recommendation carries the share of comparable repos (your detected stack, else
overall) that already enforce that rule, mined from a census of tens of thousands of public TypeScript
repositories. So even a fresh repo, with little code to learn from, gets a stack-aware baseline backed by what the
ecosystem actually does rather than hand-picked defaults.

## What it writes to your project

`archprint generate` (and `init`) writes `.archprint/config.json` plus one file for each linter your repo already
runs that has rules to enforce. A typical ESLint project gets two files, `config.json` and `eslint.mjs`; a repo
whose dependency-cruiser rules are adopted too gets a third. archprint detects ESLint and dependency-cruiser, so
you are never left with config for a tool you do not have. `--emit <eslint|dependency-cruiser|all>` forces the
format.

- **`.archprint/config.json`** (always): the exact definition of each rule you adopted, with the
  evidence recorded at adoption and the resolution mode it was generated in (`archprint check` reads it, so a check
  never re-infers a rule), the rules you removed with `generate --remove`, the context-file sentences an adopted rule
  states, the exceptions you allowed with a reason, what is enforced, followed but only reported, held for review,
  and worth adopting, and the list of managed outputs `eject` removes.
- **`.archprint/eslint.mjs`** (when ESLint is present): one self-contained ESLint flat-config file that inlines
  every inferred ESLint rule (marker-based forbidden imports, import style, test isolation, console isolation,
  and, when you include structural rules and do not use dependency-cruiser, env access, workspace package APIs,
  layer boundaries, undeclared (phantom) dependencies, the server/client boundary, package internals and entry
  purity)
  and needs no extra plugins: it adds rules to your existing ESLint setup, which already parses your TypeScript.
  So you can commit it, publish it, or hand it to another repo and adopt it in one line
  (`import archprint from './.archprint/eslint.mjs'`). Layer boundaries are the exception: they find your app
  relative to the file, so they only apply where it was generated. It self-ignores `**/.archprint/**`. The
  rules ship as a generated local eslint plugin inside it, so wiring the eslint config enforces them too, no extra
  install. Each rule has its own name, `archprint/<rule id>` (for example `archprint/test-isolation` or
  `archprint/no-lib-to-app`), so your own settings for core rules such as `no-console` or `no-restricted-imports`
  never replace archprint's, and archprint's never replace yours.
- **`.archprint/dependency-cruiser.json`** (when dependency-cruiser is present): one `forbidden` ruleset with the
  mechanical boundaries (public-API deep-import, test-isolation); the review-held ones (layer, role-layering,
  feature-slice, app-isolation, entry-purity, dependency-internals, phantom deps, server/client) are added only with
  `--include-structural`, after you review them.
- **A managed `.prettierignore` entry** so the generated files stay out of your formatter, and, only when you pass
  `--readme` to `init` or `generate`, a managed section in your `README.md` listing each adopted rule with this
  repo's evidence (for example "45 of 45 files it applies to follow it"), what your code follows but no rule
  enforces, and what is held for review.

`--expand` additionally writes the granular artifacts inside `.archprint/`: the per-family ESLint and
dependency-cruiser JSON, per-rule cards (`.md`) with passing and failing fixtures, the eslint-plugin-boundaries
element-types config, ts-arch tests, and the Mermaid and Graphviz DOT layer graph.

**Staying in sync, and leaving cleanly.** Re-running `generate` refreshes `.archprint/`: it keeps every rule you
adopted, names any the evidence no longer supports and drops it, so the output never drifts from the code.
`generate --remove <ids>` removes the adopted rules it names, and later runs leave them out until `--rules` (or
`--declare`) adopts them again. `generate --reset` (and `init --force`) start again from the default rule set and list
the adopted rules they remove. `wire` inserts a single managed
reference into each enforcement tool your repo uses (a flat eslint config, a `.dependency-cruiser.json`), one that
survives those regenerations; for a config it cannot safely edit (a JS dependency-cruiser config, say), it prints
the exact snippet to paste. `eject` removes Archprint's files and every wired reference, restoring each config
exactly. `generate --check` runs the generated ESLint rules against your repo with your own ESLint (version 9 or
later, installed in the repo) and reports whether they pass; on its own it checks the rules already generated and
writes nothing. Once they are wired, it lints through your ESLint config, the one your editor and CI run, and names
any generated rule that config turns off or overrides for some of the files it applies to. Before wiring, it checks the rules on their
own. Upgrading from 0.5.x? `archprint migrate` moves an older `archprint-rules/` setup to
this layout and rewires your configs in place.

## Use in CI

`archprint check` reports only the violations a change **introduces**, compared with a base branch, for the rules
your team adopted with `init` or `generate`. The existing backlog never shows up, and every finding carries its
evidence. It counts like ESLint's bulk suppressions, with the base as the baseline: a file that already broke a rule
and now breaks it more often is reported, a recorded exception included. A new import is listed on its own; when
the file has more of the same break (another `console` call), the ones on lines the change added are listed, or every
one of them when the change also edited an old one or moved code, so the diff cannot tell them apart. It works in any CI, and on GitHub it shows each finding inline on the pull request
([see it on a demo pull request](https://github.com/Tommkruix/archprint-demo/pull/1)).

When a change edits a context file that applies to the app (CLAUDE.md, AGENTS.md, GEMINI.md, `.cursor/rules`,
`.github/copilot-instructions.md`, in the app, below it or in a folder above it), `check` also lists the sentences
it adds that no adopted rule enforces, and marks the ones that read like rules on their line. It warns when a change
removes the sentence behind a rule adopted from such a file. These notes never fail the check: a new rule sentence
stays guidance until your team maps it with the gap report and adopts it.

On GitHub, use the [archprint check Action](https://github.com/Tommkruix/archprint-action) (on the
[GitHub Marketplace](https://github.com/marketplace/actions/archprint-check)):

```yaml
# .github/workflows/archprint.yml
name: archprint
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: Tommkruix/archprint-action@v1
```

It checks out the pull request itself, so it needs no checkout step. The same check in plain steps, without the
Action:

```yaml
# .github/workflows/archprint.yml
name: archprint
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: npm ci
      - run: npx archprint check --base ${{ github.event.pull_request.base.sha }} --format github
```

- **Warning by default.** Add `--fail-on new` (or the Action's `fail-on: new`) to fail the job on a new
  violation, then mark the job a required status check in your branch protection so a pull request that adds one
  can't merge.
- **Only adopted rules.** `check` reads the adopted rules in `.archprint/config.json`, written by `init` and
  `generate`, and checks only the rules recorded there: the mechanical rules, plus layer boundaries once you adopt
  them with `--include-structural`. Rules adopted in the same
  pull request are listed but never counted against it.
- **Imports that resolve to nothing are TypeScript's job.** Run `tsc --noEmit` in CI, or rely on the type check
  `next build` runs by default: it reports a missing module (TS2307) with your project's own module resolution.
  Archprint does not generate this rule, and on a TypeScript app `import/no-unresolved` or dependency-cruiser's
  `not-to-unresolvable` tend to report false errors on `paths` aliases, package `exports` and bundler suffixes such
  as `?raw`.
- **A justified exception needs a reason.** When a file has a real reason to break a rule, record it:
  `npx archprint allow AP-001 app/api/health/route.ts --reason "Health check queries the database directly"`.
  It goes in the `allowed` list of `.archprint/config.json`, `check` stops counting it and lists it with its reason
  in the pull request, and the next `archprint generate` stops the generated rules flagging it. An entry without a reason is
  rejected, and an entry the code no longer needs is pointed out.
- **Existing breaks burn down in the open.** Each adopted rule records the files that already broke it, and `check`
  says how many are left and which the pull request fixed, for example `Exceptions: 3 left, 1 fixed in this
change.` The files a freeze rule (`forbid-file`) keeps as they are are not debt, so they are counted apart. When a
  fixed exception is still recorded, it says to run `archprint generate` so the rule applies there too.
- **Removing rules is never silent.** If a pull request deletes `.archprint/config.json`, or the rules in it,
  that the base branch has, `check` warns and lists every rule that stops being checked. It does not
  fail the job, because dropping a rule can be a deliberate team decision. To make that decision need a reviewer,
  add a [CODEOWNERS](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
  entry and turn on "Require review from Code Owners" in branch protection:

  ```text
  /.archprint/ @your-team
  /.github/workflows/ @your-team
  ```

- **Upgrading:** from 0.8.x or earlier, run `archprint generate` once to record the adopted rules. Until you do,
  `check` posts a notice that it did not run and exits 0. Setups from 0.9.0 to 0.11.x keep working as they are:
  `check` still reads their `rules.json` and `allow.json`, and the next `generate` moves both into `config.json`.
- **Other CI systems:** `--format json` gives version-keyed output, and the exit code is the contract: `0` ok, `1`
  new violations with `--fail-on new`, `2` the CI setup is wrong (for example a shallow clone without the base
  commit). Check out the full history (`fetch-depth: 0` or your CI's equivalent).
- **Safe on pull requests from forks.** It needs only read access, uses no secrets, and never runs your code.

## MCP setup

`archprint mcp` runs Archprint as an [MCP](https://modelcontextprotocol.io) server over stdio, so an agent can ask
what architecture rules your repo already follows, with the evidence, before it writes code. It exposes five
read-only tools: `archprint_scan`, `archprint_recommend`, `archprint_explain`, `archprint_check`, and
`archprint_gap_report`. Each rule
comes back stated in plain words, with its evidence, the files that break it, and whether archprint enforces it,
holds it for review, or only reports it. `archprint_explain` takes any rule from the scan by its id, label or
ESLint name (for example `AP-002`, `env-access`, `no-lib-to-app`, `lib !-> app` or `archprint/no-lib-to-app`). `archprint_check` reports the adopted rules the agent's current change breaks,
uncommitted edits included, so it can fix them before it finishes. `archprint_gap_report` takes the agent's
mapping of your CLAUDE.md or AGENTS.md sentences and returns which ones the code follows, breaks, or that match
nothing. Point Claude Desktop, Claude Code, Cursor, or
any MCP client at it:

```json
{
  "mcpServers": {
    "archprint": { "command": "npx", "args": ["-y", "archprint", "mcp"] }
  }
}
```

**Things to ask your agent.** You do not name the tools; the agent picks them:

- "What architecture rules does this repo already follow?"
- "Which file breaks the env-access rule, and how should I fix it?"
- "I am adding a new API route. What rules should it follow in this codebase?"
- "Which rules should we enforce now, and which are worth adopting?"
- "Which of the rules in our CLAUDE.md does the code actually follow?"

**Your code stays on your machine.** This default is a local server: it reads your local checkout, so it is the
one to use for private code, and your source never leaves your machine, whichever git host you use.

**If the server will not start.** If the client says the server failed to start or `npx` was not found, it cannot
see your shell's `PATH`. Desktop apps opened from the Dock or Start menu do not load it, which is common when Node
comes from nvm or Homebrew. A full path to `npx` alone is not enough, because `npx` itself needs `node` on the
`PATH`. Point both at the folder that `dirname "$(which node)"` prints, for example `/opt/homebrew/bin`:

```json
{
  "mcpServers": {
    "archprint": {
      "command": "/opt/homebrew/bin/npx",
      "args": ["-y", "archprint", "mcp"],
      "env": { "PATH": "/opt/homebrew/bin:/usr/bin:/bin" }
    }
  }
}
```

Starting the editor from a terminal also works, because it then inherits your shell's `PATH`.

**One-line installs.** In Claude Code:

```bash
claude mcp add archprint -- npx -y archprint mcp
```

In Cursor, put the JSON above in `.cursor/mcp.json` in your project (or `~/.cursor/mcp.json` for every project),
then enable **archprint** under **Settings > MCP**.

**Scanning a public repo by URL.** `archprint mcp --http` runs a remote server instead. It clones the repo shallow
to a temp dir, runs the same read-only analysis, returns the result, and deletes the clone (only public
`github.com`, `gitlab.com`, and `bitbucket.org` URLs; nothing is written or kept). The tools then take a `repo` URL
(and an optional `ref`); the gap report and check stay local, since they read your files and your change. It listens on `0.0.0.0:8848/mcp` by default (set `--host 127.0.0.1` to keep it to your
own machine, or `--port`/`$PORT` to change the port) and answers health checks at `/health` (use this one on Cloud
Run, which reserves `/healthz`) and `/healthz`. Every request clones and scans, so a server anyone can reach spends
compute on anyone's behalf: keep it behind authentication, such as Cloud Run's IAM, unless you accept that cost.

The tools are read-only (they never write to the repo); use the CLI's `generate`/`wire` to actually emit and
enforce rules.

## How it compares

Established TypeScript tools (dependency-cruiser, eslint-plugin-boundaries, Nx, Sheriff, ts-arch) all **enforce**
architecture rules you write by hand. Archprint **infers** them from the actual import graph and **gates each one
on statistical evidence** before proposing it. It then emits into those tools' formats, so it complements your
stack rather than replacing it.

Verified against each tool's documentation (TypeScript ecosystem). The two columns that matter are the ones no
other TypeScript tool fills:

| Tool                          | Enforces arch rules | Auto-infers from the import graph | Attaches statistical evidence |
| ----------------------------- | :-----------------: | :-------------------------------: | :---------------------------: |
| **Archprint**                 |         yes         |              **yes**              |            **yes**            |
| dependency-cruiser            |         yes         |                no                 |              no               |
| eslint-plugin-boundaries      |         yes         |                no                 |              no               |
| @nx/enforce-module-boundaries |         yes         |                no                 |              no               |
| Sheriff                       |         yes         |                no                 |              no               |
| ts-arch                       |         yes         |                no                 |              no               |
| madge / knip                  |    analysis only    |                no                 |              no               |

Honest caveat: in other ecosystems, [Tach](https://github.com/gauge-sh/tach) (Python) and ArchLint (Java) do
auto-infer module boundaries, so Archprint's specific niche is auto-inference **plus statistical evidence gating
in the TypeScript ecosystem**. Archprint also overlaps in detection with dependency-cruiser (cycles, orphans,
reachability) and knip (dead code); rather than compete, it writes the rules it generates in those tools' formats.

## Commands

- **`archprint init [path]`**: zero-config setup. Detects the stack, enforces the rules the code already follows,
  writes `.archprint/`, and lists every file it wrote or changed. Options: `--readme` (also add a managed section
  to `README.md`), `--expand`, `--include-structural`, `--out <dir>`, `--fast`, `--force`.
- **`archprint scan [path]`**: reports the rules the repo already follows. Changes nothing. By default it prints a
  short summary: the rules it can enforce now, with their evidence, and a count of the rest; at a monorepo root, one
  row per app. `--full` prints every rule with its evidence, `--json` the same as JSON, and `--deep` resolves
  through barrels and aliases.
- **`archprint explain <rule> [path]`**: shows the evidence behind one rule, named by its id, label or ESLint name
  (`AP-002`, `no-lib-to-app`, `"lib !-> app"`, `archprint/no-lib-to-app`): its gate, the files that break it, and how
  to adopt it. For the forbidden-import (AP-) rules it adds a codeframe per exception, how to fix, and when not to
  use it.
- **`archprint recommend [path]`**: recommends a rule set from the repo's evidence and detected stack (works on a
  fresh repo too), and names the installed tool that will enforce each rule it can write.
- **`archprint generate [path]`**: writes the auto-trusted mechanical rules to `.archprint/` for the linters your
  repo uses; structural rules are held for review. `--emit <eslint|dependency-cruiser|all>` forces the format,
  `--only <family>` and `--rules <ids>` adopt one family or the rules they name (such as `AP-002`, `import-style`
  or the layer rule `no-lib-to-app`), `--rules <ids> --baseline` adopts the named rules even below the confidence
  gate, with what breaks them today recorded as exceptions that only shrink, every run keeps the rules you adopted
  before, `--remove <ids>` removes the adopted rules it names (later runs leave them out until you adopt them
  again) and `--reset` returns to the default set, `--check` runs the generated rules against your repo (writing nothing when passed on its own),
  `--readme` adds the README section, `--expand` also writes the per-family files, cards, fixtures and graph, and
  `--rule <id>` emits one reviewed rule. Also `--include-structural`, `--no-graph`, `--out <dir>`, `--fast`.
- **`archprint check [path]`**: reports the violations of your adopted rules that a change introduces, compared
  with `--base <branch or commit>`, and how many recorded exceptions are left and which the change fixed; also the
  sentences the change adds to your context files that no adopted rule enforces yet. Warning only unless
  `--fail-on new`. `--format text|json|github`,
  `--out <dir>`. See [Use in CI](#use-in-ci).
- **`archprint allow <rule> <file> --reason "..."`**: accepts one adopted rule (by id or ESLint name) being broken
  in one file, with a reason, recorded in `.archprint/config.json`. `check` stops counting it and lists it in the pull request;
  `generate` stops the generated rules flagging it. `--remove` takes it back out.
- **`archprint wire`**: references the generated rules from the enforcement tools your repo uses (flat eslint
  config, `.dependency-cruiser.json`) through a managed, reversible reference. `--out <dir>`, `--dry-run`.
- **`archprint eject`**: removes Archprint's generated files, its config, the managed README section, and any
  wired references, restoring each config exactly. `--out <dir>`, `--dry-run`.
- **`archprint migrate`** (alias `upgrade`): moves an older `archprint-rules/` setup to the `.archprint/` layout
  and rewires your configs in place. `--dry-run`.
- **`archprint mcp`**: runs Archprint as an MCP server so Claude, Cursor, and other agents can call the read-only
  `scan`, `recommend`, `explain`, and `check` tools. Serves over stdio by default; `--http` runs a remote server
  that scans a public repo by URL (`scan`, `recommend`, and `explain`).

`scan --json`, `recommend --json` and `check --format json` emit stable, version-keyed JSON for scripting; `scan
--json` lists every dead-code file in each app's `deadCode` (`orphans`, `importedOnlyByTests` and `shipped`), where `scan
--full` shows the first 8. Exit
codes are the contract: `0` on success, `1` on error (for `check`: new violations with `--fail-on new`), `2` for a
`check` that could not run because of the CI setup.

## Example on a real repo

A real scan of [inbox-zero](https://github.com/elie222/inbox-zero) (`apps/web` at commit `11281be`, 2,232 TypeScript
files), without the first line, which names the version, and the last, which notes the fast scan:

```
Enforceable now (3)
  AP-002          A request handler must not import UI components  (216/217 files, 1 existing exception)
  test-isolation  Test isolation  (1,651/1,651 files)
  import-style    Import style (aliases over deep relatives)  (154/156 files, 2 existing exceptions)
Followed, no rule written yet (1): Circular dependencies
Held for review (7): Layer boundaries 3, Dependency hygiene (no build/impl internals), Dependency declaration (no phantom deps), Entry purity, Server / client boundary
Short of the confidence gate: 12 rules
Next: archprint init apps/web enforces these; archprint explain <id> apps/web shows one rule; archprint scan apps/web --full shows all the evidence.
```

The three enforceable rules are the ones `init` writes. Only 3 of 1,651 files are in an import cycle, so the code
follows the cycle rule, but `init` writes no rule for it until those cycles are fixed. The rules held for review are inferred from folder
structure and need a human decision, and the rules short of the confidence gate do not have enough evidence yet.
Every number is measured from the import graph, not estimated. `scan apps/web --full` prints each rule's evidence,
for example the first two layer boundaries:

```
LAYER BOUNDARIES (review before enforcing)
  utils !-> app  layer boundary   confidence 99%
          Evidence: 650/653 utils files conform (99.5%); 451 app file(s) depend on utils
          Exceptions: 3
          Transitive leak: utils reaches app through another layer (needs a reachability rule).
  utils !-> components  layer boundary   confidence 99%
          Evidence: 650/653 utils files conform (99.5%); 160 components file(s) depend on utils
          Exceptions: 3
          Transitive leak: utils reaches components through another layer (needs a reachability rule).
```

### Adopt the layer boundaries you agree with

A layer boundary is held for review because a folder name can be misread as a layer. Once you have read the
evidence, adopt the boundaries you agree with by id: `utils !-> app` becomes the rule `no-utils-to-app`.

```bash
# 1. Read the boundaries and their evidence
archprint scan apps/web --full

# 2. Write the rules you chose: AP-002 plus two of the boundaries above
archprint generate apps/web --include-structural --rules AP-002,no-utils-to-app,no-utils-to-components

# 3. Reference the generated rules from your ESLint config (once)
archprint wire
```

Without dependency-cruiser, each boundary becomes an ESLint rule in `.archprint/eslint.mjs`, such as
`archprint/no-utils-to-app`, with no extra plugin; with dependency-cruiser, it goes there instead. The rule
exempts the files that already break the boundary, so your lint stays green, and it catches a new import across
the boundary, by relative path or alias. `archprint check` reports a new break in a pull request, and
`archprint allow` records a justified exception. `--rules` adds the rules it names to the ones you adopted before,
so you can adopt boundaries one run at a time, and a plain `archprint generate` keeps them too (`--remove <id>` removes one, `--reset` returns to
the default rule set). If your CI pins archprint (for example the GitHub Action's `archprint-version`), use 0.13.0
or later there first. The [rules reference](https://tommkruix.github.io/archprint/rules#layer-boundaries-review)
says exactly which imports and files the rule reads.

## Technical notes

**Fast and deep modes.** `scan` defaults to a **fast** specifier-level pass (no type checker). `generate` defaults
to a **deep** pass that resolves through barrels and workspace aliases, since generation is the commitment point.
Structural analysis (cycles, orphans, reachability, public-API) always uses the fast graph: it is faithful to deep
resolution for those, and public-API detection in fact requires it (deep resolution would resolve through a barrel
and erase the barrel-versus-deep signal).

**Path aliases.** archprint reads `paths` and `baseUrl` from the app's `tsconfig.json` and its `extends` chain.
When that file only lists other projects under `references` (the solution-style layout create-vite, Angular and Nx
generate), archprint also reads the referenced project that compiles the app's files, such as `tsconfig.app.json`,
as TypeScript does. A folder with no `tsconfig.json` or `tsconfig.base.json` whose configs are named variants, such
as `tsconfig.web.json` and `tsconfig.native.json`, is read the same way, keeping the aliases the variants agree on.
Deep mode resolves each file with the compiler options of the project that includes it. A key
whose `*` follows its prefix directly, such as `"@*": ["./src/*"]`, maps each folder and source file of the target
(`@components/button` is `src/components/button`), the way `baseUrl` folders do. As in TypeScript, an import takes the key with the longest matching prefix, the text the `*` matched replaces the
`*` wherever it sits in a target (`"@vue/*": ["./packages/*/src"]` makes `@vue/shared` `packages/shared/src`), and
the key's targets are tried in order, the first that names a source file winning; when none does, the import
resolves as a workspace package of that name would. A key with text after its `*`, such as `"x/*.vue"`, is not read
yet, and a key without a `*` also matches paths below it. Layer boundaries, which read imports as written without
looking for files, use a key's first target. In a SvelteKit project (one that
declares `@sveltejs/kit`), archprint also reads `$lib` (`kit.files.lib`, `src/lib` by default) and `kit.alias` from
`svelte.config` without running it, because SvelteKit writes them into a generated `.svelte-kit/tsconfig.json` a
fresh checkout does not have; an alias the tsconfig maps itself wins. A SvelteKit project without a `svelte.config`, such as
every SvelteKit 3 project, is found by its Vite config importing `@sveltejs/kit/vite` and gets `$lib` as `src/lib`;
the `alias` option it passes to the plugin is not read yet.

**Workspace packages.** archprint reads a monorepo's packages from `pnpm-workspace.yaml` in a pnpm repository (one
with a `pnpm-lock.yaml` or `packageManager: pnpm@...`), as pnpm does, and from `package.json` `workspaces` otherwise,
each falling back to the other when it lists no packages.
For your written rules (`gap-report`, and the `doc-` rules `check` and ESLint enforce), a package subpath import such
as `@acme/ui/button` follows the package's `exports` as Node.js matches it, and the JavaScript workspaces nested below
the folder you pass count too. For those rules and for orphans, a `#` import such as `#hooks/useBudget` follows the
`imports` field of the nearest package.json; a tsconfig alias of the same name wins, as in TypeScript.

**Determinism.** The same repo at the same version produces the same output. Analysis is pure and sorted; there is
no randomness, and the analysis engine is pinned to an exact version.

## Status

Published on npm and safe to run on your real repo. Every rule is review-gated by default, reversible in one
command (`archprint eject`), and deterministic, and generated rules are green by construction on the code they
were inferred from.

- **Validated at scale:** the latest census (archprint 0.12.2, October 2026) ran `scan` over 92,861 public
  TypeScript repositories with no crashes; 494 (0.5%) could not be fetched or timed out, most of them deleted or very
  large repositories. The full workflow (`init`, `check`, `allow`, `generate`, `check`, `wire`, `eject`) ran on a
  2,019-repo stratified sample: it found one bug, exceptions in route folders like Next.js `[id]`, fixed in 0.12.3, and
  all 2,012 repositories it ran on came back exactly as they were after `eject`.
- **Production-ready today:** `scan` and `recommend`, `check` for pull requests, and auto-enforcement of the
  mechanical families, with a self-consistency check at generate time, an `init` scaffolder for fresh repos, and
  framework coverage across React, Angular, Vue, and Svelte. The engine (twenty detectors, the confidence gate, and
  emitters for a self-contained ESLint file, dependency-cruiser, ts-arch, and the layer graph) is in place and
  tested.
- **Still ahead:** hardening the structural families toward auto-enforcement (a real per-file role-confidence
  measure, layer cohesion, role-classifier ordering).
- **Versioning is still 0.x,** so the CLI surface and rule format can refine between minor versions. That is a
  maturing surface, not experimental analysis. The compact `.archprint/` layout arrived in 0.6.0, and
  `archprint migrate` upgrades an older setup in place.

A companion benchmark, [AgentRuleBench](https://github.com/Tommkruix/agentrulebench), measures the
guidance-vs-enforcement question directly (a pre-registered, honest null result on the boundary it tested).

## Words used here

- **Import:** a line in one file that uses code from another. Archprint's rules are about which files may import
  which.
- **Lint rule / linter:** an automatic check that runs on your code (ESLint is the most common one) and flags
  problems as you write.
- **AUTO / SUGGEST / REJECT:** how confident Archprint is in a rule; see
  [How it decides what to trust](#how-it-decides-what-to-trust).
- **Mechanical / structural families:** rules based on unambiguous signals (trusted without review) versus rules
  that depend on guessing a folder's role (held for your review).
- **MCP:** an open standard that lets AI agents use outside tools such as Archprint.

## Documentation

Full docs live at [tommkruix.github.io/archprint](https://tommkruix.github.io/archprint/) and in
[`docs/`](./docs/): [getting started](./docs/getting-started.md), [concepts](./docs/concepts.md) (the confidence
gate, mechanical vs. structural, fast vs. deep, the generate/wire/eject lifecycle), and the
[rule-family reference](./docs/rules.md) (what each rule detects, how it ships, and when not to use it).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The project lints, type checks, and tests itself; every change keeps
coverage above its thresholds and ships a changeset.

## License

[MIT](LICENSE)
