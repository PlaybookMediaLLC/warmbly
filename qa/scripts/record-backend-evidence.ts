// Records narrated 1920x1080 H.264 + AAC terminal/API verification evidence for backend, CLI, worker, or infra PRs.
// Invoked via: pnpm video-evidence --surface backend --scenario <path-to-scenario.json>
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser } from "@playwright/test";
import { detectRepository, git, QA_DIR, RUN_DIR, VIDEO } from "../lib/env.ts";
import {
  assertNoSecrets,
  assertSlug,
  probeVideo,
  writeAss,
  writeSrt,
  writeTranscript,
  writeVtt,
  type AcceptanceCriterion,
  type NarrationCue,
} from "../lib/evidence.ts";
import type { RunInfo } from "../lib/global-setup.ts";
import { acquireRecordingLock, releaseRecordingLock } from "../lib/lock.ts";
import type { FlowMeta } from "../lib/proof.ts";
import { encodeFrames } from "../lib/recorder.ts";
import { synthesizeSpeech } from "../lib/tts.ts";

export type BackendScenarioStep = {
  id: string;
  title: string;
  command: string;
  cwd?: string;
  expectedExitCode?: number;
  assertContains?: string[];
  highlightPattern?: string;
  narration: string;
  criterion?: string;
};

export type BackendScenario = {
  slug: string;
  title: string;
  route?: string;
  steps: BackendScenarioStep[];
};

const MAX_LINES = 32;
const MAX_LINE_CHARS = 500;
// Refuse commands that point at hosted Warmbly production/staging domains instead of localhost.
const REMOTE_WARMBLY_HOST_RE = /\bhttps?:\/\/(?:[a-z0-9-]+\.)*warmbly\.com\b/i;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function selectVisibleLines(raw: string, highlightRe?: RegExp): string[] {
  const all = stripAnsi(raw)
    .split("\n")
    .map((line) => (line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)} ...` : line));
  if (all.length <= MAX_LINES) return all;

  // Preserve highlighted matches plus the bottom summary tail when output exceeds viewport height.
  const keep = new Set<number>();
  const headCount = 4;
  const tailCount = 16;
  for (let i = 0; i < headCount; i++) keep.add(i);
  if (highlightRe) {
    for (let i = 0; i < all.length && keep.size < MAX_LINES - tailCount; i++) {
      if (highlightRe.test(all[i])) keep.add(i);
    }
  }
  for (let i = Math.max(0, all.length - tailCount); i < all.length; i++) keep.add(i);

  const sorted = [...keep].sort((a, b) => a - b);
  const out: string[] = [];
  let prev = -1;
  for (const idx of sorted) {
    if (prev !== -1 && idx > prev + 1) {
      out.push(`... (${idx - prev - 1} lines omitted) ...`);
    }
    out.push(all[idx]);
    prev = idx;
  }
  return out.slice(0, MAX_LINES);
}

function renderTerminalHtml(params: {
  scenarioTitle: string;
  stepIndex: number;
  totalSteps: number;
  step: BackendScenarioStep;
  output: string;
  exitCode: number;
  passed: boolean;
}): string {
  let highlightRe: RegExp | undefined;
  if (params.step.highlightPattern) {
    try {
      highlightRe = new RegExp(params.step.highlightPattern, "i");
    } catch {
      highlightRe = undefined;
    }
  }
  const lines = selectVisibleLines(params.output, highlightRe);
  const renderedLines = lines
    .map((line) => {
      const safe = escapeHtml(line || " ");
      if (highlightRe && highlightRe.test(line)) {
        return `<div class="line highlight">${safe}</div>`;
      }
      return `<div class="line">${safe}</div>`;
    })
    .join("");
  const badgeClass = params.passed ? "badge pass" : "badge fail";
  const badgeText = params.passed ? `VERIFIED · exit ${params.exitCode}` : `FAILED · exit ${params.exitCode}`;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: #0f172a; color: #e2e8f0;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif;
    padding: 48px 64px 120px 64px;
    display: flex; flex-direction: column; gap: 22px;
  }
  .header { display: flex; justify-content: space-between; align-items: center; }
  .eyebrow { font-size: 16px; color: #94a3b8; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  .title { font-size: 32px; font-weight: 700; color: #f8fafc; margin-top: 6px; }
  .step-pill { background: #1e293b; border: 1px solid #334155; color: #cbd5e1; padding: 10px 18px; border-radius: 10px; font-size: 18px; font-weight: 600; }
  .criterion { background: #172554; border: 1px solid #2563eb; color: #dbeafe; padding: 14px 20px; border-radius: 10px; font-size: 19px; display: flex; align-items: center; gap: 12px; }
  .criterion-tag { background: #2563eb; color: #ffffff; font-size: 13px; font-weight: 700; padding: 4px 10px; border-radius: 6px; text-transform: uppercase; }
  .terminal {
    flex: 1; background: #020617; border: 2px solid #334155; border-radius: 14px;
    display: flex; flex-direction: column; overflow: hidden;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
  }
  .term-bar {
    background: #1e293b; padding: 14px 22px; border-bottom: 1px solid #334155;
    display: flex; justify-content: space-between; align-items: center;
  }
  .cmd { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 20px; color: #38bdf8; }
  .badge { font-size: 15px; font-weight: 700; padding: 6px 14px; border-radius: 999px; }
  .badge.pass { background: #064e3b; color: #6ee7b7; border: 1px solid #10b981; }
  .badge.fail { background: #7f1d1d; color: #fca5a5; border: 1px solid #ef4444; }
  .term-body {
    flex: 1; padding: 24px 28px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 18px; line-height: 1.5; color: #cbd5e1; white-space: pre-wrap; word-break: break-word;
  }
  .line { padding: 2px 10px; border-radius: 4px; }
  .line.highlight {
    background: rgba(37, 99, 235, 0.24); border: 2px solid #3b82f6; color: #ffffff;
    font-weight: 600; margin: 2px 0;
  }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="eyebrow">Warmbly Engineering Verification · Backend / CLI</div>
      <div class="title">${escapeHtml(params.scenarioTitle)}</div>
    </div>
    <div class="step-pill">Step ${params.stepIndex + 1} of ${params.totalSteps}: ${escapeHtml(params.step.title)}</div>
  </div>
  ${
    params.step.criterion
      ? `<div class="criterion"><span class="criterion-tag">Acceptance Criterion</span><span>${escapeHtml(params.step.criterion)}</span></div>`
      : ""
  }
  <div class="terminal">
    <div class="term-bar">
      <div class="cmd">$ ${escapeHtml(params.step.command)}</div>
      <div class="${badgeClass}">${badgeText}</div>
    </div>
    <div class="term-body">${renderedLines}</div>
  </div>
</body>
</html>`;
}

export async function recordBackendScenario(scenarioPath: string): Promise<FlowMeta> {
  const scenario = JSON.parse(readFileSync(scenarioPath, "utf8")) as BackendScenario;
  if (!scenario.slug || !scenario.title || !scenario.steps?.length) {
    throw new Error(`invalid backend scenario ${scenarioPath}: slug, title, and steps[] are required`);
  }
  assertSlug(scenario.slug, "scenario.slug");
  assertNoSecrets(scenario.title, "scenario.title");

  const seenIds = new Set<string>();
  for (const step of scenario.steps) {
    assertSlug(step.id, "step.id");
    if (seenIds.has(step.id)) throw new Error(`duplicate backend step id "${step.id}"`);
    seenIds.add(step.id);
    assertNoSecrets(step.title, `backend step "${step.id}" title`);
    assertNoSecrets(step.command, `backend step "${step.id}" command`);
    assertNoSecrets(step.narration, `backend step "${step.id}" narration`);
    if (step.criterion) assertNoSecrets(step.criterion, `backend step "${step.id}" criterion`);
    if (REMOTE_WARMBLY_HOST_RE.test(step.command)) {
      throw new Error(`refusing backend step "${step.id}": commands must target localhost/local code, not hosted warmbly.com`);
    }
  }

  const repoRoot = join(QA_DIR, "..");
  await acquireRecordingLock(QA_DIR);
  let browser: Browser | undefined;
  try {
    rmSync(RUN_DIR, { recursive: true, force: true });
    mkdirSync(RUN_DIR, { recursive: true });
    browser = await chromium.launch({ channel: "chromium" });

    const run: RunInfo = {
      repository: detectRepository(),
      sha: git("rev-parse", "HEAD"),
      branch: git("rev-parse", "--abbrev-ref", "HEAD"),
      dirty: git("status", "--porcelain").length > 0,
      webURL: "http://localhost:8080",
      mode: "backend",
      surface: "backend",
      narrated: true,
      startedAt: new Date().toISOString(),
    };
    writeFileSync(join(RUN_DIR, "run.json"), JSON.stringify(run, null, 2));

    const flowDir = join(RUN_DIR, scenario.slug);
    const framesDir = join(flowDir, "frames");
    const audioDir = join(flowDir, "audio");
    const shotsDir = join(flowDir, "shots");
    mkdirSync(framesDir, { recursive: true });
    mkdirSync(audioDir, { recursive: true });
    mkdirSync(shotsDir, { recursive: true });

    const page = await browser.newPage({ viewport: { width: VIDEO.width, height: VIDEO.height } });
    const cues: NarrationCue[] = [];
    const criteria: AcceptanceCriterion[] = [];
    const ffconcat: string[] = ["ffconcat version 1.0"];
    const shots: FlowMeta["shots"] = [];
    let timelineMs = 0;
    let allPassed = true;

    for (let i = 0; i < scenario.steps.length; i++) {
      const step = scenario.steps[i];
      const cwd = step.cwd ? join(repoRoot, step.cwd) : repoRoot;
      const res = spawnSync("bash", ["-lc", step.command], { cwd, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
      const rawOutput = `${res.stdout ?? ""}${res.stderr ? `\n${res.stderr}` : ""}`.trim() || "(no output)";
      assertNoSecrets(rawOutput, `backend step "${step.id}" output`);

      const expectedCode = step.expectedExitCode ?? 0;
      const exitCode = res.status ?? 1;
      const missingText = (step.assertContains ?? []).filter((needle) => !rawOutput.includes(needle));
      const passed = exitCode === expectedCode && missingText.length === 0;
      if (!passed) allPassed = false;

      const audioFile = join(audioDir, `cue-${String(i + 1).padStart(3, "0")}.wav`);
      const speech = await synthesizeSpeech(step.narration, audioFile);

      const html = renderTerminalHtml({
        scenarioTitle: scenario.title,
        stepIndex: i,
        totalSteps: scenario.steps.length,
        step,
        output: rawOutput,
        exitCode,
        passed,
      });
      await page.setContent(html, { waitUntil: "load" });
      const frameName = `f${String(i).padStart(6, "0")}.jpg`;
      await page.screenshot({ path: join(framesDir, frameName), type: "jpeg", quality: 95 });
      const shotFile = join(shotsDir, `${step.id}.png`);
      await page.screenshot({ path: shotFile });
      shots.push({ name: step.id, file: shotFile, caption: step.title });

      const holdMs = speech.durationMs + 700;
      cues.push({
        index: i + 1,
        startMs: timelineMs + 150,
        endMs: timelineMs + 150 + speech.durationMs,
        durationMs: speech.durationMs,
        text: step.narration.replace(/\s+/g, " ").trim(),
        route: scenario.route ?? "backend://terminal",
        audioFile,
        provider: speech.provider,
        voice: speech.voice,
        criterionId: step.criterion ? step.id : undefined,
      });
      if (step.criterion) {
        criteria.push({
          id: step.id,
          description: step.criterion,
          verified: passed,
          timestampSec: Math.round((timelineMs / 1000) * 10) / 10,
        });
      }
      ffconcat.push(`file '${frameName}'`, `duration ${(holdMs / 1000).toFixed(4)}`);
      timelineMs += holdMs;
    }

    ffconcat.push(`file 'f${String(scenario.steps.length - 1).padStart(6, "0")}.jpg'`);
    writeFileSync(join(framesDir, "frames.ffconcat"), `${ffconcat.join("\n")}\n`);

    const captionsSrt = join(flowDir, "captions.srt");
    const captionsVtt = join(flowDir, "captions.vtt");
    const captionsAss = join(flowDir, "captions.ass");
    const transcript = join(flowDir, "transcript.txt");
    const rawVideo = join(flowDir, "raw.mp4");
    const video = join(flowDir, "video.mp4");

    writeSrt(captionsSrt, cues);
    writeVtt(captionsVtt, cues);
    writeAss(captionsAss, cues);
    writeTranscript(transcript, cues);
    writeFileSync(join(flowDir, "narration.json"), JSON.stringify(cues, null, 2));

    await encodeFrames(framesDir, video, { rawOut: rawVideo, cues, captionsAss, captionsSrt });
    const probe = probeVideo(video);

    const meta: FlowMeta = {
      slug: scenario.slug,
      title: scenario.title,
      file: scenarioPath,
      status: allPassed ? "passed" : "failed",
      video,
      rawVideo,
      captionsSrt,
      captionsVtt,
      captionsAss,
      transcript,
      narrated: true,
      ttsProvider: cues.some((c) => c.provider === "espeak") ? "espeak" : cues[0]?.provider,
      routes: [scenario.route ?? "backend://terminal"],
      cues,
      criteria,
      probe,
      shots,
    };
    writeFileSync(join(flowDir, "meta.json"), JSON.stringify(meta, null, 2));
    if (!allPassed) throw new Error(`backend scenario "${scenario.title}" had failing assertions`);
    return meta;
  } finally {
    await browser?.close();
    releaseRecordingLock();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const scenarioPath = process.argv[2];
  if (!scenarioPath) {
    console.error("usage: node scripts/record-backend-evidence.ts <scenario.json>");
    process.exit(1);
  }
  await recordBackendScenario(scenarioPath);
}
