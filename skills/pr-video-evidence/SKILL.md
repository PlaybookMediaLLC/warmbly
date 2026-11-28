---
name: pr-video-evidence
description: >
  Use for every implementation task, feature, bug fix, refactor, and pull
  request, including subsequent review corrections. Run mandatory independent
  engineering review and produce narrated, visually annotated video evidence of
  the actual implementation with passing assertions, synchronized captions, and
  playable attachments before declaring work complete or marking a pull request
  ready for review.
---

# Narrated PR Video Evidence

## 1. Objective

Enable asynchronous engineering review without requiring the reviewer to check
out branches, start applications, reproduce workflows, or manually verify every
implementation.

Every applicable implementation must be accompanied by a concise, narrated,
visually annotated recording that demonstrates the actual working functionality.
The reviewer should be able to inspect the code, watch the recording, submit
frame-specific feedback or review comments, and review a corrected
implementation.

This is a mandatory engineering verification workflow, not a marketing video
production workflow.

## 2. When to execute

Execute this skill automatically for every pull request:

- Before marking any pull request ready for review.
- Before reporting an implementation as complete.
- After implementing a feature, refactor, or bug fix.
- After addressing pull request review comments.
- After receiving visual annotations or timestamped feedback on a prior recording.
- After any change that invalidates previous verification evidence.

Execute automatically, even when the user has not explicitly requested a
recording, demonstration, or verification. Do not wait for the reviewer to ask
for evidence.

## 3. Understand the implementation

Before recording:

1. Read the original task and acceptance criteria.
2. Inspect the implementation and relevant code changes.
3. Identify every affected user-facing workflow.
4. Identify relevant backend behavior and side effects.
5. Identify important edge cases and failure states.
6. Determine what observable evidence demonstrates that each acceptance
   criterion has been satisfied.

Create a verification plan mapping acceptance criteria to automated tests,
browser or terminal actions, and observable results. Do not merely demonstrate
the happy path when the change also affects permissions, validation, billing or
financial calculations, error handling, or data persistence.

## 4. Prepare the verification environment

Use the actual implementation from the current branch:

- Start the required application and dependent services in an isolated local
  environment.
- Use the repository's established setup and seed scripts.
- Use isolated, deterministic test fixtures.
- Authenticate using approved local test accounts.
- Verify the application is healthy before recording.
- Use fictional or sanitized customer and financial data.
- Prevent real payments, customer messages, emails, notifications, or other
  external side effects.

Never bypass authentication, permissions, or application validation to make a
demonstration succeed. Never substitute a mock interface for a working
application.

If environment setup fails, investigate and resolve the failure where possible.
Otherwise, report the exact blocker and keep the pull request in draft.

## 5. Execute automated verification

Run all applicable repository-mandated checks, including:

- Formatting and linting.
- Type checking.
- Unit tests.
- Integration tests.
- Contract tests.
- End-to-end tests.
- Security and authorization checks.
- Billing, quota, or financial correctness checks where applicable.

Reuse existing test infrastructure. For each demonstrated workflow, assert the
expected result using the application UI, API response, database state, or
another appropriate verification mechanism.

A successful video recording does not replace automated tests. Never claim a
behavior works unless it has been observed and verified.

## Mandatory independent engineering review

Narrated video evidence must be generated only after the implementation has
passed independent engineering review. A successful demonstration is not
sufficient evidence of architectural correctness, security, financial accuracy,
maintainability, or production readiness.

### 1. Discover repository-specific reviewers

Before implementation, inspect the repository's instruction and review files:

- `AGENTS.md` and `CLAUDE.md`
- Nested product-specific instruction files
- `.agents/skills/` and `skills/`
- `.claude/agents/`, `.claude/skills/`, `.claude/prompts/` (when present)
- Other repository-defined review procedures

Load all applicable repository instructions. Reuse existing reviewer definitions
rather than replacing them with generic prompts. Current repository and
product-specific guardrails take precedence over outdated assumptions.

### 2. Review orchestration

After implementation and initial automated verification, assemble an independent
review team. The implementing agent acts as the review coordinator and
dispatches independent reviewers in parallel where responsibilities do not
require sequential execution.

Each reviewer must receive:

- Original task and acceptance criteria.
- Base branch and current commit SHA.
- Actual implementation diff.
- Relevant architecture and repository instructions.
- Affected components, callers, and execution paths.
- Existing and newly added tests.
- Initial verification results.
- Known risks and unresolved questions.

Reviewers must inspect the actual source code and tests, not only the
implementing agent's summary. Reviewers operate in read-only mode so the
implementing agent coordinates remediation without conflicting edits.

The implementing agent must not be the sole reviewer of its own implementation.
Review-only subagents must not recursively initiate the full verification or
review workflow.

### 3. Mandatory core review team

Execute the repository's mandatory core review team for every substantive code
change (see the repository-specific adaptation under
`.agents/skills/pr-video-evidence/SKILL.md` for repository-named roles):

1. **Code & Architecture Critic**: implementation correctness, architectural
   integrity, maintainability, security, performance, error handling,
   concurrency/race conditions, deployment and rollback compatibility, test
   quality, and unnecessary complexity.
2. **Diff & Blast-Radius Reviewer**: requirements coverage, callers/callees,
   affected execution flows, shared dependencies, impact radius, untested
   high-risk behavior, migration/docs/portability sync, and repository quality
   gates.
3. **Simplicity & Production-Quality Reviewer**: evaluates in order:
   correctness, safety, behavior under expected production load, adequate
   testing, performance, and simplicity. Flags unnecessary abstractions,
   duplicated code, unnecessary dependencies, speculative functionality, and
   dead code, each backed by a concrete failure scenario or demonstrable cost.

### 4. Specialist reviewer selection

Dispatch additional specialists according to affected functionality and risk
profile. Do not omit an applicable specialist merely because the core review
team reported no findings:

- **Frontend / UI**: React lifecycle, asynchronous state, accessibility,
  rendering, data fetching, memory leaks, layout, typography, visual hierarchy,
  and responsive interaction quality.
- **API / Backend / Business Logic**: input/output contracts, validation,
  authentication, authorization, tenant isolation, error semantics, transaction
  boundaries, idempotency, and consistency between UI and APIs.
- **Security & Financial / Billing**: monetary units, currency preservation,
  rounding, tenant isolation, authorization, idempotency, retry/duplicate safety,
  concurrency, out-of-order events, partial failure, database constraints,
  auditability, credential handling, and public-repository disclosure rules.
  Do not treat mock-based tests as proof of database, transaction, or
  tenant-isolation correctness.
- **Entitlements & Gating**: server-side and client-side enforcement, plan
  limits, onboarding gates, redirects, and fail-closed behavior.
- **Worker / Deliverability / Infrastructure**: distributed execution, queue
  compatibility, rolling deployment and rollback compatibility, self-host
  compatibility, and installer/CI safety.

### 5. Cross-agent compatibility

These review procedures apply regardless of which coding agent or model is
running. When custom subagent invocation is available, dispatch independent
review subagents with full review instructions and read-only scope. Never claim
a reviewer was dispatched when no independent review occurred. If independent
review is required but unavailable, report the blocker and keep the pull request
in draft.

### 6. Review findings and severity

Every reviewer must produce structured findings containing:

- Reviewer identity and finding identifier.
- Severity (`P0`, `P1`, `P2`, or `P3`).
- File path and line numbers.
- Affected behavior and concrete failure scenario.
- Supporting evidence.
- Recommended correction and required verification.

Severity definitions:

- **P0 (Critical)**: potential data or financial corruption, cross-tenant data
  exposure, unauthorized actions, credential exposure, or other critical
  failures.
- **P1 (High)**: material correctness, authorization, reporting, reconciliation,
  or reliability defects.
- **P2 (Medium)**: recoverable inconsistencies, limited operational failures,
  maintainability risks, and meaningful edge cases.
- **P3 (Low)**: non-critical readability, naming, and cleanup observations.

`P0` and `P1` findings block readiness for review. `P2` findings must normally
be resolved before merge unless explicitly accepted by an authorized human
reviewer. Apply stricter repository-specific rules wherever they exist.

### 7. Consolidate and adjudicate findings

Collect all reviewer results into one consolidated review report:

- Deduplicate overlapping findings and identify shared root causes.
- Verify every finding against actual source code.
- Resolve disagreements with evidence; document justifications for any rejected
  finding.
- Prioritize corrections by severity.

### 8. Mandatory remediation and re-review

Resolve all blocking findings without weakening tests, validation,
authorization, security invariants, or quality gates. After remediation:

1. Rerun the relevant automated checks and tests.
2. Return the corrected implementation to the applicable independent reviewers.
3. Require independent verification that the original findings are resolved and
   no new defects were introduced.
4. Repeat until all blocking findings are closed.

If review cannot converge, keep the pull request in draft and report the
unresolved findings.

### 9. Final repository quality gates

Execute every repository-mandated quality gate before generating the final
narrated recording. Any failed mandatory gate blocks readiness for review.

### 10. Review evidence manifest

Preserve a structured record alongside the narrated video evidence containing:

- Repository, base branch, and reviewed commit SHA.
- Reviewer identities, source definitions, and specialist selection rationale.
- Review scope and findings by severity.
- Corrections applied and findings independently verified as resolved.
- Accepted exceptions (with authorization) and any outstanding findings.
- Automated verification results and final review recommendation.

### 11. Narrated video generation

Generate the final narrated recording only after independent engineering review
is complete, all blocking findings are resolved, mandatory quality gates pass,
and the final implementation commit is identified. Include beats covering
important defects caught and fixed during review where helpful to the human
reviewer. Attach both the narrated video and consolidated review report to the
thread and pull request.

### 12. Subsequent review iterations

When human feedback produces implementation changes: reassess blast radius,
dispatch core and applicable specialist reviewers, resolve new and outstanding
findings, rerun verification, regenerate the narrated video against the new
commit SHA, update the consolidated review report, and never reuse stale review
approvals or video evidence.

### 13. Final readiness gate

An implementation must not be declared complete or marked ready for review
until:

- Core review team and applicable specialist reviewers executed.
- Review findings consolidated and `P0`/`P1` findings independently verified as
  resolved (`P2` resolved or explicitly accepted).
- Repository quality gates passed and security/financial invariants verified.
- Consolidated review report and narrated video (or documented non-applicable
  evidence) attached and associated with the current commit SHA.
- Remaining limitations disclosed.

Never merge without explicit human authorization.

## 6. Build the demonstration storyboard

Generate a structured storyboard before recording. Each beat identifies:

- Acceptance criterion.
- Application route or starting state.
- Browser or terminal action.
- Target element or control.
- Expected result and assertion confirming it.
- Spoken narration.
- Visual annotation (bounding box, label, restrained zoom, click indicator).
- Estimated duration.

Organize the recording around what the reviewer needs to verify, rather than the
order code was written. Prioritize evidence over presentation.

## 7. Capture the actual application

For web applications, use Playwright and Chromium via the repository's existing
browser fixtures, recording pipeline, authentication helpers, and seeded local
environment. Prefer full-resolution screencasting.

Record actual interactions, including relevant navigation, mouse movement and
clicking, form inputs, menu and dialog interactions, data changes, validation
messages, loading and success states, error and recovery states, and persisted
state after navigation or refresh.

Do not record long installation sequences, compilation delays, irrelevant
navigation, or unnecessary waiting. Do not edit out footage that exposes a
genuine application failure to present a misleading result.

## 8. Visual annotations

Every recording must make it immediately obvious which interface region is being
discussed. Support and apply as appropriate:

- Element bounding boxes and subtle callout labels.
- Visible cursor movement and click indicators.
- Numbered or labeled callouts and spotlights where helpful.
- Smooth, restrained camera zooms for dense controls or small text.

Derive element coordinates from Playwright locators and the live browser
viewport. Keep annotations synchronized with narration and actions, and ensure
they never obscure key text, controls, numbers, or results. Avoid decorative
animations, promotional graphics, or excessive zooming. Preserve the unmodified
source recording (`raw.mp4`).

## 9. Spoken narration

Every applicable demonstration must include clear, natural, human-sounding
spoken narration:

- Use local neural text-to-speech by default: **Kokoro** (`kokoro-onnx`,
  default voice `af_heart` at calm conversational speed `0.98`, natural sentence
  and clause pauses, and `-16 LUFS` voice loudness mastering).
- Reuse existing repository narration tooling rather than adding duplicate
  dependencies.
- Never publish robotic formant speech (such as `espeak-ng`) as final PR
  evidence; `pr-video-evidence` CI rejects robotic `espeak` recordings.
- An approved cloud neural TTS provider (such as OpenAI or ElevenLabs) may be
  used only as an explicit, configured fallback when local synthesis is
  unavailable. Never silently send sensitive data to external services.
- Generate narration per demonstration beat, measure actual audio duration, and
  synchronize the recording timeline to each segment.

Write narration so it sounds like a real engineer walking a teammate through a
screen share:

- Use natural conversational phrasing and everyday contractions (`here's`,
  `we're`, `let's`, `doesn't`, `it's`).
- Vary sentence length and connect beats naturally (`First, let's...`,
  `You can see...`, `Next, let's check...`, `Clicking the row opens...`).
- Avoid stiff, repetitive boilerplate (`"We are verifying X. All acceptance
  criteria are verified."`).
- Refer to controls and screens in plain English rather than reading raw file
  paths, `snake_case` identifiers, or internal test IDs aloud.
- Normalize technical acronyms and product names in spoken synthesis when
  needed while keeping on-screen captions spelled normally.

Narration must explain:

- What was broken or missing (respecting public-repository security disclosure
  rules where applicable).
- What changed and why it was necessary.
- How the new behavior works and what the user is doing.
- What the application does in response.
- Which acceptance criteria are demonstrated.
- Relevant edge cases, limitations, or outstanding concerns.

Describe only observed, verified behavior. Never claim an outcome succeeded
unless verified. Do not add music, promotional language, generic intros, or
decorative filler.

## 10. Audio and video synchronization

Narration, recorded actions, visual annotations, cursor movement, and captions
must share one synchronized timeline:

- Measure each audio clip before advancing past its beat.
- Ensure narration describes the currently visible screen and active highlight.
- Ensure captions match the spoken narration verbatim.
- Ensure audio is intelligible, free of clipping, and never truncated or
  overlapping.
- Leave sufficient reading time without unintended dead air.
- Preserve separate raw footage, audio/transcript, caption files, and metadata.

## 11. Recording specifications

Default engineering verification output:

- Container: MP4 (`+faststart`)
- Video codec: H.264 (`libx264`), pixel format `yuv420p`
- Audio codec: AAC (`aac`, 48 kHz, stereo)
- Resolution: 1920 x 1080 (16:9)
- Frame rate: 30 fps
- Captions: legible burned-in subtitles plus `.srt` and `.vtt` tracks
- Background music: none
- Target duration: 30 to 120 seconds for straightforward changes; split larger
  changes into multiple focused recordings rather than rushing or truncating
  verification

Keep engineering verification profiles separate from silent or marketing video
profiles.

## 12. Backend and infrastructure implementations

Video evidence applies to backend, API, database, worker, CLI, infrastructure,
and developer-tooling changes too. Record observable behavior through:

- Terminal sessions executing real commands and test suites.
- Real API requests and responses against the isolated local stack.
- Database queries and state assertions.
- Worker or event processing and observability outputs.
- Error handling, validation rejection, and recovery behavior.

Narrate what is verified, highlight relevant outputs, and redact all credentials
and sensitive values.

For genuinely non-demonstrable changes (for example pure prose edits or
mechanical lockfile bumps with no runtime or CLI behavior change), document an
explicit non-applicable justification and provide equivalent verification
artifacts (lint, typecheck, build/test outputs). Never silently skip
verification.

## 13. Evidence integrity

Associate every recording with a structured manifest containing:

- Repository name and branch name.
- Exact commit SHA.
- Pull request number (once assigned).
- Capture timestamp (ISO 8601 UTC).
- Application surface and routes or endpoints.
- Test environment (stack mode, seed, TTS provider).
- Acceptance criteria with verified pass/fail status.
- Automated verification commands and assertion results.
- Consolidated independent review summary.
- Known limitations.

Preserve original footage (`raw.mp4`), final narrated video (`video.mp4`),
transcript (`transcript.txt`), captions (`captions.srt`, `captions.vtt`),
annotation/narration timeline (`narration.json`), manifest (`evidence.json`),
and Playwright trace (`trace.zip`).

Never expose credentials, authentication tokens, real financial data, or real
customer data. Never commit binary recording artifacts to the repository. Never
reuse an earlier commit's recording after code or behavior changes.

## 14. Review the recording before delivery

Inspect the generated recording before presenting it:

- Run `ffprobe` to verify MP4 container, H.264 video, AAC audio, 1920x1080
  resolution, 30 fps, non-zero duration, and non-silent audio stream.
- Extract and inspect representative frames across demonstration beats to verify
  text legibility, bounding boxes, restrained zoom, and caption placement.
- Verify no credentials, secrets, or sensitive data appear in frames, captions,
  transcript, or metadata.
- Verify commit SHA matches `HEAD` and no unexplained errors appear.

If inspection fails, fix the recording or implementation and regenerate. Never
present failed, silent, incomplete, or fabricated recordings as completed
evidence.

## 15. Deliver evidence

Deliver the actual playable MP4 video and structured evidence summary:

- Attach the playable MP4 directly to the pull request using the repository's
  sanctioned attachment workflow (for example `gh --attach` via `pnpm share`),
  never an external image/video host and never committed into git.
- Provide the playable attachment or artifact link in the active review thread
  so the reviewer can watch and annotate asynchronously.
- Include the consolidated independent engineering review report and automated
  verification results alongside the video.
- If delivery fails, report the exact blocker and keep the pull request in
  draft.

## 16. Pull request evidence summary

Include the following structured summary in every applicable pull request
description (and update comments for follow-up commits):

```markdown
### Narrated verification
Recording: [Playable demonstration attached]
Commit: `<exact verified commit SHA>`

### Demonstrated behavior
| Acceptance criterion | Timestamp | Verification |
| --- | --- | --- |
| Criterion description | 00:00 | Passed |

### Automated checks
- `<command>`: passed/failed summary

### Independent engineering review
- Reviewers dispatched, severity counts, remediations verified, recommendation

### Known limitations
- Explicitly list unverified behavior, environment bounds, or remaining concerns
```

Keep the summary concise and factual. Include the machine-readable evidence
metadata block required by the repository's `pr-video-evidence` CI check.

## 17. Visual review feedback loop

When the reviewer annotates video frames or submits review comments:

1. Inspect every marked frame, timestamp, and associated comment.
2. Retrieve the corresponding recording and commit context.
3. Locate the affected implementation.
4. Convert the feedback into concrete acceptance criteria.
5. Implement the corrections and add or update regression tests.
6. Repeat independent engineering review (core and applicable specialists) and
   all automated verification.
7. Generate a fresh narrated recording against the new commit SHA.
8. Attach the updated recording to the same thread and pull request.
9. Explicitly list which review comments were addressed and which remain
   outstanding.

Preserve earlier recordings as historical evidence. Never reuse a recording from
an earlier commit to represent corrected behavior. Repeat until approved. Never
merge without explicit authorization.

## 18. Repository integration

Follow the repository's adaptation in `.agents/skills/pr-video-evidence/SKILL.md`
to reuse existing recording scripts, seeded local stacks, verification commands,
and CI checks. Never introduce a second incompatible recording pipeline when an
existing harness can be extended.

## 19. Failure handling

If any mandatory verification step fails:

- Investigate the root cause, fix it where appropriate, rerun verification, and
  regenerate evidence.
- If blocked, report the exact blocker, commands attempted, relevant error
  output, what remains unverified, and the action required to proceed.
- Keep the pull request in draft. Never bypass verification or fabricate
  evidence.

## 20. Definition of done

An implementation is ready for review only when:

- [ ] Original acceptance criteria are addressed.
- [ ] Core and applicable specialist independent reviews completed and all P0/P1
      findings independently verified as resolved.
- [ ] Applicable automated tests, lint, formatting, and typechecks pass.
- [ ] Actual running implementation behavior has been verified.
- [ ] Relevant error states and edge cases have been examined.
- [ ] Narrated recording has been generated (1920x1080, 30 fps, H.264 + AAC).
- [ ] Visual annotations, cursor/click indicators, and captions are accurate and
      synchronized.
- [ ] Recording passed `ffprobe` and frame quality inspection.
- [ ] Evidence manifest corresponds to the exact current commit SHA.
- [ ] Playable recording and review report are delivered to the thread and PR.
- [ ] Pull request evidence summary and CI metadata block are updated.
- [ ] Known limitations are explicitly documented.
- [ ] No credentials, secrets, or real customer data are exposed, and no binary
      recordings are committed.

For genuinely non-demonstrable changes, document the explicit justification and
equivalent verification evidence instead of silently skipping. Never merge a
pull request without explicit human authorization.
