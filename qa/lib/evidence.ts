import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import type { TtsProvider } from "./tts.ts";

export type EvidenceSurface = "web" | "admin" | "site" | "backend" | "not-applicable";

export type NarrationCue = {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  text: string;
  route: string;
  audioFile: string;
  provider: TtsProvider;
  voice: string;
  criterionId?: string;
};

export type ZoomSegment = {
  startMs: number;
  endMs: number;
  cx: number;
  cy: number;
  scale: number;
};

export type AcceptanceCriterion = {
  id: string;
  description: string;
  verified: boolean;
  timestampSec?: number;
};

export type VerificationCheck = {
  command: string;
  passed: boolean;
  summary: string;
};

export type ReviewFindingCounts = {
  p0: number;
  p1: number;
  p2: number;
  p3: number;
};

export type ReviewReport = {
  completed: boolean;
  reviewers: string[];
  findings: ReviewFindingCounts;
  remediationsVerified: string[];
  blockingIssuesRemaining: number;
  recommendation: "ready" | "changes_requested" | "draft";
  notes?: string;
};

export type FeedbackSummary = {
  addressed: string[];
  outstanding: string[];
};

export type VideoProbe = {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoCodec: string;
  pixFmt: string;
  audioCodec?: string;
  audioSampleRate?: number;
  hasAudio: boolean;
  sizeBytes: number;
};

export type NotApplicableEvidence = {
  reason: string;
  equivalentVerification: VerificationCheck[];
};

export type EvidenceVideoSummary = {
  slug: string;
  title: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoCodec: string;
  pixFmt: string;
  audioCodec?: string;
  narrated: boolean;
  captions: boolean;
  ttsProvider?: TtsProvider;
};

export type PrEvidenceMeta = {
  schemaVersion: 1;
  repository: string;
  branch: string;
  commitSha: string;
  prNumber?: number;
  capturedAt: string;
  surface: EvidenceSurface;
  routes: string[];
  environment: {
    mode: string;
    webURL?: string;
    seed?: string;
    ttsProvider?: TtsProvider;
  };
  acceptanceCriteria: AcceptanceCriterion[];
  verification: {
    passed: boolean;
    checks: VerificationCheck[];
  };
  review?: ReviewReport;
  videos: EvidenceVideoSummary[];
  notApplicable?: NotApplicableEvidence;
  feedback?: FeedbackSummary;
  limitations: string[];
};

export const KEBAB_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function assertSlug(value: string, label: string): void {
  if (!KEBAB_SLUG_RE.test(value)) {
    throw new Error(`${label} "${value}" must be kebab-case matching ${KEBAB_SLUG_RE}`);
  }
}

// High-confidence secret and live credential patterns that must never reach public PR artifacts.
const SECRET_PATTERNS: [string, RegExp][] = [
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

export function findSecrets(content: string): string[] {
  const hits: string[] = [];
  for (const [label, re] of SECRET_PATTERNS) {
    if (re.test(content)) hits.push(label);
  }
  return hits;
}

export function assertNoSecrets(content: string, context: string): void {
  const hits = findSecrets(content);
  if (hits.length) {
    throw new Error(`refusing to emit ${context}: possible secret detected (${hits.join(", ")})`);
  }
}

export function validateReviewReport(raw: unknown): ReviewReport {
  if (!raw || typeof raw !== "object") throw new Error("review report must be a JSON object");
  const r = raw as Partial<ReviewReport>;
  if (typeof r.completed !== "boolean") throw new Error("review report requires boolean `completed`");
  if (!Array.isArray(r.reviewers) || r.reviewers.some((v) => typeof v !== "string" || !v.trim())) {
    throw new Error("review report requires `reviewers` string array");
  }
  if (!r.findings || typeof r.findings !== "object") throw new Error("review report requires `findings` counts");
  for (const k of ["p0", "p1", "p2", "p3"] as const) {
    const count = r.findings[k];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      throw new Error(`review report \`findings.${k}\` must be a non-negative integer`);
    }
  }
  if (!Array.isArray(r.remediationsVerified) || r.remediationsVerified.some((v) => typeof v !== "string")) {
    throw new Error("review report requires `remediationsVerified` string array");
  }
  if (typeof r.blockingIssuesRemaining !== "number" || !Number.isInteger(r.blockingIssuesRemaining) || r.blockingIssuesRemaining < 0) {
    throw new Error("review report `blockingIssuesRemaining` must be a non-negative integer");
  }
  if (!r.recommendation || !["ready", "changes_requested", "draft"].includes(r.recommendation)) {
    throw new Error("review report `recommendation` must be ready, changes_requested, or draft");
  }
  return r as ReviewReport;
}

export function validateFeedbackSummary(raw: unknown): FeedbackSummary {
  if (!raw || typeof raw !== "object") throw new Error("feedback file must be a JSON object");
  const f = raw as Partial<FeedbackSummary>;
  if (!Array.isArray(f.addressed) || f.addressed.some((v) => typeof v !== "string")) {
    throw new Error("feedback file requires `addressed` string array");
  }
  if (!Array.isArray(f.outstanding) || f.outstanding.some((v) => typeof v !== "string")) {
    throw new Error("feedback file requires `outstanding` string array");
  }
  return f as FeedbackSummary;
}

export function formatMmSs(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function formatSubTime(ms: number, decimalSep: "," | "."): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return (
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}:` +
    `${String(seconds).padStart(2, "0")}${decimalSep}` +
    `${String(millis).padStart(3, "0")}`
  );
}

// Wraps long caption text cleanly into 2 balanced lines for 1080p readability.
export function wrapCaption(text: string, maxCharsPerLine = 68): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxCharsPerLine || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Splits a narration cue across readable subtitle chunks proportional to word count.
function cueSubChunks(cue: NarrationCue): { startMs: number; endMs: number; lines: string[] }[] {
  const allLines = wrapCaption(cue.text, 64);
  if (allLines.length <= 2) {
    return [{ startMs: cue.startMs, endMs: cue.endMs, lines: allLines }];
  }
  const chunks: string[][] = [];
  for (let i = 0; i < allLines.length; i += 2) {
    chunks.push(allLines.slice(i, i + 2));
  }
  const weights = chunks.map((lines) => Math.max(1, lines.join(" ").length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const totalMs = Math.max(400, cue.endMs - cue.startMs);
  let cursor = cue.startMs;
  return chunks.map((lines, idx) => {
    const isLast = idx === chunks.length - 1;
    const share = isLast ? cue.endMs - cursor : Math.round((totalMs * weights[idx]) / totalWeight);
    const startMs = cursor;
    const endMs = isLast ? cue.endMs : Math.min(cue.endMs, cursor + Math.max(300, share));
    cursor = endMs;
    return { startMs, endMs, lines };
  });
}

export function writeSrt(file: string, cues: NarrationCue[]): void {
  const blocks: string[] = [];
  let seq = 1;
  for (const cue of cues) {
    for (const chunk of cueSubChunks(cue)) {
      blocks.push(`${seq}\n${formatSubTime(chunk.startMs, ",")} --> ${formatSubTime(chunk.endMs, ",")}\n${chunk.lines.join("\n")}`);
      seq++;
    }
  }
  writeFileSync(file, `${blocks.join("\n\n")}\n`);
}

export function writeVtt(file: string, cues: NarrationCue[]): void {
  const blocks: string[] = ["WEBVTT"];
  for (const cue of cues) {
    for (const chunk of cueSubChunks(cue)) {
      blocks.push(`${formatSubTime(chunk.startMs, ".")} --> ${formatSubTime(chunk.endMs, ".")}\n${chunk.lines.join("\n")}`);
    }
  }
  writeFileSync(file, `${blocks.join("\n\n")}\n`);
}

function formatAssTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const centis = Math.floor((clamped % 1000) / 10);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function escapeAssText(line: string): string {
  return line.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

// Writes a native 1920x1080 ASS subtitle track so libass never scales up from 384x288 defaults.
export function writeAss(file: string, cues: NarrationCue[]): void {
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1920",
    "PlayResY: 1080",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Default,DejaVu Sans,28,&H00FFFFFF,&H00FFFFFF,&H330F172A,&H330F172A,0,0,0,0,100,100,0,0,3,10,0,2,180,180,32,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events: string[] = [];
  for (const cue of cues) {
    for (const chunk of cueSubChunks(cue)) {
      const text = chunk.lines.map(escapeAssText).join("\\N");
      events.push(`Dialogue: 0,${formatAssTime(chunk.startMs)},${formatAssTime(chunk.endMs)},Default,,0,0,0,,${text}`);
    }
  }
  writeFileSync(file, `${[...header, ...events].join("\n")}\n`);
}

export function writeTranscript(file: string, cues: NarrationCue[]): void {
  const lines = cues.map((c) => `[${formatMmSs(c.startMs / 1000)} - ${formatMmSs(c.endMs / 1000)}] (${c.route}) ${c.text}`);
  writeFileSync(file, `${lines.join("\n")}\n`);
}

type FfprobeStream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  sample_rate?: string;
};

type FfprobeOutput = {
  streams?: FfprobeStream[];
  format?: { duration?: string; size?: string };
};

export function probeVideo(file: string): VideoProbe {
  const res = spawnSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    throw new Error(`ffprobe failed for ${file}: ${(res.stderr || `exit ${res.status}`).trim()}`);
  }
  const parsed = JSON.parse(res.stdout) as FfprobeOutput;
  const video = parsed.streams?.find((s) => s.codec_type === "video");
  const audio = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!video) throw new Error(`${file} has no video stream`);

  const fpsRaw = video.avg_frame_rate && video.avg_frame_rate !== "0/0" ? video.avg_frame_rate : video.r_frame_rate ?? "0/1";
  const [num, den] = fpsRaw.split("/").map(Number);
  const fps = den ? Math.round((num / den) * 100) / 100 : 0;

  return {
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps,
    durationSec: Math.round(Number(parsed.format?.duration ?? 0) * 100) / 100,
    videoCodec: video.codec_name ?? "",
    pixFmt: video.pix_fmt ?? "",
    audioCodec: audio?.codec_name,
    audioSampleRate: audio?.sample_rate ? Number(audio.sample_rate) : undefined,
    hasAudio: Boolean(audio),
    sizeBytes: Number(parsed.format?.size ?? 0),
  };
}

// Verifies the audio stream carries audible speech rather than digital silence.
export function assertAudioAudible(file: string): void {
  const res = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "volumedetect", "-f", "null", "-"], {
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`audio inspection failed for ${file}: ${(res.stderr || `exit ${res.status}`).trim()}`);
  }
  const match = (res.stderr ?? "").match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  if (!match) throw new Error(`could not inspect audio volume for ${file}`);
  const maxDb = Number(match[1]);
  if (!Number.isFinite(maxDb) || maxDb <= -60) {
    throw new Error(`${file} audio track is silent (max_volume ${maxDb} dB)`);
  }
}
