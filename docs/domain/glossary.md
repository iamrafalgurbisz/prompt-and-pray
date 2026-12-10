# Domain glossary

The ubiquitous language of this project (AGENTS.md KB-7, CODE-6). Agents use these exact terms in backlog items, specs, code, tests and UI copy.

- **Kept current by:** `/bootstrap` and `/glossary sync` (terms from the PRD), every task that introduces a term (a plan step, in the same PR), and `/cleanup` (unused terms).
- **Checked by:** `.prompt-and-pray/bin/glossary check` (in `/healthcheck`): row format, duplicates, the PRD sync marker below, unused terms, stale code names, and terms of implemented tasks that never got here.
- **Code name(s):** backticked identifiers that exist in the code. Leave the cell empty until the term is implemented.
- The `GLOSSARY:PRD-SYNC` marker is written by `.prompt-and-pray/bin/glossary stamp`; do not edit it by hand.

| Term | Definition | Code name(s) | Also / not to be confused with |
|---|---|---|---|
<!-- | Order | A customer's confirmed purchase of one or more products. | `Order` | not: Cart (unconfirmed) | -->
