---
slug: {{slug}}
type: {{type}}
tier: {{tier}}                # small | standard (FLOW-3)
status: intake            # intake | research | planning | plan-review | awaiting-approval | implementing | verifying | reviewing | done | blocked | waiting
branch: {{branch}}
backlog: {{backlog}}           # B-n if started from the backlog
pr:
depends_on:               # slugs or B-n this task waits for (FLOW-10): plan needs their plan approved, implementation needs them merged
consumes:                 # <slug>:C-n@<fingerprint> contracts of a dependency this task relies on (FLOW-11; fingerprints written by deps --pin)
fixes:                    # slug of an earlier, merged task whose defect this task fixes (escaped defect); empty otherwise
created: {{date}}
approved_at:
security_review: pending  # pending | required | not-required (+ reason if triggered by the diff)
---

# Task: {{title}}

## Request
<!-- The request verbatim (chat), or the whole backlog item. Do not paraphrase. -->

## Source
{{source}}

## Status history
- {{date}} intake
