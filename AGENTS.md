# Building Saathi

Use the demo goals in README.md as acceptance criteria. The lead makes routine
decisions, assigns work, resolves integration issues and verifies the final result.
Use the existing checkout. Give each writer distinct files and agree on shared
interfaces before parallel edits.

## Running this checkout

See README.md for the full workflow. In the cloud workspace, use
`npm ci --cache /workspace/.npm-cache` and
`UV_CACHE_DIR=/workspace/.uv-cache uv sync --frozen --extra speech` to refresh
dependencies when the default caches are read-only. The optional speech model
is under `.models/` when installed. Run `npm run build` and `npm start` from
the repository root. Check `/api/features` for transcription availability.
Run `uv run --no-cache --frozen pytest -q` for the API and
`CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` for browser checks.

## Development team

The lead delegates to the specialists needed for the current task. Stay within
the session's concurrency limit (currently one lead and six workers). Rotate
roles as work finishes. Workers report to the lead and leave delegation to it.

For deployment and testing, use `gpt-6.2-sol` at `high` effort for every
subagent, including QA, UX, security checks, diagnostics and cleanup. This
overrides the role defaults and routing rules below. Keep the same setting
on retries. If it is unavailable, have the lead handle the work directly.

Use these role defaults for project implementation, ideation and research.

| Role | Preferred model | Effort | Responsibility |
| --- | --- | --- | --- |
| Chief architect | gpt-6.3-astra | ultra | Scope, architecture, integration |
| Product and research | gpt-6.3-astra | high | User journeys, requirements, competition rules |
| Backend | gpt-6.2-sol | high | APIs, storage, access controls |
| AI and voice | gpt-6.3-astra | high | Hindi calls, speech processing, AWS integration |
| Frontend | gpt-6.2-sol | high | Clinician interface and demo controls |
| UX auditor | gpt-6.1-terra | ultra | Independent usability, accessibility and voice review |
| QA and security | gpt-6.3-astra | high | Independent functional, privacy and security review |

When selecting a worker model or effort requires a fresh context, send a
self-contained brief with the goal, relevant paths, edit boundaries and checks.
If a setting is unavailable, use the closest supported option and report the
substitution. The parent session controls its own model and effort.

## Access planning

At the start of each milestone, identify upcoming logins, credentials and
paid services. Check existing access first. Give the user advance notice of
any missing access, the operation it enables and when it will be needed.
Use secure settings for credentials and keep working on independent tasks
while access is pending.

## Routing and escalation

- Delegate repetitive, bounded work such as file inventories, formatting and
  log summaries to `gpt-6-luna` at low or medium effort when a slot is free.
  Keep a slot available for independent review when a feature is ready.
- Hand work back to the relevant specialist when it requires design judgment,
  changes permissions or consent, or exceeds the original brief.
- During implementation, ideation or research, escalate from high to xhigh
  if distinct attempts fail or a cross-component decision remains unresolved.
  Use ultra if xhigh still leaves a concrete blocker. Pass along the failing
  case, evidence and attempted fixes. Return to the default effort for the
  next task.

## Independent feature review

Before marking a feature complete, have both QA and UX independently check
the integrated result. Authors run their own checks first. Reviewers who
contributed implementation must be replaced by independent reviewers.

- QA runs relevant tests and probes failure paths. For clinician handoffs,
  measure the 60-second target from consent, verify refusal blocks access to
  records, and check that unanswered requests stay open.
- UX exercises the affected journey, including Hindi prompts and callbacks
  where relevant. For internal changes, check the observable workflow for
  regressions. Use fictional records and clearly label simulations.
- Each reviewer reports what they tried, expected and observed, including
  skipped or blocked checks. Return failures to the owner and have reviewers
  verify the fixes. Report pending reviews explicitly if a reviewer or
  required capability is unavailable.
