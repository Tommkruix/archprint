---
'archprint': minor
---

`archprint scan` now prints a short summary by default: the rules `init` would enforce now, each with its evidence,
then one line each for the rules the code follows that get no rule yet (with the linter a rule needs, when your
repo does not have it), the rules held for review, and the rules short of the confidence gate, followed by the next
commands to run for that path. At a monorepo root it prints one row per app. The full report, every rule with its
evidence, is now `archprint scan --full`; `--json` is unchanged. Numbers in the reports now print the same on every
machine, whatever its locale.

`scan --json`, the MCP scan tool and `explain` now report the no-cycles rule as `report-only` while some files are
still in an import cycle, as `init` and `generate` treat it. They used to report it as enforced. `explain` now says
to fix the remaining cycles before the rule is written.
