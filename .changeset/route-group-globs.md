---
'archprint': patch
---

A glob that names a Next.js or SvelteKit route group, such as `app/(marketing)/**`, now matches that folder, as it does in ESLint's `files`. Before, `gap-report`, `check`, `generate --declare` and the generated ESLint rules read the parentheses as a pattern group, so a declared rule's `files`, `except` or `targets` naming a route group matched nothing. An `import.meta.glob` written in a file inside a route group also finds the files next to it.
