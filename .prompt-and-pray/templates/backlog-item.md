---
id: {{id}}
type: {{type}}
priority: {{priority}}      # high | normal | low
prd:                        # fits <goal/capability/F-n step> | non-goal | breaks-flow | outside | needs-info  (KB-11)
depends_on:                 # slugs or B-n this must wait for (FLOW-10); empty if none
source: {{source}}          # user | follow-up from <task-slug>
added: {{date}}
---

# {{title}}

## Request
<!-- What the user asked for, verbatim. Do not paraphrase. -->

## PRD check
<!-- One line quoting the PRD: which goal, capability or flow step this serves, or why it conflicts / is not covered. For needs-info: what is missing. -->

## Notes
<!-- Optional: context, links, evidence (for follow-ups: what was found and where).
     "New terms: <term> (meaning)" for domain terms the request uses that are not in docs/domain/glossary.md (KB-7). -->
