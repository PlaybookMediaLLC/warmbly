---
name: pr-video-evidence
description: >
  Warmbly repository integration for the mandatory pr-video-evidence workflow.
  Extends the existing qa/ Playwright proof harness with Kokoro local TTS
  narration, visual bounding boxes, restrained zoom, captions, backend terminal
  recording, independent review roles, and the pr-video-evidence GitHub Actions
  check.
---

# Warmbly Integration for `pr-video-evidence`

This file adapts the canonical reusable skill at
[`skills/pr-video-evidence/SKILL.md`](../../../skills/pr-video-evidence/SKILL.md)
to Warmbly's existing `qa/` proof harness, verification rules, security
invariants, and CI checks. Follow the canonical skill for all universal rules;
use this file for Warmbly-specific commands, reviewers, and guardrails.

## 1. Existing infrastructure reused (no duplicate pipeline)

Warmbly's video evidence pipeline extends `qa/` directly rather than adding a
second recording system:

- `qa/scripts/stack.sh`: isolated per-worktree Warmbly stack (`lite`, `full`,
  `sandbox`) with its own Postgres database (`warmbly_qa_<worktree>`), Redis,
  NATS, and Mailpit.
- `qa/lib/proof.ts`: Playwright fixture (`test`, `expect`, `Proof`) providing
  `proof.chapter`, `proof.shot`, `proof.dwell`, plus narrated verification
  helpers `proof.narrate`, `proof.highlight`, `proof.clearHighlight`,
  `proof.zoom`, `proof.resetZoom`, and `proof.criterion`.
- `qa/lib/tts.ts` and `qa/scripts/kokoro_tts.py`: local Kokoro neural TTS
  (`kokoro-onnx`, default `af_heart` at calm `0.98` speed, natural sentence and
  clause pauses, spoken-only engineering pronunciation fixes, optional voice
  blending, content-addressed cache under `qa/.artifacts/tts-cache/`), optional
  explicit cloud neural fallback (`openai` or `elevenlabs` via
  `QA_TTS_ALLOW_CLOUD=1`), and local `espeak-ng` fallback for offline debugging
  only (rejected by `publish.ts` and `pr-video-evidence` CI).
- `qa/lib/recorder.ts` and `qa/lib/global-teardown.ts`: 1920x1080 @ 30 fps
  screencast capture, raw footage preservation (`raw.mp4`), non-invasive FFmpeg
  `zoompan` camera zoom, two-pass linear `-16 LUFS` voice mastering into 160k
  48 kHz stereo AAC, native 1920x1080 `.ass` burned-in captions, `.srt`/`.vtt`
  subtitles, transcript (`transcript.txt`), and `ffprobe` validation.
- `qa/lib/evidence.ts`: structured `evidence.json` manifest, `ffprobe` codec
  validator, and secret/credential scanner.
- `qa/scripts/video-evidence.ts`: unified `pnpm video-evidence` CLI supporting
  `web`, `admin`, `site`, and `backend` surfaces, plus explicit
  `--not-applicable` declarations.
- `qa/scripts/record-backend-evidence.ts`: narrated 1920x1080 terminal and API
  evidence recorder for backend, worker, CLI, database, and infrastructure PRs.
- `qa/scripts/publish.ts`: attaches playable MP4s and stills to GitHub PRs via
  `gh --attach`, writes the structured PR evidence summary and machine-readable
  `<!-- warmbly-video-evidence:meta ... -->` block, and posts before/after
  update comments on follow-up commits.
- `.github/workflows/pr-video-evidence.yml` and
  `.github/scripts/validate-pr-evidence.mjs`: GitHub Actions verification check
  named `pr-video-evidence`.

Existing silent `pnpm proof <filter>` flows continue to work unchanged. All PR
verification recordings use the narrated `pnpm video-evidence` profile.

## 2. Warmbly verification commands

Run every check applicable to the trees touched (see root `AGENTS.md`):

- Go (`cmd/`, `internal/`): `make fmt`, `gofmt -l ./...` (must print nothing),
  `make lint` (includes `make check-migrations`), and targeted `go test` for
  affected packages.
- Frontend (`web/`, `admin/`, `site/`, `forms/`, `portal/`, `docs/`):
  `pnpm typecheck` and `pnpm lint` in each touched tree (in `docs/`:
  `pnpm types:check` and `pnpm lint`).
- QA harness (`qa/`): `pnpm typecheck` and `pnpm exec playwright test --list`.
- Installers: `make installer-check` (`site/public/install.sh`) and
  `make cli-check` (`site/public/cli.sh`, `cli.ps1`).
- CI validator scripts: `node --test .github/scripts/validate-pr-evidence.test.mjs`.

## 3. Warmbly independent engineering review team

Dispatch independent read-only review subagents in parallel after
implementation and initial automated verification. Never act as the sole
reviewer of your own changes, and never let review-only subagents recursively
run this skill.

### Mandatory core reviewers (every substantive PR)

1. **Code & Architecture Critic**: inspects correctness, edge cases,
   concurrency, error handling, rolling deployment and rollback compatibility,
   self-host compatibility, and unnecessary complexity.
2. **Diff & Verification Reviewer**: inspects requirements and acceptance
   criteria coverage, callers and impact radius, test quality, migration
   numbering, `internal/app/orgtransfer/spec.go` registration for any new
   org-scoped table, and `docs/` synchronization.
3. **Security & Compliance Reviewer**: inspects Warmbly's ADA CASA v2.1.1 /
   OWASP ASVS invariants in `AGENTS.md`, tenant isolation (`organization_id`),
   admin MFA and permission gates, encryption key domains, secret hygiene, and
   public-repository disclosure rules (describe invariants, never exploit gaps).

### Applicable domain specialists (dispatch whenever touched)

- **Frontend / UI Specialist**: `web/`, `admin/`, `forms/`, `portal/`, `site/`.
- **Go Backend & API Specialist**: `cmd/backend`, `internal/app/`, public REST
  endpoints, auth, permissions, error codes, billing/entitlements.
- **Worker & Deliverability Specialist**: `cmd/worker`, `cmd/consumer`,
  `internal/tasks/`, warmup wording rules, mailbox provider limits, Kafka/NATS
  event codec compatibility.
- **Database & Migration Specialist**: `internal/database/migrations/`, lock
  duration, expand-and-contract safety, backfill safety.
- **Self-Host & Installer Specialist**: `site/public/install.sh`,
  `site/public/cli.sh`, `docker-compose*.yml`, `deploy/`.
- **DevX & QA Harness Specialist**: `qa/`, `.github/workflows/`,
  `.github/scripts/`, `skills/`.

Save the consolidated review report as JSON (for example
`qa/.artifacts/review-report.json`) and pass it via `--review-file` so it is
embedded in `evidence.json` and summarized on the PR.

## 4. Recording narrated evidence in Warmbly

### One-time machine setup

```bash
make infra
cd qa && pnpm bootstrap
pip install kokoro-onnx soundfile
python3 scripts/kokoro_tts.py --download-models
pnpm check
```

### UI changes (`web`, `admin`, `site`)

1. Start this worktree's isolated stack in the smallest mode required (`lite`,
   `full`, or `sandbox`):

   ```bash
   cd qa
   pnpm stack up lite
   ```

2. Write or update a narrated flow in `qa/flows/<area>.flow.ts` using
   `proof.narrate()`, `proof.highlight()`, `proof.zoom()`, `proof.criterion()`,
   and `proof.shot()`.
3. Record narrated evidence:

   ```bash
   cd qa
   pnpm video-evidence --surface web --filter <flow-filter> \
     --review-file .artifacts/review-report.json
   ```

   For `admin/` changes, start `admin/` against the worktree stack API and pass
   `QA_WEB_URL=http://localhost:5174 --surface admin`. For `site/` changes, pass
   `QA_WEB_URL=http://127.0.0.1:<port> --surface site`.
4. Follow-up recordings after code changes or PR review feedback use `--fresh`
   so the seeded database starts cleanly:

   ```bash
   cd qa
   pnpm video-evidence --surface web --filter <flow-filter> --fresh \
     --review-file .artifacts/review-report.json
   ```

### Backend, worker, CLI, database, or infrastructure changes (`backend`)

Create a scenario JSON (kept under `qa/.artifacts/` or passed via `--scenario`)
listing the real verification steps (commands, API calls, DB assertions,
expected outputs, acceptance criteria, and factual narration), then run:

```bash
cd qa
pnpm video-evidence --surface backend --scenario .artifacts/backend-scenario.json \
  --review-file .artifacts/review-report.json
```

### Genuinely non-demonstrable changes

Never silently skip verification. Record an explicit non-applicable manifest
with equivalent verification outputs:

```bash
cd qa
pnpm video-evidence --not-applicable "<clear factual reason>" \
  --verification-cmd "pnpm --dir docs types:check && pnpm --dir docs lint" \
  --review-file .artifacts/review-report.json
```

## 5. Inspect, publish, and clean up

1. Inspect `qa/.artifacts/run/<slug>/evidence.json`, `video.mp4` (`ffprobe`
   checks run automatically during `pnpm video-evidence`), and sample keyframes.
2. Push your branch and open (or update) the pull request. Keep it in **draft**
   until all checks, independent review, and narrated evidence pass.
3. Publish to the PR with `gh --attach`:

   ```bash
   cd qa
   pnpm share
   ```

   For follow-up feedback rounds, include `--feedback-file .artifacts/feedback.json`
   so addressed and outstanding review comments are listed explicitly.
4. Stop the local stack to free machine memory:

   ```bash
   cd qa
   pnpm stack down
   ```

## 6. Warmbly safety and resource rules

- **Public repository**: everything attached to a PR is public. Only record
  against `localhost` / `127.0.0.1` with synthetic seed data. Never record
  production, staging, real mailboxes, real Stripe live keys, or customer data.
- **No binary commits**: all recordings, raw footage, traces, captions, and TTS
  caches stay under ignored `qa/.artifacts/`. The `pr-video-evidence` check
  rejects binary video/audio files committed in PR diffs.
- **Machine-wide recording lock**: record from the main agent only, never from
  fanned-out subagents.
- **Public-repo disclosure invariant**: in narration, captions, PR text, and
  `review-report.json` (`remediationsVerified` and `notes`) for security fixes,
  state the invariant enforced rather than describing an unpatched exploit path.
- **No silent merge**: never merge a pull request without explicit human
  authorization, and never mark an incomplete or unverified PR ready for review.
