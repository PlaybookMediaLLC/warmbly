import test from "node:test";
import assert from "node:assert/strict";
import { validatePrEvidence } from "./validate-pr-evidence.mjs";

const HEAD_SHA = "1111111111111111111111111111111111111111";
const OLD_SHA = "0000000000000000000000000000000000000000";

function makeValidMeta(overrides = {}) {
  return {
    schemaVersion: 1,
    repository: "PlaybookMediaLLC/warmbly",
    branch: "feat/example",
    commitSha: HEAD_SHA,
    capturedAt: "2026-11-28T09:10:00.000Z",
    surface: "web",
    routes: ["/app/contacts"],
    environment: { mode: "lite", webURL: "http://localhost:15280", seed: "rich", ttsProvider: "kokoro" },
    acceptanceCriteria: [{ id: "search", description: "Search filters contacts", verified: true, timestampSec: 4.2 }],
    verification: {
      passed: true,
      checks: [{ command: "pnpm --dir qa typecheck", passed: true, summary: "passed" }],
    },
    review: {
      completed: true,
      reviewers: ["Code & Architecture Critic", "Diff & Verification Reviewer", "Security & Compliance Reviewer"],
      findings: { p0: 0, p1: 0, p2: 0, p3: 1 },
      remediationsVerified: [],
      blockingIssuesRemaining: 0,
      recommendation: "ready",
    },
    videos: [
      {
        slug: "contacts-narrated",
        title: "Contacts narrated walkthrough",
        width: 1920,
        height: 1080,
        fps: 30,
        durationSec: 38.5,
        videoCodec: "h264",
        pixFmt: "yuv420p",
        audioCodec: "aac",
        narrated: true,
        captions: true,
        ttsProvider: "kokoro",
      },
    ],
    limitations: ["Recorded against local seeded stack."],
    ...overrides,
  };
}

function wrapBody(meta, { includeVideo = true, includePng = false, extraText = "" } = {}) {
  const png = includePng ? "\n![Still](https://github.com/user-attachments/assets/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa)\n" : "";
  const video = includeVideo ? "\nhttps://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc\n" : "\n";
  const payload = JSON.stringify(meta).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `## Proof${png}${video}${extraText}\n<!-- warmbly-video-evidence:meta ${payload} -->\n`;
}

test("accepts valid narrated UI video evidence in PR body", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: wrapBody(makeValidMeta(), { includePng: true }),
    changedFiles: ["web/src/routes/contacts.tsx", "qa/flows/contacts-narrated.flow.ts"],
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
  assert.equal(res.source, "pr-body");
});

test("uses latest trusted update comment when follow-up commit refreshes evidence", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: wrapBody(makeValidMeta({ commitSha: OLD_SHA, capturedAt: "2026-11-28T09:00:00.000Z" })),
    comments: [
      {
        id: 99,
        author: "octocat",
        authorAssociation: "CONTRIBUTOR",
        body: wrapBody(makeValidMeta({ commitSha: HEAD_SHA, capturedAt: "2026-11-28T09:15:00.000Z" })),
      },
    ],
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
  assert.equal(res.source, "comment-99");
});

test("ignores untrusted external commenter spoofing or poisoning metadata", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: wrapBody(makeValidMeta({ commitSha: HEAD_SHA, capturedAt: "2026-11-28T09:10:00.000Z" })),
    comments: [
      {
        id: 500,
        author: "random-external-user",
        authorAssociation: "NONE",
        body: "<!-- warmbly-video-evidence:meta {broken json -->",
      },
    ],
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
  assert.equal(res.source, "pr-body");
});

test("prefers newer --replace-body PR description over older follow-up comment", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: wrapBody(makeValidMeta({ commitSha: HEAD_SHA, capturedAt: "2026-11-28T10:00:00.000Z" })),
    comments: [
      {
        id: 50,
        author: "octocat",
        authorAssociation: "MEMBER",
        body: wrapBody(makeValidMeta({ commitSha: OLD_SHA, capturedAt: "2026-11-28T09:05:00.000Z" })),
      },
    ],
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
  assert.equal(res.source, "pr-body");
});

test("handles escaped --> arrows inside check summaries without breaking HTML comment parsing", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        verification: {
          passed: true,
          checks: [{ command: "node --test", passed: true, summary: "state: old --> new passed" }],
        },
      }),
    ),
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
});

test("accepts valid backend narrated terminal evidence", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta({ surface: "backend", routes: ["backend://terminal"] })),
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
});

test("accepts explicit non-applicable declaration with passing equivalent checks", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        surface: "not-applicable",
        routes: [],
        videos: [],
        notApplicable: {
          reason: "Documentation-only wording change in MDX with no runtime UI or backend behavior change.",
          equivalentVerification: [{ command: "pnpm --dir docs types:check", passed: true, summary: "passed" }],
        },
      }),
      { includeVideo: false },
    ),
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
});

test("rejects missing evidence metadata", () => {
  const res = validatePrEvidence({ headSha: HEAD_SHA, prBody: "Just a PR description" });
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /Missing narrated video evidence metadata/);
});

test("rejects stale evidence from an earlier commit SHA", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta({ commitSha: OLD_SHA })),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /stale/.test(e)));
});

test("rejects PNG-only or bare .mp4 prose without a playable GitHub video attachment", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta(), {
      includeVideo: false,
      includePng: true,
      extraText: "Mentioning demo.mp4 in text without attaching a video.",
    }),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /No playable GitHub video attachment link/.test(e)));
});

test("rejects silent, wrong-pixFmt, or wrong-resolution video", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        videos: [
          {
            slug: "bad",
            title: "Bad video",
            width: 1280,
            height: 720,
            fps: 15,
            durationSec: 10,
            videoCodec: "vp8",
            pixFmt: "yuv444p",
            narrated: false,
            captions: false,
          },
        ],
      }),
    ),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.length >= 5);
});

test("rejects review with non-ready recommendation or negative/nonzero blocking issues", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        review: {
          completed: true,
          reviewers: ["Code & Architecture Critic"],
          findings: { p0: 0, p1: 0, p2: 0, p3: 0 },
          remediationsVerified: [],
          blockingIssuesRemaining: -1,
          recommendation: "changes_requested",
        },
      }),
    ),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /blockingIssuesRemaining/.test(e)));
  assert.ok(res.errors.some((e) => /recommendation must be `ready`/.test(e)));
});

test("rejects non-applicable property on a UI surface", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        surface: "web",
        notApplicable: {
          reason: "Trying to bypass UI video requirement.",
          equivalentVerification: [{ command: "true", passed: true, summary: "ok" }],
        },
      }),
      { includeVideo: false },
    ),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /notApplicable.*only be set/.test(e)));
});

test("rejects non-local recording webURL", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta({ environment: { mode: "external", webURL: "https://app.warmbly.com" } })),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /must point to localhost/.test(e)));
});

test("rejects committed binary media, onnx models, pyc bytecode, traces, and qa/.artifacts", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta()),
    changedFiles: ["qa/demo.mp4", "qa/scripts/__pycache__/kokoro_tts.cpython-312.pyc", "qa/.artifacts/run/run.json"],
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /Disallowed binary or local QA artifact files/.test(e)));
});

test("rejects leaked credentials in PR body prose as well as metadata", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(makeValidMeta(), {
      extraText: "Debug note: postgres://admin:supersecret@db.internal:5432/prod",
    }),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /Possible secret detected/.test(e)));
});

test("allows a newer valid trusted comment to recover from an earlier malformed metadata block", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: "<!-- warmbly-video-evidence:meta {broken json -->",
    comments: [
      {
        id: 200,
        author: "octocat",
        authorAssociation: "MEMBER",
        body: wrapBody(makeValidMeta({ commitSha: HEAD_SHA, capturedAt: "2026-11-28T10:30:00.000Z" })),
      },
    ],
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
  assert.equal(res.source, "comment-200");
});

test("still rejects when the newest trusted comment has malformed metadata", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prAuthor: "octocat",
    prBody: wrapBody(makeValidMeta({ commitSha: HEAD_SHA })),
    comments: [
      {
        id: 201,
        author: "octocat",
        authorAssociation: "MEMBER",
        body: "<!-- warmbly-video-evidence:meta {broken json -->",
      },
    ],
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /invalid/.test(e)));
});

test("rejects robotic, case-variant, alias, or omitted TTS providers", () => {
  for (const badTts of ["espeak", "ESPEAK", "espeak-ng", "", undefined]) {
    const res = validatePrEvidence({
      headSha: HEAD_SHA,
      prBody: wrapBody(
        makeValidMeta({
          environment: { mode: "lite", webURL: "http://localhost:15280", seed: "rich", ttsProvider: "kokoro" },
          videos: [
            {
              slug: "bad-tts",
              title: "Bad TTS clip",
              width: 1920,
              height: 1080,
              fps: 30,
              durationSec: 32,
              videoCodec: "h264",
              pixFmt: "yuv420p",
              audioCodec: "aac",
              narrated: true,
              captions: true,
              ttsProvider: badTts,
            },
          ],
        }),
      ),
    });
    assert.equal(res.ok, false, `expected failure for ttsProvider=${String(badTts)}`);
    assert.ok(res.errors.some((e) => /approved natural neural TTS provider/.test(e)));
  }
});

test("rejects unapproved environment.ttsProvider even when video lists kokoro", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        environment: { mode: "lite", webURL: "http://localhost:15280", seed: "rich", ttsProvider: "espeak" },
      }),
    ),
  });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /Environment TTS provider/.test(e)));
});

test("accepts explicitly approved cloud neural TTS providers such as openai", () => {
  const res = validatePrEvidence({
    headSha: HEAD_SHA,
    prBody: wrapBody(
      makeValidMeta({
        environment: { mode: "lite", webURL: "http://localhost:15280", seed: "rich", ttsProvider: "openai" },
        videos: [
          {
            slug: "cloud-neural",
            title: "Cloud neural clip",
            width: 1920,
            height: 1080,
            fps: 30,
            durationSec: 35,
            videoCodec: "h264",
            pixFmt: "yuv420p",
            audioCodec: "aac",
            narrated: true,
            captions: true,
            ttsProvider: "openai",
          },
        ],
      }),
    ),
  });
  assert.equal(res.ok, true, res.errors.join("\n"));
});
