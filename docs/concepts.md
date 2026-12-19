# Concepts

The mental model behind Archprint, enough to trust what it does and read its output.

## Inference, not authoring

Every other TypeScript architecture tool (dependency-cruiser, eslint-plugin-boundaries, Nx, Sheriff, ts-arch)
enforces rules you write by hand. Archprint **infers** candidate rules from your repository's real import graph
and **gates each one on statistical evidence** before proposing it. You review and adopt rules your codebase
already demonstrates, instead of authoring them from scratch.

It then emits into the existing tools' formats, so it complements your stack rather than replacing it.

A companion benchmark, [AgentRuleBench](https://github.com/Tommkruix/agentrulebench), measures the
guidance-vs-enforcement question directly: whether AI coding agents drift from architectural conventions
written in prose, and whether an inferred lint rule holds the boundary where guidance does not. It is
pre-registered, and it reports an honest null result on the boundary it tested.

## The confidence gate

A candidate rule (for example "request handlers must not import the database client") is measured against the
code: how many files in the governed role conform, how many break it, and how confident that ratio is given the
sample size. Each candidate lands in one of three states:

- **AUTO**: high confidence the rule genuinely holds. Emitted as enforcement.
- **SUGGEST**: the code mostly follows it, but the evidence is thinner or the role is less certain. Surfaced
  for you to review and adopt deliberately.
- **REJECT**: not followed consistently enough, or the rule governs nothing (vacuous). Not emitted.

The confidence number is a **Wilson score lower bound** on the true conformance rate, not the raw ratio. This
fuses the observed ratio with the sample size: 100% conformance over 4 files is not the same as 100% over 400.
AUTO requires the 95% lower bound to clear a high threshold (so a thin sample cannot auto-generate a rule even
at 100% observed), at most a few exception files, and enough confidence that the governed files really are the
role they are classified as. Everything is measured from the graph; nothing is estimated.

## Mechanical vs. structural families (what auto-enforces)

Archprint is deliberately honest about which inferences it will stand behind unattended. An adversarial
correctness audit (three rounds over four real repositories) split the rule families in two:

- **Mechanical families** rest on unambiguous signals (no import cycles, production must not import tests, no
  `console` in library code, import style, public-API barrels, and the rules keeping the database client and UI out of request handlers). These had
  **zero false positives every round**, so an AUTO result from them auto-generates as enforcement. Cycles are
  the one family without a lint rule: a cycle-free codebase adopts `no-cycles`, which `archprint check` enforces.
- **Held-for-review families** are emitted only with `--include-structural`, after you look at the evidence.
  Most infer a "layer" or "role" from file paths, which a path can misread (layer and role boundaries, UI/data
  separation, entry purity, server/client, feature-slice and app isolation, env access, workspace-package,
  stories); dependency hygiene is here too, because its enforcement can over-flag a package whose entry
  resolves through `src/`, and so is dependency declaration.

Nothing whose inferred layer or role could be wrong is written as enforcement without you opting in. See
[rules.md](./rules.md) for the per-family breakdown.

## Fast vs. deep

- **Fast** (default for `scan`) extracts imports with the TypeScript parser and matches at the import-specifier
  level. It is quick and, for direct-import boundaries (the common case), gives the same answer as deep.
- **Deep** (default for `generate`, since generation is the commitment point) resolves through barrel files and
  workspace aliases with the type-aware resolver, using the compiler options of the tsconfig project that includes
  each file. Use it to catch a forbidden import that is hidden behind a barrel re-export.

Both modes read `paths` and `baseUrl` from the app's `tsconfig.json` and its `extends` chain. When that file only
lists other projects under `references` (the solution-style layout create-vite, Angular and Nx generate),
archprint also reads the referenced project that compiles the app's files, such as `tsconfig.app.json`, as
TypeScript does. An alias in the `tsconfig.json` itself takes precedence, and an alias two referenced projects map
to different targets stays unresolved in the fast pass rather than guessed. A folder with neither a `tsconfig.json`
nor a `tsconfig.base.json`, whose configs are named variants such as `tsconfig.web.json` (the files a build passes to
`tsc -p`, or a setup script copies to `tsconfig.json`), is read the same way: archprint keeps the aliases the
variants agree on, and resolves each file in deep mode with the first variant, by name, that includes it. Such a
folder counts as an app unless a folder with a `tsconfig.json` or `tsconfig.base.json` sits above it, since
TypeScript would use that config instead. A key whose `*` follows its prefix
directly, such as `"@*": ["./src/*"]`, maps each folder and source file of the target (`@components/button` is
`src/components/button`), the way `baseUrl` folders do. As in TypeScript, an import takes the key with the longest matching prefix, the text the `*` matched replaces the
`*` wherever it sits in a target (`"@vue/*": ["./packages/*/src"]` makes `@vue/shared` `packages/shared/src`), and
the key's targets are tried in order, the first that names a source file winning; when none does, the import
resolves as a workspace package of that name would. A key with text after its `*`, such as `"x/*.vue"`, is not read
yet, and a key without a `*` also matches paths below it. Layer boundaries, which read imports as written without
looking for files, use a key's first target. In a SvelteKit project (one that declares
`@sveltejs/kit`), archprint also reads `$lib` (`kit.files.lib`, `src/lib` by default) and `kit.alias` from
`svelte.config` without running it, because SvelteKit writes them into a generated `.svelte-kit/tsconfig.json` a
fresh checkout does not have; an alias the tsconfig maps itself wins. A SvelteKit project without a `svelte.config`, such as
every SvelteKit 3 project, is found by its Vite config importing `@sveltejs/kit/vite` and gets `$lib` as `src/lib`;
the `alias` option it passes to the plugin is not read yet.

Layer boundaries are the exception: they are always found from imports as written, in both modes, because that
is how the generated ESLint rule reads an import, and how dependency-cruiser names the file it points at.

`--deep` opts `scan` into full resolution; `--fast` opts `generate` out of it (with a warning to confirm with a
deep pass before enforcing).

## The generated output and the lifecycle

`generate` (and `init`) write `.archprint/config.json` plus one file for each linter your repo already runs that
has rules to enforce: a typical ESLint project gets two files, `config.json` and `eslint.mjs`, and a repo whose
dependency-cruiser rules are adopted too gets a third. Archprint detects ESLint and dependency-cruiser, so you are
never left with config for a tool you do not have (`--emit all` forces every format):

- `.archprint/config.json` (always): the system file recording the exact definition of each adopted
  rule (its resolution mode and the evidence recorded when it was adopted, which `archprint check` uses in CI), the
  exceptions allowed with a reason, what is enforced, followed but only reported, held for review, worth adopting,
  and the managed outputs `eject` removes,
- `.archprint/eslint.mjs` (when ESLint is present): one self-contained ESLint flat-config file that inlines every
  inferred ESLint rule (forbidden imports, import-style, console isolation, and layer boundaries when you include
  structural rules and do not use dependency-cruiser) and needs no extra plugins (it adds
  rules to your existing ESLint setup, which already parses your TypeScript), so it can be committed, published,
  or shared and adopted in one line,
- `.archprint/dependency-cruiser.json` (when dependency-cruiser is present): one `forbidden` ruleset,
- a managed `.prettierignore` entry so the generated files stay out of your formatter, and, with `--readme`, a
  managed section in your `README.md` listing each adopted rule with this repo's evidence, what your code follows
  but no rule enforces, and what is held for review.

`--expand` additionally writes the granular artifacts inside `.archprint/`: per-family ESLint and
dependency-cruiser JSON, a plugin, per-rule cards with passing and failing fixtures, ts-arch tests, and the
layer graph.

`generate --check` runs the generated ESLint rules against your repo and reports pass/fail, so you can
confirm they are green before wiring. On its own it checks the rules already generated and writes nothing; with
other flags it generates first. It uses the ESLint installed in your repo (version 9 or later). Once the rules are
wired, it lints through your own ESLint config and names any generated rule that config turns off or overrides for
some of the files the rule applies to (not its tests or files outside its folders), so a rule that is generated but
not in force does not pass unnoticed.

Re-running `generate` **cleans its previous outputs first**, so a rule the evidence no longer supports stops
being enforced instead of lingering. `wire` inserts a single managed, reversible reference into the enforcement
tools your repo already uses (a flat ESLint config, a `.dependency-cruiser.json`); `eject` removes the files and
every wired reference, restoring each config exactly. A generated rule also grandfathers the few known exception
files it was inferred from, so adopting it is green on your current code while new violations are still caught.
Those exceptions are recorded with the rule in `.archprint/config.json` and only shrink. A fixed exception is
enforced from the next `generate` on, and that run lists it. A file that breaks an adopted rule after it was written
never joins the exceptions: `generate` stops, names it, and writes nothing until you fix it or accept it with
`archprint allow <rule> <file> --reason "..."`. Rules adopted by an earlier archprint version have their current
exceptions recorded on the first run, and that run lists every one. A forbidden-import (AP-) rule adopted from a full
scan and regenerated with `--fast`, or the other way round, has its exceptions measured again and listed, because
the two scans see different imports.

A rule your code almost follows, short of the confidence gate (more than three files break it, or too few files
show it), is only suggested. To adopt it anyway and stop new breaks while you work through the old ones, name it with
`--baseline`: `archprint generate --include-structural --rules no-lib-to-hooks --baseline`. Every file that breaks it
today is recorded as an exception and listed, the rule's evidence stays as measured, and from then on the
exceptions only shrink like any other rule's. Naming an adopted rule with `--baseline` again also accepts its new
breaks. A rule the code does not follow, under 80% of the files it applies to, cannot be adopted this way.

Upgrading from an older `archprint-rules/` layout? `archprint migrate` (alias `upgrade`) moves it to `.archprint/`
and rewrites the reference in your linter config in place, writing the new files before removing the old ones so
the config never points at a file that has been deleted.

## Written rules: the gap report

Inference finds the rules your code already follows. Your team has usually also written rules down, in
CLAUDE.md, AGENTS.md or `.cursor/rules`, and agents treat those as guidance. The gap report checks them against
the code, without anyone writing rules by hand:

1. Your agent reads the context files and maps each rule-like sentence to one template, quoting the sentence.
2. Archprint verifies each mapping and measures it: `archprint gap-report <mapping.json> [path]`, or the
   `archprint_gap_report` MCP tool. It writes nothing.
3. You adopt the ones you approve: `archprint generate <app> --declare <mapping.json>` (see below).

Archprint never calls a model. The agent only turns prose into a template's parameters; every number in the report
is computed from your code.

**Templates.** Every template takes `files` (the files it covers) and an optional `except`, as minimatch globs
(the syntax ESLint's `files` use; `dir/**` also matches `dir` itself, and parentheses outside `@(…)`, `!(…)`, `+(…)`,
`*(…)` or `?(…)` are plain characters, so `app/(marketing)/**` names that route group) relative to the path you pass, normally
the repository root, where the context files are. A glob cannot start with `!`; list what to leave out in
`except`.

| Template        | The sentence says                 | Parameters                                                                                                                                                            |
| --------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `forbid-import` | these files must not import that  | `targets`: path globs, matched on the file an import resolves to; `packages`: package name globs, matched however the import is spelled, each with optional `imports` |
| `forbid-usage`  | these files must not use a global | `usage`: a global (`fetch`, `window`, `localStorage`) or a global and member (`process.env`)                                                                          |
| `forbid-file`   | no new file here                  | none: the files there today are recorded, and only a new one would break it                                                                                           |
| `inferred`      | a rule archprint already finds    | `rule`: its id from `archprint scan`                                                                                                                                  |
| `none`          | something no template checks      | `reason`, for example a style rule a standard linter covers                                                                                                           |

A mapping is `{ "rules": [ ... ] }`, one entry per sentence:

```json
{
  "rules": [
    {
      "source": { "file": "CLAUDE.md", "quote": "packages/mcds must not import the app" },
      "name": "no-mcds-to-app",
      "template": "forbid-import",
      "files": ["packages/mcds/**"],
      "targets": ["apps/web/**"]
    },
    {
      "source": { "file": "AGENTS.md", "quote": "Do not use Next.js unstable_cache()" },
      "name": "no-unstable-cache",
      "template": "forbid-import",
      "files": ["**"],
      "packages": [{ "name": "next/cache", "imports": ["unstable_cache"] }]
    }
  ]
}
```

Each sentence comes back in one group:

- **Enforce now**: the code follows it. A `forbid-file` rule is always here, with the files it freezes.
- **Enforce with a baseline**: some files break it today, listed with the line.
- **Already an archprint rule**: the rule's own status and evidence.
- **Check the mapping**: the quote is not in the file, the files or a target match no source file, a `forbid-usage`
  name is in the code only as something other than a global (a JSX attribute such as `dangerouslySetInnerHTML`, a
  member such as `window.localStorage`, a local variable), so the rule could never see it, or the entry is not a
  valid mapping (the reason says which).
- **Guidance only**: no template fits.

A declared rule is named `doc-<name>`, for example `doc-no-fetch-in-components`.

**What it checks, and what it does not.** The quote check proves the sentence is in the file, not that the
mapping means the same thing, so the report restates every mapping in plain words next to the quote for you to
compare. A rule nothing in the code breaks, in scope or out, is marked as such: the evidence cannot tell it from a
mapping that names the wrong thing. Declared rules skip the confidence gate, because your team stated them; the
risk is a wrong mapping, not a coincidence. Some details:

- Imports are matched on what they name, not on what a barrel re-exports. Type-only imports never count. Neither do
  test files, except for `forbid-file`. `export ... from` counts as an import.
- A `targets` glob is matched on the file an import resolves to: a relative path, a tsconfig `paths` alias, a `#`
  import, or a workspace package by name. A package subpath such as `@acme/ui/button` follows the package's `exports` the way
  Node.js matches it (an exact key first, then the most specific `*` pattern) and takes the first of that key's
  targets that is a source file in the repository (`.ts`, `.tsx`, `.vue` or `.svelte`; a `.js` target counts as its
  `.ts` source). Declaration files (`.d.ts`) are tried last, for the root import too, so where a package lists both
  its built types and its source, the source is used whether or not the package has been built. When no target is
  such a file, the import stays the path under the package folder; a looser pattern is not tried. Workspaces nested
  below the folder you pass count too, such as a JavaScript workspace in `web/` of a repository whose root is not
  one; if two workspaces have a package of the same name, the shallower workspace's package is used. A `#` import
  such as `#hooks/useBudget` follows the `imports` field of the package.json nearest to the importing file, matched
  the same way and resolved to the first of the key's targets that is a source file; a nearer package.json without
  `imports` ends the lookup, as in Node.js. A tsconfig `paths` alias of the same name wins, as in TypeScript. Only
  `./` targets are followed, not a package name.
- A `packages` glob is matched on the specifier as written, and also on the package name an import into a workspace
  package stands for when it is spelled another way. A relative path or an alias into `packages/trpc` from another
  package counts as `@acme/trpc` for the package's entry or folder, and as `@acme/trpc/<path inside the package>`
  (without a `.ts` or `.js` style extension or a trailing `/index`) for any other file, so `@acme/trpc/**` catches
  `../trpc/server/handler` too. A file belongs to the deepest package holding it, and a package's own files
  importing each other by relative path or alias never count. The path inside the package is the file's real path,
  not a name the package's `exports` gives it: where `exports` maps `./button` to `./src/button.tsx`, write the glob
  for the whole package (`@acme/ui/**`) or use `targets`.
- With `imports` names, a namespace import (`import * as cache`) and `export * from` count, as in ESLint's
  `no-restricted-imports`; an `import()` call and a bare `import 'x'` do not, since the names they take are unknown.
  A default import counts as the name `default`.
- A read of a global (`process.env` or `process['env']`) counts unless the name resolves, in the scope around it, to
  the file's own import, variable, parameter, function, class, enum or namespace, the way TypeScript and ESLint with
  the TypeScript parser resolve it. A type of the same name does not hide the global, and neither does
  `declare global`, which declares the global itself. `window.fetch` and `globalThis.fetch` are not reads of
  `fetch`.
- Whether files were added under a `forbid-file` glob after the sentence was written is not checked.

**Adopting them.** Run `archprint generate <app> --declare mapping.json` from the directory the gap report ran
in (the globs are relative to it). It verifies the mapping again, then adopts, for that app:

- every sentence the code follows today;
- with `--baseline`, also those it breaks today, recording each breaking file as an exception that `generate`
  then only removes as it is fixed, as for inferred rules;
- a `forbid-file` rule, which records the files there today, so only a new one breaks it.

An `inferred` sentence whose rule the app has adopted is recorded as stated by that rule (in `stated` in
`.archprint/config.json`), so `archprint check` counts the sentence as checked. The record goes when the rule is
removed, and on `--reset`; a sentence edited afterwards counts as a new one.

It refuses the rest and says why: the quote is not in the file, the mapping matches no file, the files are in
another app (adopt it from that app), or the sentence is a rule archprint finds but the app has not adopted (adopt
it with `--rules <id>`).

An adopted rule is enforced by an `archprint/doc-<name>` rule in `.archprint/eslint.mjs`, whose error message is
your team's sentence and where it is written, for example `Components never call fetch directly. (CLAUDE.md:2)`,
and by `archprint check`, which finds the same breaks, file for file and line for line, and in a pull request
reports only the ones the change adds. `check` counts like ESLint's bulk suppressions, with the base branch as the
baseline: a recorded file that breaks the rule more times than it did on the base fails. A break of a new kind (an
import of another forbidden module) is listed on its own; more of the same kind (another `fetch` call) lists the ones
on lines the change added, or every one of them when the change also edited an old one or moved code. The ESLint rule skips a recorded file entirely, so in the editor only `check` catches
a second break there. Exceptions are recorded per file: a file stays an exception until all its breaks are fixed. `archprint allow` and `archprint explain`
take its id. Later runs of `generate` keep it, refuse a new break, and follow the sentence if it moves in its file;
if the sentence is gone, `generate` says so (and so does `archprint check`, on each pull request) and the rule
stays until `archprint generate --remove <id>` removes it. dependency-cruiser does not enforce declared rules.

**Keeping up as the files change.** When a change edits a context file, `archprint check` compares it with the
base branch and lists, per file, the sentences the change adds that no adopted rule quotes or is recorded as stating
(map one an adopted rule already enforces with the `inferred` template). A file counts when it
applies to the checked app: CLAUDE.md, AGENTS.md, GEMINI.md, `.cursorrules` or `.windsurfrules` in the app, below
it or in a folder above it, and `.cursor/rules/`, `.github/copilot-instructions.md` and
`.github/instructions/*.instructions.md` beside such a folder. Prose counts (paragraphs, list items, quotes, table
rows); headings, code blocks, HTML and front matter do not.

Archprint does not decide which sentences are rules: your agent does, in the gap report. `check` only marks the
new sentences that read like instructions, a sentence with an obligation word (must, should, never, always, do
not, avoid, prefer, ...) or one that opens with a command ("Use ...", "When adding a column, use ..."), on their
line in the pull request, ten at most. On a hand-labelled sample of 160 sentences that real commits added to AGENTS.md and
CLAUDE.md files, about 7 in 10 marked sentences were instructions, and about 7 in 10 instructions were marked; the count per
file includes the rest, so an instruction that is not marked still shows up there. These notes never fail
`check`.

## Use from an AI agent (MCP)

`archprint mcp` runs Archprint as a [Model Context Protocol](https://modelcontextprotocol.io) server over stdio,
so an assistant like Claude or Cursor can read a repo's architecture on demand. It exposes the read-only half of
the CLI as five tools, `archprint_scan`, `archprint_recommend`, `archprint_explain`, `archprint_check`, and
`archprint_gap_report`, which return the same findings as the commands of the same name (as JSON) and never write to
your project. Generating and wiring
rules stays a deliberate command you run yourself. The stdio server runs on your machine against your local
checkout, so it suits private code: nothing leaves your machine. `archprint mcp --http` instead runs a remote server
that scans a public repository by URL: it clones the repo ephemerally, runs the same read-only analysis (scan,
recommend, and explain; a clone has no change of yours to check), and deletes the clone.
See [Use with AI agents](/getting-started#use-with-ai-agents-mcp) for the client configuration.

## Determinism

The same repository at the same Archprint version produces the same output: no randomness, sorted output, and
the analysis engine pinned to an exact version. This is what makes the generated rules reviewable in a diff and
the evidence reproducible.
