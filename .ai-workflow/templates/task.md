---
slug: {{slug}}
type: {{type}}
status: intake            # intake | research | planning | plan-review | awaiting-approval | implementing | verifying | reviewing | in-review | done | blocked
branch: {{branch}}
backlog: {{backlog}}           # B-n if started from the backlog
pr:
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
