# 4. A small expression language instead of user JavaScript

- Status: accepted
- Date: 2026-12-08

## Context

Workflow tools need to map data between steps. Many let authors write JavaScript, which then runs
inside the worker next to the credential vault. Sandboxing JS in Node (`vm`, `vm2`, isolates) has a
long history of escapes.

## Decision

Parameters use `{{ … }}` templates with a deliberately tiny grammar:

- Roots: `$json` (previous step), `$trigger`, `$node.<Name>` / `$node["Name with spaces"]`, `$run`, `$now`.
- Paths of own properties and array indexes only; `__proto__`, `prototype` and `constructor` are rejected.
- A fixed set of filters: `upper`, `lower`, `trim`, `json`, `default:"x"`, `length`, `number`,
  `round:n`, `first`, `truncate:n`.
- A template that is exactly one expression returns the raw value (arrays stay arrays).
- Templates are validated statically on save, so typos show up in the editor, not at 3 a.m.

## Consequences

No arbitrary code runs on workers. Transformations that need real logic belong in a Transform node
chain, an IF node, or an HTTP call to a service the team owns. The parser and evaluator are ~200
lines with tests for injection attempts.
