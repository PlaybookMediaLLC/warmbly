// Publishes the last recorded run (stills, narrated videos, and structured evidence metadata) to the current branch's PR.
// First publish: a Proof / Narrated verification section appended to the PR description.
// Every later publish: a comment with before/after pairs and updated video, plus a refreshed PR metadata marker for CI.
//
//   node scripts/publish.ts                         publish
//   node scripts/publish.ts --dry-run               write the body and print the gh command, upload nothing
//   node scripts/publish.ts --no-video              stills only (for legacy silent `pnpm proof` runs)
//   node scripts/publish.ts --force                 comment even when no still changed
//   node scripts/publish.ts --replace-body          rewrite the PR description's Proof section instead of commenting
//   node scripts/publish.ts --allow-failed          publish a run with failing flows
//   node scripts/publish.ts --feedback-file <path>  attach addressed/outstanding PR review feedback summary
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import pixelmatch from "pixelmatch";
import pngjs from "pngjs";
import { ARTIFACTS, assertLocal, git, QA_DIR, RUN_DIR } from "../lib/env.ts";
import {
  assertNoSecrets,
  assertSlug,
  formatMmSs,
  validateFeedbackSummary,
  type PrEvidenceMeta,
} from "../lib/evidence.ts";
import type { RunInfo } from "../lib/global-setup.ts";
import type { Box, FlowMeta, Shot } from "../lib/proof.ts";

const { PNG } = pngjs;
const MARK = "<!-- warmbly-proof:start -->";
const MARK_END = "<!-- warmbly-proof:end -->";
const EVIDENCE_META_PREFIX = "<!-- warmbly-video-evidence:meta ";
const EVIDENCE_META_SUFFIX = " -->";
const MAX_ATTACHMENTS = 50;

const flags = new Set<string>();
let feedbackFile = "";
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const f = argv[i];
  if (f === "--feedback-file") {
    const val = argv[++i];
    if (!val) die("missing path after --feedback-file");
    feedbackFile = val;
    continue;
  }
  if (!["--dry-run", "--no-video", "--force", "--replace-body", "--allow-failed"].includes(f)) die(`unknown flag ${f}`);
  flags.add(f);
}

function die(msg: string): never {
  console.error(`publish: ${msg}`);
  process.exit(1);
}

function short(sha: string): string {
  return sha.slice(0, 9);
}

type Baseline = { sha: string; shots: Record<string, string>; ignore?: Record<string, Box[]> };
type Pr = { number: number; body: string; url: string };
type Change = { flow: FlowMeta; shot: Shot; key: string; kind: "new" | "changed"; before?: string };

function loadRun(): { run: RunInfo; flows: FlowMeta[]; evidence?: PrEvidenceMeta } {
  const runFile = join(RUN_DIR, "run.json");
  if (!existsSync(runFile)) die("no recorded run; record one with `pnpm video-evidence` or `pnpm proof` first");
  const run = JSON.parse(readFileSync(runFile, "utf8")) as RunInfo;
  const evidenceFile = join(RUN_DIR, "evidence.json");
  const evidence = existsSync(evidenceFile) ? (JSON.parse(readFileSync(evidenceFile, "utf8")) as PrEvidenceMeta) : undefined;
  const flows = readdirSync(RUN_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(RUN_DIR, d.name, "meta.json")))
    .map((d) => JSON.parse(readFileSync(join(RUN_DIR, d.name, "meta.json"), "utf8")) as FlowMeta)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (!flows.length && !evidence?.notApplicable) die("the last run recorded no flows");
  for (const flow of flows) {
    assertSlug(flow.slug, "flow.slug");
    for (const shot of flow.shots) assertSlug(shot.name, "shot.name");
  }
  return { run, flows, evidence };
}

function currentPr(): Pr {
  const res = spawnSync("gh", ["pr", "view", "--json", "number,body,url"], { cwd: QA_DIR, encoding: "utf8" });
  // A dry run previews the first publish before the PR exists.
  if (res.status !== 0 && flags.has("--dry-run")) return { number: 0, body: "", url: "(no pull request yet)" };
  if (res.status !== 0) die(`no pull request for this branch yet. Open it with \`gh pr create --draft\`, then publish.\n${res.stderr.trim()}`);
  return JSON.parse(res.stdout) as Pr;
}

// Blanks the regions a flow marked as changing on its own, in both images, before comparing.
function blank(img: InstanceType<typeof PNG>, boxes: Box[]): void {
  for (const b of boxes) {
    for (let y = Math.max(0, b.y); y < Math.min(img.height, b.y + b.height); y++) {
      img.data.fill(0, (y * img.width + Math.max(0, b.x)) * 4, (y * img.width + Math.min(img.width, b.x + b.width)) * 4);
    }
  }
}

function differs(a: string, b: string, ignore: Box[]): boolean {
  const x = PNG.sync.read(readFileSync(a));
  const y = PNG.sync.read(readFileSync(b));
  if (x.width !== y.width || x.height !== y.height) return true;
  blank(x, ignore);
  blank(y, ignore);
  const changed = pixelmatch(x.data, y.data, undefined, x.width, x.height, { threshold: 0.1 });
  return changed > Math.max(40, x.width * x.height * 0.0002);
}

function keyOf(flow: FlowMeta, shot: Shot): string {
  return `${flow.slug}__${shot.name}`;
}

// Attachments are referenced in the body by the exact path passed to --attach, which gh rewrites to the upload.
class Attachments {
  readonly dir = join(ARTIFACTS, "publish");
  readonly paths: string[] = [];

  constructor() {
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
  }

  add(src: string, name: string): string {
    const dest = join(this.dir, name);
    copyFileSync(src, dest);
    const ref = `./${relative(QA_DIR, dest)}`;
    this.paths.push(ref);
    return ref;
  }
}

function sentence(title: string): string {
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function image(alt: string, ref: string): string {
  return `![${alt.replace(/[[\]]/g, "")}](${ref})`;
}

// Escapes < and > as JSON unicode escapes so arbitrary strings containing "-->" never break HTML comment framing.
function evidenceMetaComment(evidence: PrEvidenceMeta): string {
  const payload = JSON.stringify(evidence).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  assertNoSecrets(payload, "PR evidence metadata block");
  return `${EVIDENCE_META_PREFIX}${payload}${EVIDENCE_META_SUFFIX}`;
}

function renderEvidenceSections(evidence: PrEvidenceMeta, videoCount: number): string[] {
  const lines: string[] = [];
  lines.push("### Narrated verification", "");
  if (evidence.notApplicable) {
    lines.push(`- **Recording**: Not applicable (${evidence.notApplicable.reason})`);
  } else {
    const tts = evidence.environment.ttsProvider ?? "kokoro";
    lines.push(`- **Recording**: ${videoCount} narrated 1920x1080 H.264 + AAC walkthrough${videoCount === 1 ? "" : "s"} attached below (TTS: \`${tts}\`)`);
  }
  lines.push(`- **Commit**: \`${evidence.commitSha}\``);
  lines.push(`- **Branch**: \`${evidence.branch}\` (\`${evidence.repository}\`)`);
  lines.push(`- **Surface & Environment**: \`${evidence.surface}\` (\`${evidence.environment.mode}\`${evidence.environment.seed ? `, seed: ${evidence.environment.seed}` : ""})`);
  if (evidence.routes.length) lines.push(`- **Routes**: ${evidence.routes.map((r) => `\`${r}\``).join(", ")}`);
  lines.push(`- **Captured at**: \`${evidence.capturedAt}\``);
  lines.push("");

  lines.push("### Demonstrated behavior", "", "| Acceptance criterion | Timestamp | Verification |", "| --- | --- | --- |");
  for (const c of evidence.acceptanceCriteria) {
    const ts = c.timestampSec !== undefined ? formatMmSs(c.timestampSec) : "N/A";
    lines.push(`| ${c.description.replace(/\|/g, "\\|")} | ${ts} | ${c.verified ? "Passed" : "Failed"} |`);
  }
  lines.push("");

  lines.push("### Automated checks", "");
  for (const check of evidence.verification.checks) {
    lines.push(`- \`${check.command}\`: ${check.passed ? "Passed" : "Failed"} (${check.summary})`);
  }
  lines.push("");

  if (evidence.review) {
    const r = evidence.review;
    lines.push("### Independent engineering review", "");
    lines.push(`- **Reviewers**: ${r.reviewers.join(", ")}`);
    lines.push(
      `- **Findings**: P0: ${r.findings.p0}, P1: ${r.findings.p1}, P2: ${r.findings.p2}, P3: ${r.findings.p3} (blocking remaining: ${r.blockingIssuesRemaining})`,
    );
    lines.push(`- **Recommendation**: \`${r.recommendation}\``);
    if (r.remediationsVerified.length) {
      lines.push(`- **Verified remediations**: ${r.remediationsVerified.join("; ")}`);
    }
    if (r.notes) lines.push(`- **Notes**: ${r.notes}`);
    lines.push("");
  }

  if (evidence.feedback) {
    lines.push("### Review feedback addressed", "");
    if (evidence.feedback.addressed.length) {
      for (const item of evidence.feedback.addressed) lines.push(`- Addressed: ${item}`);
    }
    if (evidence.feedback.outstanding.length) {
      for (const item of evidence.feedback.outstanding) lines.push(`- Outstanding: ${item}`);
    } else {
      lines.push("- Outstanding: none");
    }
    lines.push("");
  }

  if (evidence.limitations.length) {
    lines.push("### Known limitations", "");
    for (const lim of evidence.limitations) lines.push(`- ${lim}`);
    lines.push("");
  }
  return lines;
}

function initialSection(
  run: RunInfo,
  flows: FlowMeta[],
  files: Attachments,
  videos: FlowMeta[],
  evidence?: PrEvidenceMeta,
): string {
  const lines = [MARK, "## Proof", ""];
  if (evidence) {
    lines.push(...renderEvidenceSections(evidence, videos.length));
  } else {
    lines.push(`Recorded at \`${short(run.sha)}\` against a local stack with seed data, 1920x1080.`, "");
  }
  for (const flow of flows) {
    lines.push(`### ${sentence(flow.title)}`, "");
    for (const shot of flow.shots) lines.push(`**${shot.caption}**`, "", image(shot.caption, files.add(shot.file, `${flow.slug}-${shot.name}.png`)), "");
  }
  if (videos.length) {
    lines.push("### Walkthrough", "", "Videos below, in this order:", "");
    videos.forEach((f, i) => {
      const specs = f.probe ? ` (${f.probe.durationSec}s, ${f.probe.width}x${f.probe.height}, ${f.probe.videoCodec}${f.probe.audioCodec ? `/${f.probe.audioCodec}` : ""})` : "";
      lines.push(`${i + 1}. ${sentence(f.title)}${specs}`);
    });
    lines.push("");
  }
  if (evidence) lines.push(evidenceMetaComment(evidence));
  lines.push(MARK_END);
  return lines.join("\n");
}

function updateComment(
  run: RunInfo,
  base: Baseline | undefined,
  changes: Change[],
  unchanged: number,
  videos: FlowMeta[],
  files: Attachments,
  evidence?: PrEvidenceMeta,
): string {
  const lines: string[] = ["<!-- warmbly-proof:update -->"];
  if (base) {
    lines.push(`### Proof update: \`${short(base.sha)}..${short(run.sha)}\``, "");
    try {
      const subjects = git("log", "--format=%s", "--max-count=20", `${base.sha}..${run.sha}`).split("\n").filter(Boolean);
      for (const s of subjects) lines.push(`- ${s}`);
      if (subjects.length) lines.push("");
    } catch {
      // A rebase can drop the old commit; the range header still says what moved.
    }
  } else {
    lines.push(`### Proof update at \`${short(run.sha)}\``, "", "No earlier publish is recorded on this machine, so every screen is shown.", "");
  }

  if (evidence) {
    lines.push(...renderEvidenceSections(evidence, videos.length));
  }

  let flowTitle = "";
  for (const c of changes) {
    if (c.flow.title !== flowTitle) {
      flowTitle = c.flow.title;
      lines.push(`#### ${sentence(flowTitle)}`, "");
    }
    const after = files.add(c.shot.file, `${c.flow.slug}-${c.shot.name}.png`);
    if (c.kind === "changed" && c.before) {
      const before = files.add(c.before, `before-${c.flow.slug}-${c.shot.name}.png`);
      lines.push(`**${c.shot.caption}** (changed)`, "", "| Before | After |", "| --- | --- |");
      lines.push(`| ${image(`${c.shot.caption}, before`, before)} | ${image(`${c.shot.caption}, after`, after)} |`, "");
    } else {
      lines.push(`**${c.shot.caption}** (new)`, "", image(c.shot.caption, after), "");
    }
  }
  if (unchanged) lines.push(`Unchanged: ${unchanged} screen${unchanged === 1 ? "" : "s"}.`, "");
  if (videos.length) {
    lines.push("Walkthrough videos below, in this order:", "");
    videos.forEach((f, i) => lines.push(`${i + 1}. ${sentence(f.title)}`));
    lines.push("");
  }
  if (evidence) lines.push(evidenceMetaComment(evidence));
  return lines.join("\n").trimEnd();
}

function saveBaseline(file: string, run: RunInfo, flows: FlowMeta[]): void {
  const dir = join(file, "..", "shots");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const shots: Record<string, string> = {};
  const ignore: Record<string, Box[]> = {};
  for (const flow of flows) {
    for (const shot of flow.shots) {
      const key = keyOf(flow, shot);
      shots[key] = join(dir, `${key}.png`);
      copyFileSync(shot.file, shots[key]);
      if (shot.ignore) ignore[key] = shot.ignore;
    }
  }
  writeFileSync(file, JSON.stringify({ sha: run.sha, shots, ignore } satisfies Baseline, null, 2));
}

function main(): void {
  const { run, flows, evidence } = loadRun();
  if (run.surface !== "not-applicable" && run.surface !== "backend") {
    assertLocal(run.webURL);
  }
  if (flags.has("--no-video") && evidence && !evidence.notApplicable) {
    die("--no-video cannot be used when publishing narrated video evidence; remove --no-video so the MP4 is attached");
  }
  if (
    evidence &&
    !evidence.notApplicable &&
    !flags.has("--allow-failed") &&
    (evidence.environment.ttsProvider === "espeak" || evidence.videos.some((v) => v.ttsProvider === "espeak"))
  ) {
    die("refusing to publish robotic espeak narration; re-record with local Kokoro neural TTS (`--tts kokoro`)");
  }

  const failed = flows.filter((f) => f.status !== "passed");
  if (failed.length && !flags.has("--allow-failed")) {
    die(`flows failed, fix them before publishing: ${failed.map((f) => f.title).join(", ")}`);
  }
  const unencoded = flows.filter((f) => f.frames);
  if (unencoded.length) die(`the run ended before its videos were encoded (${unencoded.map((f) => f.title).join(", ")}); record again`);
  const head = git("rev-parse", "HEAD");
  if (run.sha !== head) die(`the recording is from ${short(run.sha)} but HEAD is ${short(head)}; record again`);
  if (run.dirty) console.warn("publish: warning: the recording was made with uncommitted changes in the tree");
  if (!git("branch", "-r", "--contains", head)) console.warn("publish: warning: HEAD is not pushed yet, so reviewers cannot see this commit");

  const pr = currentPr();
  if (evidence) {
    if (pr.number) evidence.prNumber = pr.number;
    if (feedbackFile) {
      const abs = resolve(QA_DIR, feedbackFile);
      if (!existsSync(abs)) die(`feedback file not found: ${abs}`);
      evidence.feedback = validateFeedbackSummary(JSON.parse(readFileSync(abs, "utf8")));
    }
  }

  const baselineFile = join(ARTIFACTS, "published", `pr-${pr.number}`, "state.json");
  const base = existsSync(baselineFile) ? (JSON.parse(readFileSync(baselineFile, "utf8")) as Baseline) : undefined;
  const files = new Attachments();
  const withVideo = (list: FlowMeta[]) => (flags.has("--no-video") ? [] : list.filter((f) => f.video && existsSync(f.video)));
  const bodyFile = join(files.dir, "body.md");
  let args: string[];

  const firstPublish = !pr.body?.includes(MARK);
  if (firstPublish || flags.has("--replace-body")) {
    const videos = withVideo(flows);
    const kept = (pr.body ?? "").split(MARK)[0].trimEnd();
    const content = `${kept ? `${kept}\n\n` : ""}${initialSection(run, flows, files, videos, evidence)}\n`;
    assertNoSecrets(content, "PR body");
    writeFileSync(bodyFile, content);
    for (const f of videos) files.add(f.video!, `${f.slug}.mp4`);
    args = ["pr", "edit", String(pr.number), "--body-file", bodyFile];
  } else {
    const changes: Change[] = [];
    let unchanged = 0;
    for (const flow of flows) {
      for (const shot of flow.shots) {
        const key = keyOf(flow, shot);
        const before = base?.shots[key];
        if (!before || !existsSync(before)) changes.push({ flow, shot, key, kind: "new" });
        else if (differs(before, shot.file, [...(base?.ignore?.[key] ?? []), ...(shot.ignore ?? [])])) changes.push({ flow, shot, key, kind: "changed", before });
        else unchanged++;
      }
    }
    const forceVideoUpdate = Boolean(evidence && (!base || base.sha !== run.sha));
    if (!changes.length && !flags.has("--force") && !forceVideoUpdate) {
      console.log(`publish: no screen changed since ${base ? short(base.sha) : "the last publish"}; nothing posted (--force posts anyway)`);
      return;
    }
    const changedFlows = new Set(changes.map((c) => c.flow.slug));
    const videos = withVideo(flows.filter((f) => changedFlows.has(f.slug) || flags.has("--force") || forceVideoUpdate));
    const content = `${updateComment(run, base, changes, unchanged, videos, files, evidence)}\n`;
    assertNoSecrets(content, "PR comment");
    writeFileSync(bodyFile, content);
    for (const f of videos) files.add(f.video!, `${f.slug}.mp4`);
    args = ["pr", "comment", String(pr.number), "--body-file", bodyFile];
  }

  if (files.paths.length > MAX_ATTACHMENTS) {
    die(`${files.paths.length} attachments is over gh's limit of ${MAX_ATTACHMENTS}; record fewer flows or pass --no-video`);
  }
  for (const p of files.paths) args.push("--attach", p);

  if (flags.has("--dry-run")) {
    console.log(readFileSync(bodyFile, "utf8"));
    console.log(`\n(dry run) gh ${args.join(" ")}`);
    return;
  }
  const res = spawnSync("gh", args, { cwd: QA_DIR, stdio: "inherit" });
  if (res.status !== 0) die("gh failed; nothing was recorded as published");
  if (!firstPublish && !flags.has("--replace-body") && evidence && pr.number) {
    // Re-fetch current PR body and stamp SHA + capturedAt so pull_request:edited always fires on follow-ups.
    const latestPr = currentPr();
    const markerRe = /<!--\s*warmbly-video-evidence:latest-sha\s+[^>\n]+\s*-->/;
    const nextMarker = `<!-- warmbly-video-evidence:latest-sha ${evidence.commitSha} ${evidence.capturedAt} -->`;
    const nextBody = markerRe.test(latestPr.body ?? "")
      ? (latestPr.body ?? "").replace(markerRe, nextMarker)
      : `${(latestPr.body ?? "").trimEnd()}\n${nextMarker}\n`;
    const refreshFile = join(files.dir, "refresh-body.md");
    writeFileSync(refreshFile, nextBody);
    const editRes = spawnSync("gh", ["pr", "edit", String(pr.number), "--body-file", refreshFile], {
      cwd: QA_DIR,
      encoding: "utf8",
    });
    if (editRes.status !== 0) {
      die(`comment posted, but refreshing the PR metadata marker failed: ${(editRes.stderr || `exit ${editRes.status}`).trim()}`);
    }
  }
  saveBaseline(baselineFile, run, flows);
  console.log(`publish: ${firstPublish || flags.has("--replace-body") ? "description updated" : "comment posted"} on ${pr.url}`);
}

main();
