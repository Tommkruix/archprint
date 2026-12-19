---
'archprint': patch
---

A declared rule that forbids a workspace package by name now also catches imports that reach the package by a relative path or an alias. Before, `"packages": [{ "name": "@acme/trpc/**" }]` flagged `import ... from '@acme/trpc/server/handler'` but let `import ... from '../trpc/server/handler'` through. The gap report, `archprint check` and the generated ESLint rule all count both spellings, and a package's own files importing each other by relative path or alias are still left alone.
