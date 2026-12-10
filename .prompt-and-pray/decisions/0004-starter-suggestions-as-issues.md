# 0004. Starter suggestions as GitHub issues

- **Status:** Accepted
- **Date:** 2026-12-07
- **Task:** n/a
- **Supersedes:** n/a (narrows the scope of [ADR-0003](0003-repo-only-task-tracking.md), which stays in force for tasks)

## Context
Projects using the starter run into gaps in the workflow itself: a missing tool, a rule nothing enforces, a skill that leads agents astray. Starter files are read-only in a project (SAFE-4), so the agent there can only describe the gap, and that note used to stay in the project's chat. The fix belongs in the starter repository, often weeks later, and the maintainer needs the evidence from the project where it happened.

ADR-0003 keeps tasks out of GitHub issues because a task's record belongs in its repo. A suggestion for the starter is not a task of the project: it has no spec or plan there and belongs to another repository.

## Decision
- Projects send suggestions to the starter as GitHub issues labelled `suggestion` on the upstream repository (the `url=` in `.prompt-and-pray/lock`), filed by `.prompt-and-pray/bin/suggest` (KB-12).
- Sources: "Proposed starter changes" in a PR report, ticked by the user and filed by `/address-review`, or a direct instruction from the user.
- `suggest` adds a footer with the project name and installed starter version, and comments on an open suggestion with the same title instead of filing a duplicate.
- In the starter repository, the maintainer reads them with `gh issue list --label suggestion`. An accepted suggestion becomes a normal starter PR that closes the issue.
- Tasks of a project still never use issues (ADR-0003).

## Consequences
- Gaps found anywhere reach the starter with their evidence, and nothing is patched locally.
- Issues can outlive the project's privacy: a suggestion describes the problem in general terms and contains no project code, data or secrets.
- Filing needs `gh` with access to the starter repository. Without it, `suggest` prints the text to file by hand.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| A file in the starter repository via PR | Versioned, reviewable | Every project needs push access and a branch per suggestion | Too heavy for a note |
| A `docs/starter-suggestions.md` in each project, collected by hand | No network | The maintainer has to visit every project; easily forgotten | Suggestions never reach the starter |
| Discussions | Threaded | Not scriptable as simply as issues; no close-by-PR | Issues fit "accepted → PR closes it" |
