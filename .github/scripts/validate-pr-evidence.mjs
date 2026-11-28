// Validates PR narrated video evidence metadata, playable GitHub video attachment availability,
// commit freshness, trusted authorship, independent engineering review completion, verification status,
// localhost-only capture, secret hygiene, and binary artifact hygiene.
// Used by the `pr-video-evidence` GitHub Actions check.

const META_RE = /<!--\s*warmbly-video-evidence:meta\s+([\s\S]*?)\s*-->/g;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\([^)]*\)/g;
const GITHUB_VIDEO_ATTACHMENT_RE =
  /https:\/\/github\.com\/user-attachments\/assets\/[A-Za-z0-9-]+|https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/assets\/[^\s)]+|<video\b[^>]*\bsrc=["']https:\/\/github\.com\/[^"']+["']/i;
const DISALLOWED_COMMITTED_FILE_RE =
  /(?:\.(?:mp4|mov|webm|mkv|avi|wav|mp3|m4a|onnx|py[cod])$|^qa\/\.artifacts\/|^qa\/.*\/trace\.zip$)/i;
const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const ALLOWED_TTS_PROVIDERS = new Set(["kokoro", "openai", "elevenlabs"]);

const SECRET_PATTERNS = [
  ["Stripe live secret key", /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{16,}\b/],
  ["GitHub personal access token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ["AWS access key ID", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/],
  ["ElevenLabs API key", /\bsk_[a-f0-9]{32,}\b/],
  ["Private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["JWT bearer token", /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/],
  ["Authorization header credential", /\bAuthorization:\s*(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/i],
  ["Database or URL embedded credential", /\b(?:postgres|postgresql|redis|amqp|https?):\/\/[^/\s:@]+:[^/\s@]+@/i],
  ["Warmbly API key", /\bwmb_(?:live|test)_[A-Za-z0-9]{20,}\b/],
  ["Warmbly OAuth token", /\bwmat_[A-Za-z0-9_-]{20,}\b/],
];

function isTrustedComment(comment, prAuthor) {
  if (!comment.author && !comment.authorAssociation) return true;
  if (prAuthor && comment.author && comment.author.toLowerCase() === prAuthor.toLowerCase()) return true;
  if (comment.authorAssociation && TRUSTED_ASSOCIATIONS.has(String(comment.authorAssociation).toUpperCase())) return true;
  return false;
}

function isLocalUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

function hasPlayableVideoAttachment(markdownText) {
  // Strip HTML comments (including metadata JSON) and inline Markdown image stills so PNGs or prose never satisfy video checks.
  const stripped = (markdownText || "").replace(HTML_COMMENT_RE, "").replace(MARKDOWN_IMAGE_RE, "");
  return GITHUB_VIDEO_ATTACHMENT_RE.test(stripped);
}

/**
 * Extracts structured evidence metadata blocks from the PR body and trusted PR comments.
 */
export function extractEvidenceEntries(prBody, comments = [], prAuthor = undefined) {
  const sources = [
    { source: "pr-body", order: 0, text: prBody || "" },
    ...comments
      .filter((c) => isTrustedComment(c, prAuthor))
      .map((c, idx) => ({ source: `comment-${c.id ?? idx + 1}`, order: idx + 1, text: c.body || "" })),
  ];
  const entries = [];
  for (const { source, order, text } of sources) {
    META_RE.lastIndex = 0;
    let match;
    while ((match = META_RE.exec(text)) !== null) {
      try {
        const meta = JSON.parse(match[1]);
        const capturedTs = typeof meta?.capturedAt === "string" ? Date.parse(meta.capturedAt) : NaN;
        entries.push({ source, order, text, raw: match[1], meta, capturedTs: Number.isFinite(capturedTs) ? capturedTs : -1 });
      } catch (err) {
        entries.push({ source, order, text, raw: match[1], parseError: String(err), capturedTs: -1 });
      }
    }
  }
  return entries;
}

function selectLatestEntry(entries) {
  const valid = entries.filter((e) => !e.parseError);
  if (valid.length === 0) return entries[entries.length - 1];
  let latestValid = valid[0];
  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i];
    if (cur.capturedTs > latestValid.capturedTs || (cur.capturedTs === latestValid.capturedTs && cur.order >= latestValid.order)) {
      latestValid = cur;
    }
  }
  const newerBroken = entries.filter((e) => e.parseError && e.order > latestValid.order);
  return newerBroken.length > 0 ? newerBroken[newerBroken.length - 1] : latestValid;
}

/**
 * Validates pull request video evidence against Warmbly's mandatory PR verification policy.
 */
export function validatePrEvidence({ headSha, prBody, comments = [], changedFiles = [], prAuthor = undefined }) {
  const errors = [];
  const warnings = [];

  // 1. Refuse binary video/audio artifacts, model binaries, bytecode, traces, or qa/.artifacts committed into the repo.
  const disallowedFiles = changedFiles.filter((f) => DISALLOWED_COMMITTED_FILE_RE.test(f));
  if (disallowedFiles.length > 0) {
    errors.push(
      `Disallowed binary or local QA artifact files must never be committed to the repository: ${disallowedFiles.join(", ")}. Keep recordings under ignored qa/.artifacts/ and attach via gh --attach.`,
    );
  }

  // 2. Locate the latest structured evidence metadata block from the PR body or trusted PR comments.
  const entries = extractEvidenceEntries(prBody, comments, prAuthor);
  if (entries.length === 0) {
    errors.push(
      "Missing narrated video evidence metadata (`<!-- warmbly-video-evidence:meta {...} -->`). Run `pnpm video-evidence` and `pnpm share` in `qa/`.",
    );
    return { ok: false, errors, warnings, meta: null };
  }

  const latest = selectLatestEntry(entries);
  if (latest.parseError) {
    errors.push(`Evidence metadata JSON in ${latest.source} is invalid: ${latest.parseError}`);
    return { ok: false, errors, warnings, meta: null };
  }

  const meta = latest.meta;

  // 3. Scan full PR body and latest evidence text for leaked credentials or tokens.
  const scannedCorpus = [
    { label: latest.source, content: latest.text },
    ...(latest.source !== "pr-body" ? [{ label: "pr-body", content: prBody || "" }] : []),
  ];
  for (const { label, content } of scannedCorpus) {
    for (const [secretLabel, re] of SECRET_PATTERNS) {
      if (re.test(content)) {
        errors.push(`Possible secret detected in ${label}: ${secretLabel}`);
      }
    }
  }

  // 4. Required core metadata fields.
  for (const field of ["repository", "branch", "commitSha", "capturedAt", "surface"]) {
    if (!meta[field] || typeof meta[field] !== "string") {
      errors.push(`Missing required evidence metadata field: \`${field}\`.`);
    }
  }
  if (!meta.environment || typeof meta.environment !== "object" || !meta.environment.mode) {
    errors.push("Missing required `environment.mode` metadata.");
  } else if (meta.environment.webURL && !isLocalUrl(meta.environment.webURL)) {
    errors.push(
      `Evidence environment \`webURL\` (${meta.environment.webURL}) must point to localhost/127.0.0.1; recordings must never target non-local environments.`,
    );
  }

  // 5. Commit freshness: never allow stale evidence from an earlier commit.
  if (meta.commitSha && headSha && meta.commitSha.toLowerCase() !== headSha.toLowerCase()) {
    errors.push(
      `Evidence commit SHA \`${meta.commitSha.slice(0, 9)}\` is stale; PR head is \`${headSha.slice(0, 9)}\`. Re-record and publish against HEAD.`,
    );
  }

  // 6. Acceptance criteria & automated verification results.
  if (!Array.isArray(meta.acceptanceCriteria) || meta.acceptanceCriteria.length === 0) {
    errors.push("Evidence metadata must list at least one demonstrated acceptance criterion.");
  } else {
    const failedCriteria = meta.acceptanceCriteria.filter((c) => !c.verified);
    if (failedCriteria.length > 0) {
      errors.push(
        `Unverified acceptance criteria: ${failedCriteria.map((c) => c.id || c.description).join(", ")}.`,
      );
    }
  }

  if (!meta.verification || meta.verification.passed !== true) {
    errors.push("Automated verification results must be recorded with `verification.passed: true`.");
  } else if (!Array.isArray(meta.verification.checks) || meta.verification.checks.length === 0) {
    errors.push("`verification.checks` must list at least one executed check command.");
  } else if (meta.verification.checks.some((c) => c.passed !== true)) {
    errors.push("One or more recorded verification checks failed.");
  }

  // 7. Independent engineering review gate.
  if (!meta.review || meta.review.completed !== true) {
    errors.push("Independent engineering review must be completed and recorded (`review.completed: true`).");
  } else {
    if (
      !Array.isArray(meta.review.reviewers) ||
      meta.review.reviewers.length === 0 ||
      meta.review.reviewers.some((r) => typeof r !== "string" || !r.trim())
    ) {
      errors.push("`review.reviewers` must list the independent reviewers dispatched.");
    }
    if (!Number.isInteger(meta.review.blockingIssuesRemaining) || meta.review.blockingIssuesRemaining !== 0) {
      errors.push(
        `Independent review must have \`blockingIssuesRemaining: 0\` (got ${String(meta.review.blockingIssuesRemaining)}).`,
      );
    }
    if (meta.review.recommendation !== "ready") {
      errors.push(
        `Independent review recommendation must be \`ready\` (got \`${String(meta.review.recommendation)}\`).`,
      );
    }
  }

  // 8. Video evidence availability OR explicit non-applicable justification.
  if (meta.surface === "not-applicable") {
    const reason = meta.notApplicable?.reason ?? "";
    const equiv = meta.notApplicable?.equivalentVerification ?? [];
    if (typeof reason !== "string" || reason.trim().length < 20) {
      errors.push("Non-applicable declaration requires `notApplicable.reason` of at least 20 characters.");
    }
    if (!Array.isArray(equiv) || equiv.length === 0 || equiv.some((c) => c.passed !== true)) {
      errors.push("Non-applicable declaration requires passing `notApplicable.equivalentVerification` checks.");
    }
  } else {
    if (meta.notApplicable) {
      errors.push(`\`notApplicable\` may only be set when \`surface\` is \`not-applicable\` (got \`${meta.surface}\`).`);
    }
    if (meta.environment?.ttsProvider !== undefined) {
      const envTts = typeof meta.environment.ttsProvider === "string" ? meta.environment.ttsProvider.trim().toLowerCase() : "";
      if (!ALLOWED_TTS_PROVIDERS.has(envTts)) {
        errors.push(
          `Environment TTS provider "${String(meta.environment.ttsProvider)}" is not an approved neural TTS provider (allowed: kokoro, openai, elevenlabs).`,
        );
      }
    }
    if (!Array.isArray(meta.videos) || meta.videos.length === 0) {
      errors.push("At least one narrated video recording must be listed in `videos`.");
    } else {
      for (const v of meta.videos) {
        if (v.videoCodec !== "h264") errors.push(`Video "${v.slug}" must use h264 codec (got "${v.videoCodec}").`);
        if (v.pixFmt !== "yuv420p") errors.push(`Video "${v.slug}" must use yuv420p pixel format (got "${v.pixFmt}").`);
        if (v.audioCodec !== "aac" || v.narrated !== true) {
          errors.push(`Video "${v.slug}" must include synchronized AAC narration.`);
        }
        const videoTts = typeof v.ttsProvider === "string" ? v.ttsProvider.trim().toLowerCase() : "";
        if (!ALLOWED_TTS_PROVIDERS.has(videoTts)) {
          errors.push(
            `Video "${v.slug}" must use an approved natural neural TTS provider (allowed: kokoro, openai, elevenlabs; got "${String(v.ttsProvider ?? "")}").`,
          );
        }
        if (v.captions !== true) errors.push(`Video "${v.slug}" must include synchronized captions.`);
        if (v.width !== 1920 || v.height !== 1080) {
          errors.push(`Video "${v.slug}" must be 1920x1080 (got ${v.width}x${v.height}).`);
        }
        if (typeof v.fps !== "number" || !Number.isFinite(v.fps) || v.fps < 24) {
          errors.push(`Video "${v.slug}" frame rate must be at least 24 fps (default 30 fps; got ${v.fps}).`);
        }
        if (typeof v.durationSec !== "number" || !Number.isFinite(v.durationSec) || v.durationSec <= 0) {
          errors.push(`Video "${v.slug}" has invalid duration (${v.durationSec}).`);
        }
      }
    }

    if (["web", "admin", "site"].includes(meta.surface) && (!Array.isArray(meta.routes) || meta.routes.length === 0)) {
      errors.push(`UI surface "${meta.surface}" must record at least one visited application route.`);
    }

    // Confirm an actual playable GitHub video attachment exists (ignoring inline PNG image embeds and metadata comments).
    if (!hasPlayableVideoAttachment(latest.text)) {
      errors.push(
        `No playable GitHub video attachment link found in ${latest.source}. Publish with \`pnpm share\` so \`gh --attach\` uploads the MP4.`,
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings, meta, source: latest.source };
}
