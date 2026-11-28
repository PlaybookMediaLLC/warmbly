// Unified narrated PR video evidence runner for Warmbly.
//
//   pnpm video-evidence --surface web --filter contacts-narrated
//   pnpm video-evidence --surface web --filter contacts-narrated --fresh
//   pnpm video-evidence --surface admin --filter admin-agencies
//   pnpm video-evidence --surface backend --scenario .artifacts/backend-scenario.json
//   pnpm video-evidence --not-applicable "Docs-only wording update" --verification-cmd "pnpm --dir docs types:check"
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { detectRepository, git, QA_DIR, RUN_DIR } from "../lib/env.ts";
import {
  assertAudioAudible,
  assertNoSecrets,
  validateReviewReport,
  type AcceptanceCriterion,
  type EvidenceSurface,
  type EvidenceVideoSummary,
  type PrEvidenceMeta,
  type ReviewReport,
  type VerificationCheck,
} from "../lib/evidence.ts";
import type { RunInfo } from "../lib/global-setup.ts";
import type { FlowMeta } from "../lib/proof.ts";
import { recordBackendScenario } from "./record-backend-evidence.ts";

function die(msg: string): never {
  console.error(`video-evidence: ${msg}`);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  let surface: EvidenceSurface = "web";
  let filter = "";
  let fresh = false;
  let tts = process.env.QA_TTS_PROVIDER ?? "kokoro";
  let voice = process.env.QA_TTS_VOICE ?? "";
  let scenario = "";
  let notApplicable = "";
  let reviewFile = "";
  const verificationCmds: string[] = [];
  const limitations: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const val = argv[++i];
      if (!val) die(`missing value for ${arg}`);
      return val;
    };
    switch (arg) {
      case "--surface": {
        const val = next();
        if (!["web", "admin", "site", "backend"].includes(val)) die(`unsupported --surface "${val}"`);
        surface = val as EvidenceSurface;
        break;
      }
      case "--filter":
        filter = next();
        if (filter.startsWith("-")) die(`invalid --filter "${filter}": filter must not start with "-"`);
        break;
      case "--fresh":
        fresh = true;
        break;
      case "--tts":
        tts = next();
        break;
      case "--voice":
        voice = next();
        break;
      case "--scenario":
        scenario = next();
        break;
      case "--not-applicable":
        notApplicable = next();
        surface = "not-applicable";
        break;
      case "--review-file":
        reviewFile = next();
        break;
      case "--verification-cmd":
        verificationCmds.push(next());
        break;
      case "--limitation":
        limitations.push(next());
        break;
      case "--help":
      case "-h":
        console.log(
          [
            "Usage: pnpm video-evidence [options]",
            "  --surface web|admin|site|backend       Target surface (default: web)",
            "  --filter <pattern>                     Playwright flow filter for UI surfaces",
            "  --fresh                                Reset local QA stack seed data before recording",
            "  --tts kokoro|openai|elevenlabs|espeak  TTS provider (default: kokoro; espeak is local debug only, rejected by PR CI)",
            "  --voice <name>                         Override TTS voice",
            "  --scenario <path>                      Scenario JSON for --surface backend",
            "  --not-applicable <reason>              Explicitly justify genuinely non-demonstrable changes",
            "  --review-file <path>                   JSON file with consolidated independent review summary",
            "  --verification-cmd <cmd>               Run and record automated verification command (repeatable)",
            "  --limitation <text>                    Document a known limitation (repeatable)",
          ].join("\n"),
        );
        process.exit(0);
      default:
        if (!arg.startsWith("-") && !filter) filter = arg;
        else die(`unknown argument ${arg}`);
    }
  }
  return { surface, filter, fresh, tts, voice, scenario, notApplicable, reviewFile, verificationCmds, limitations };
}

function runVerificationChecks(commands: string[]): VerificationCheck[] {
  const repoRoot = join(QA_DIR, "..");
  const checks: VerificationCheck[] = [];
  for (const command of commands) {
    console.log(`==> verification: ${command}`);
    const res = spawnSync("bash", ["-lc", command], { cwd: repoRoot, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
    const passed = res.status === 0;
    const tail = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim().split("\n").slice(-3).join(" | ").slice(0, 220);
    assertNoSecrets(tail, `verification output for "${command}"`);
    checks.push({ command, passed, summary: passed ? tail || "passed" : `exit ${res.status}: ${tail}` });
    if (!passed) die(`verification command failed: ${command}\n${res.stdout}\n${res.stderr}`);
  }
  return checks;
}

function loadReview(reviewFile: string): ReviewReport | undefined {
  if (!reviewFile) return undefined;
  const abs = resolve(QA_DIR, reviewFile);
  if (!existsSync(abs)) die(`review file not found: ${abs}`);
  const parsed = validateReviewReport(JSON.parse(readFileSync(abs, "utf8")));
  assertNoSecrets(JSON.stringify(parsed), "review report");
  return parsed;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const review = loadReview(opts.reviewFile);
  const checks = runVerificationChecks(opts.verificationCmds);

  process.env.QA_NARRATED = "1";
  process.env.QA_SURFACE = opts.surface;
  process.env.QA_TTS_PROVIDER = opts.tts;
  if (opts.voice) process.env.QA_TTS_VOICE = opts.voice;

  if (opts.surface === "not-applicable") {
    if (opts.notApplicable.trim().length < 20) {
      die("--not-applicable requires a clear factual justification (at least 20 characters)");
    }
    if (!checks.length) {
      die("--not-applicable requires at least one --verification-cmd providing equivalent verification evidence");
    }
    rmSync(RUN_DIR, { recursive: true, force: true });
    mkdirSync(RUN_DIR, { recursive: true });
    const run: RunInfo = {
      repository: detectRepository(),
      sha: git("rev-parse", "HEAD"),
      branch: git("rev-parse", "--abbrev-ref", "HEAD"),
      dirty: git("status", "--porcelain").length > 0,
      webURL: "http://localhost:5173",
      mode: "not-applicable",
      surface: "not-applicable",
      narrated: false,
      startedAt: new Date().toISOString(),
    };
    writeFileSync(join(RUN_DIR, "run.json"), JSON.stringify(run, null, 2));
    const evidence: PrEvidenceMeta = {
      schemaVersion: 1,
      repository: run.repository,
      branch: run.branch,
      commitSha: run.sha,
      capturedAt: run.startedAt,
      surface: "not-applicable",
      routes: [],
      environment: { mode: "not-applicable" },
      acceptanceCriteria: [
        { id: "not-applicable", description: opts.notApplicable.trim(), verified: true },
      ],
      verification: { passed: checks.every((c) => c.passed), checks },
      review,
      videos: [],
      notApplicable: { reason: opts.notApplicable.trim(), equivalentVerification: checks },
      limitations: opts.limitations.length ? opts.limitations : ["Video recording is not applicable for this change; equivalent automated verification checks were run."],
    };
    assertNoSecrets(JSON.stringify(evidence), "evidence manifest");
    writeFileSync(join(RUN_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
    console.log(`video-evidence: wrote non-applicable evidence manifest at ${join(RUN_DIR, "evidence.json")}`);
    return;
  }

  if (opts.surface === "backend") {
    if (!opts.scenario) die("--surface backend requires --scenario <path-to-scenario.json>");
    await recordBackendScenario(resolve(QA_DIR, opts.scenario));
  } else {
    if (opts.fresh) {
      const reset = spawnSync("bash", ["scripts/stack.sh", "reset-data"], { cwd: QA_DIR, stdio: "inherit" });
      if (reset.status !== 0) die("stack reset-data failed");
    }
    const pwArgs = ["exec", "playwright", "test"];
    if (opts.filter) pwArgs.push(opts.filter);
    const pw = spawnSync("pnpm", pwArgs, { cwd: QA_DIR, stdio: "inherit", env: process.env });
    if (pw.status !== 0) die("Playwright narrated flow failed");
  }

  const runFile = join(RUN_DIR, "run.json");
  if (!existsSync(runFile)) die("no run.json produced");
  const run = JSON.parse(readFileSync(runFile, "utf8")) as RunInfo;
  const flows = readdirSync(RUN_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(RUN_DIR, d.name, "meta.json")))
    .map((d) => JSON.parse(readFileSync(join(RUN_DIR, d.name, "meta.json"), "utf8")) as FlowMeta)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (!flows.length) die("no flows recorded");

  const videos: EvidenceVideoSummary[] = [];
  const routes = new Set<string>();
  const criteria: AcceptanceCriterion[] = [];

  for (const flow of flows) {
    if (flow.status !== "passed") die(`flow "${flow.title}" did not pass (${flow.status})`);
    if (!flow.video || !existsSync(flow.video)) die(`flow "${flow.title}" produced no video.mp4`);
    if (!flow.rawVideo || !existsSync(flow.rawVideo)) die(`flow "${flow.title}" did not preserve raw.mp4`);
    if (!flow.probe) die(`flow "${flow.title}" missing ffprobe metadata`);
    if (flow.probe.videoCodec !== "h264") die(`flow "${flow.title}" video codec is ${flow.probe.videoCodec}, expected h264`);
    if (flow.probe.pixFmt !== "yuv420p") die(`flow "${flow.title}" pixel format is ${flow.probe.pixFmt}, expected yuv420p`);
    if (flow.probe.width !== 1920 || flow.probe.height !== 1080) {
      die(`flow "${flow.title}" resolution is ${flow.probe.width}x${flow.probe.height}, expected 1920x1080`);
    }
    if (!Number.isFinite(flow.probe.fps) || flow.probe.fps < 24) {
      die(`flow "${flow.title}" frame rate is ${flow.probe.fps}, expected >= 24 fps`);
    }
    if (!Number.isFinite(flow.probe.durationSec) || flow.probe.durationSec <= 0) {
      die(`flow "${flow.title}" has invalid duration ${flow.probe.durationSec}s`);
    }
    if (!flow.narrated || !flow.probe.hasAudio || flow.probe.audioCodec !== "aac") {
      die(`flow "${flow.title}" must include synchronized AAC narration audio (use proof.narrate() in the flow)`);
    }
    const effectiveProvider =
      flow.cues?.some((c) => c.provider === "espeak") || flow.ttsProvider === "espeak" ? "espeak" : flow.ttsProvider;
    if (effectiveProvider === "espeak") {
      console.warn(
        `video-evidence: warning: "${flow.title}" used robotic espeak TTS; PR CI requires natural neural TTS (kokoro)`,
      );
    }
    assertAudioAudible(flow.video);
    if (!flow.captionsSrt || !existsSync(flow.captionsSrt)) die(`flow "${flow.title}" missing captions.srt`);
    if (!flow.captionsVtt || !existsSync(flow.captionsVtt)) die(`flow "${flow.title}" missing captions.vtt`);
    if (opts.surface !== "backend" && (!flow.trace || !existsSync(flow.trace))) {
      die(`flow "${flow.title}" missing preserved Playwright trace.zip`);
    }
    if (flow.transcript && existsSync(flow.transcript)) {
      assertNoSecrets(readFileSync(flow.transcript, "utf8"), `${flow.slug} transcript`);
    }

    for (const r of flow.routes ?? []) routes.add(r);
    for (const c of flow.criteria ?? []) criteria.push(c);
    videos.push({
      slug: flow.slug,
      title: flow.title,
      width: flow.probe.width,
      height: flow.probe.height,
      fps: Math.round(flow.probe.fps),
      durationSec: flow.probe.durationSec,
      videoCodec: flow.probe.videoCodec,
      pixFmt: flow.probe.pixFmt,
      audioCodec: flow.probe.audioCodec,
      narrated: true,
      captions: true,
      ttsProvider: effectiveProvider,
    });
  }

  const allChecks: VerificationCheck[] = [
    ...checks,
    {
      command: opts.surface === "backend" ? `pnpm video-evidence --surface backend --scenario ${opts.scenario}` : `pnpm video-evidence --surface ${opts.surface}${opts.filter ? ` --filter ${opts.filter}` : ""}`,
      passed: true,
      summary: `${flows.length} narrated flow${flows.length === 1 ? "" : "s"} passed (${videos.map((v) => `${v.durationSec}s ${v.videoCodec}/${v.audioCodec}`).join(", ")})`,
    },
  ];

  const evidence: PrEvidenceMeta = {
    schemaVersion: 1,
    repository: run.repository,
    branch: run.branch,
    commitSha: run.sha,
    capturedAt: run.startedAt,
    surface: opts.surface,
    routes: [...routes],
    environment: {
      mode: run.mode,
      webURL: run.webURL,
      seed: run.mode === "sandbox" ? "sandbox" : run.mode === "backend" ? "local" : "rich",
      ttsProvider: videos.some((v) => v.ttsProvider === "espeak") ? "espeak" : videos[0]?.ttsProvider,
    },
    acceptanceCriteria: criteria.length
      ? criteria
      : flows.map((f) => ({ id: f.slug, description: f.title, verified: f.status === "passed", timestampSec: 0 })),
    verification: { passed: allChecks.every((c) => c.passed), checks: allChecks },
    review,
    videos,
    limitations: opts.limitations.length
      ? opts.limitations
      : ["Recorded against an isolated local stack with synthetic seed data; external third-party providers are not exercised."],
  };

  assertNoSecrets(JSON.stringify(evidence), "evidence manifest");
  writeFileSync(join(RUN_DIR, "evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(
    `video-evidence: verified ${videos.length} narrated recording(s) at commit ${run.sha.slice(0, 9)} -> ${join(RUN_DIR, "evidence.json")}`,
  );
}

await main();
