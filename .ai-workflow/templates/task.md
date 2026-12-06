---
slug: {{slug}}
type: {{type}}
status: intake            # intake | research | planning | plan-review | awaiting-approval | implementing | verifying | reviewing | in-review | done | blocked
branch: {{branch}}
issue: {{issue}}
pr:
fixes:                    # slug of an earlier, merged task whose defect this task fixes (escaped defect); empty otherwise
created: {{date}}
approved_at:
security_review: pending  # pending | required | not-required (+ reason if triggered by the diff)
---

# Task: {{title}}

## Request
<!-- The request verbatim (chat) or the issue title + body + relevant comments. Do not paraphrase. -->

## Source
{{source}}

## Status history
- {{date}} intake
