import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { VIDEO } from "./env.ts";
import { probeVideo, type NarrationCue, type ZoomSegment } from "./evidence.ts";

// GitHub refuses larger attachments on some plans; above this the clip is re-encoded smaller.
const MAX_BYTES = Number(process.env.QA_MAX_VIDEO_MB ?? 10) * 1024 * 1024;
// x264 holds frames per thread, so this bounds the encoder's memory as much as its CPU.
const THREADS = String(process.env.QA_ENCODE_THREADS ?? 4);

type Frame = { file: string; ts: number };

// Spools Playwright's screencast to disk as full-size JPEGs while the flow runs.
// Encoding waits until the browser is closed (`encodeFrames`), so the two never hold memory at once.
export class Recorder {
  private readonly page: Page;
  private readonly dir: string;
  private readonly frames: Frame[] = [];
  private lowRes = "";
  private pausedAt: number | undefined;
  private pausedTotalMs = 0;

  constructor(page: Page, dir: string) {
    this.page = page;
    this.dir = dir;
  }

  async start(): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    await this.page.screencast.start({
      size: { width: VIDEO.width, height: VIDEO.height },
      quality: 95,
      onFrame: ({ data, timestamp }) => this.onFrame(data, timestamp),
    });
  }

  // Pauses timeline accounting while off-screen work (such as uncached TTS synthesis) runs so zero dead air enters the video.
  pause(): void {
    if (this.pausedAt === undefined) this.pausedAt = Date.now();
  }

  resume(): void {
    if (this.pausedAt !== undefined) {
      this.pausedTotalMs += Math.max(0, Date.now() - this.pausedAt);
      this.pausedAt = undefined;
    }
  }

  private adjustedTs(wallMs: number): number {
    const activePause = this.pausedAt !== undefined ? Math.max(0, wallMs - this.pausedAt) : 0;
    return wallMs - this.pausedTotalMs - activePause;
  }

  // Elapsed video timeline milliseconds since the first captured painted frame (excluding paused synthesis time).
  elapsedMs(): number {
    if (!this.frames.length) return 0;
    return Math.max(0, this.adjustedTs(Date.now()) - this.frames[0].ts);
  }

  // Frames arrive only when the page repaints; their timestamps carry the pauses in between.
  private async onFrame(data: Buffer, timestamp: number): Promise<void> {
    if (this.pausedAt !== undefined) return;
    if (!this.frames.length && !(await this.painted())) return;
    if (!this.frames.length) {
      const size = jpegSize(data);
      if (size && size.width < VIDEO.width) this.lowRes = `${size.width}x${size.height}`;
    }
    const file = `f${String(this.frames.length).padStart(6, "0")}.jpg`;
    const ts = this.adjustedTs(timestamp);
    const prevTs = this.frames[this.frames.length - 1]?.ts;
    this.frames.push({ file, ts: prevTs !== undefined ? Math.max(prevTs + 1, ts) : ts });
    await writeFile(join(this.dir, file), data);
  }

  // The video starts at the first frame with visible text, not on the blank page before the app renders.
  private async painted(): Promise<boolean> {
    if (this.page.url() === "about:blank") return false;
    return this.page
      .evaluate(
        () =>
          performance.getEntriesByType("paint").some((e) => e.name === "first-contentful-paint") &&
          (document.body?.innerText ?? "").trim().length > 0,
      )
      .catch(() => false);
  }

  // Writes the frame list ffmpeg reads later. Returns false when nothing was captured.
  async stop(tailMs = 800, minDurationMs = 0): Promise<boolean> {
    this.resume();
    await this.page.screencast.stop().catch(() => {});
    if (this.lowRes) {
      throw new Error(`screencast frames arrived at ${this.lowRes}: another screencast (trace screenshots?) started first and set the size`);
    }
    if (!this.frames.length) return false;
    const minEnd = this.frames[0].ts + minDurationMs;
    const end = Math.max(this.adjustedTs(Date.now()) + tailMs, minEnd);
    const lines = ["ffconcat version 1.0"];
    this.frames.forEach((f, i) => {
      const next = this.frames[i + 1]?.ts ?? end;
      lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, (next - f.ts) / 1000).toFixed(4)}`);
    });
    // The concat demuxer ignores the last entry's duration unless the file is listed once more.
    lines.push(`file '${this.frames[this.frames.length - 1].file}'`);
    writeFileSync(join(this.dir, "frames.ffconcat"), `${lines.join("\n")}\n`);
    return true;
  }
}

export type EncodeOptions = {
  rawOut?: string;
  cues?: NarrationCue[];
  zooms?: ZoomSegment[];
  captionsAss?: string;
  captionsSrt?: string;
};

function buildZoomFilter(zooms: ZoomSegment[], width: number, height: number, fps: number): string | undefined {
  const valid = zooms.filter((z) => z.endMs > z.startMs + 250 && z.scale > 1.01);
  if (!valid.length) return undefined;
  const ramp = 0.35;
  const zTerms: string[] = [];
  const cxTerms: string[] = [];
  const cyTerms: string[] = [];
  const activeTerms: string[] = [];
  for (const z of valid) {
    const s = (z.startMs / 1000).toFixed(3);
    const e = (z.endMs / 1000).toFixed(3);
    const delta = (Math.min(1.32, Math.max(1.05, z.scale)) - 1).toFixed(4);
    const cx = Math.min(0.95, Math.max(0.05, z.cx)).toFixed(4);
    const cy = Math.min(0.92, Math.max(0.05, z.cy)).toFixed(4);
    const gate = `between(it,${s},${e})`;
    zTerms.push(`(${delta}*${gate}*min(1,(it-${s})/${ramp})*min(1,(${e}-it)/${ramp}))`);
    cxTerms.push(`(${cx}*${gate})`);
    cyTerms.push(`(${cy}*${gate})`);
    activeTerms.push(gate);
  }
  const activeSum = activeTerms.join("+");
  const zExpr = `1+${zTerms.join("+")}`;
  const cxExpr = `if(gt(${activeSum},0),(${cxTerms.join("+")})/(${activeSum}),0.5)`;
  const cyExpr = `if(gt(${activeSum},0),(${cyTerms.join("+")})/(${activeSum}),0.5)`;
  return `zoompan=z='${zExpr}':x='(iw-iw/zoom)*${cxExpr}':y='(ih-ih/zoom)*${cyExpr}':d=1:s=${width}x${height}:fps=${fps}`;
}

// Encodes a spooled flow to 1080p H.264 (plus smooth camera zoom, synchronized AAC narration, and burned captions).
export async function encodeFrames(framesDir: string, out: string, opts: EncodeOptions = {}): Promise<void> {
  const list = join(framesDir, "frames.ffconcat");
  if (!existsSync(list)) throw new Error(`no frame list in ${framesDir}`);
  const { width, height, fps, crf, preset } = VIDEO;
  const baseVf = [
    `fps=${fps}`,
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos:in_range=pc:out_range=tv`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:white`,
    "format=yuv420p",
  ];

  const cues = (opts.cues ?? []).filter((c) => c.audioFile && existsSync(c.audioFile));
  const hasNarration = cues.length > 0;
  const rawTarget = opts.rawOut ?? (hasNarration ? out.replace(/\.mp4$/, ".raw.mp4") : out);

  // Encode original silent 1080p footage first so the unmodified source recording is preserved.
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-vf", baseVf.join(","), ...x264(crf, preset), "-an", rawTarget]);

  if (!hasNarration) {
    if (rawTarget !== out) copyFileSync(rawTarget, out);
    await shrinkIfNeeded(out, crf, preset, false);
    rmSync(framesDir, { recursive: true, force: true });
    return;
  }

  // Mix each narration segment at its exact millisecond offset on a clean 48 kHz stereo AAC track bounded to raw video duration.
  const rawDuration = Math.max(0.1, probeVideo(rawTarget).durationSec);
  const durStr = rawDuration.toFixed(3);
  const cueInputs: string[] = [];
  const mixPreFilters: string[] = [];
  const mixLabels: string[] = [];
  cues.forEach((cue, i) => {
    cueInputs.push("-i", cue.audioFile);
    const delayMs = Math.max(0, Math.round(cue.startMs));
    const label = `a${i}`;
    mixPreFilters.push(
      `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[${label}]`,
    );
    mixLabels.push(`[${label}]`);
  });

  const mixExpr =
    mixLabels.length === 1
      ? `${mixLabels[0]}highpass=f=75`
      : `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=0:normalize=0,highpass=f=75`;

  // Pass 1: measure true loudness across the mixed speech track so Pass 2 applies linear gain with zero pumping across silent gaps.
  const measured = await measureLoudnorm(cueInputs, [...mixPreFilters, `${mixExpr},loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json[m]`].join(";"));
  const voiceMaster = measured
    ? `highpass=f=75,loudnorm=I=-16:TP=-1.5:LRA=11:linear=true:measured_I=${measured.input_i}:measured_LRA=${measured.input_lra}:measured_TP=${measured.input_tp}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo`
    : "highpass=f=75,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";

  const inputs: string[] = ["-i", rawTarget, ...cueInputs];
  const audioFilters: string[] = [];
  const muxLabels: string[] = [];
  cues.forEach((cue, i) => {
    const delayMs = Math.max(0, Math.round(cue.startMs));
    const label = `a${i}`;
    audioFilters.push(
      `[${i + 1}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[${label}]`,
    );
    muxLabels.push(`[${label}]`);
  });

  if (muxLabels.length === 1) {
    audioFilters.push(`${muxLabels[0]}${voiceMaster},apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=N/SR/TB[aout]`);
  } else {
    audioFilters.push(
      `${muxLabels.join("")}amix=inputs=${muxLabels.length}:duration=longest:dropout_transition=0:normalize=0,${voiceMaster},apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=N/SR/TB[aout]`,
    );
  }

  const videoChain: string[] = [];
  const zoomFilter = buildZoomFilter(opts.zooms ?? [], width, height, fps);
  if (zoomFilter) videoChain.push(zoomFilter);

  let ffmpegCwd: string | undefined;
  const captionFile = opts.captionsAss && existsSync(opts.captionsAss) ? opts.captionsAss : opts.captionsSrt;
  if (captionFile && existsSync(captionFile)) {
    const captionName = basename(captionFile);
    if (!/^[a-zA-Z0-9._-]+$/.test(captionName)) {
      throw new Error(`unsafe caption filename "${captionName}"`);
    }
    // Run ffmpeg in the caption file's directory so parent path characters never enter the filtergraph.
    ffmpegCwd = dirname(captionFile);
    if (captionName.endsWith(".ass")) {
      videoChain.push(`ass=${captionName}`);
    } else {
      videoChain.push(`subtitles=${captionName}`);
    }
  }
  videoChain.push("format=yuv420p");
  const videoFilters = [`[0:v]${videoChain.join(",")}[vout]`];

  const filterComplex = [...videoFilters, ...audioFilters].join(";");
  await ffmpeg(
    [
      ...inputs,
      "-filter_complex",
      filterComplex,
      "-map",
      "[vout]",
      "-map",
      "[aout]",
      ...x264(crf, preset),
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-shortest",
      out,
    ],
    ffmpegCwd,
  );

  await shrinkIfNeeded(out, crf, preset, true);
  rmSync(framesDir, { recursive: true, force: true });
}

type LoudnormStats = {
  input_i: number;
  input_tp: number;
  input_lra: number;
  input_thresh: number;
  target_offset: number;
};

async function measureLoudnorm(inputs: string[], filterComplex: string): Promise<LoudnormStats | undefined> {
  const args = ["-hide_banner", "-loglevel", "info", "-y", ...inputs, "-filter_complex", filterComplex, "-map", "[m]", "-f", "null", "-"];
  let stderr = "";
  const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  const code = await new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", resolve);
  });
  if (code !== 0) return undefined;
  const jsonMatch = stderr.match(/\{\s*"input_i"\s*:[\s\S]*?\}/);
  if (!jsonMatch) return undefined;
  try {
    const raw = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const parseField = (key: string, min: number, max: number): number => {
      const v = raw[key];
      if (typeof v !== "string" || !v.trim()) return NaN;
      const n = Number(v);
      return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
    };
    const stats: LoudnormStats = {
      input_i: parseField("input_i", -99, 0),
      input_tp: parseField("input_tp", -99, 99),
      input_lra: parseField("input_lra", 0, 99),
      input_thresh: parseField("input_thresh", -99, 0),
      target_offset: parseField("target_offset", -99, 99),
    };
    if (Object.values(stats).some((n) => !Number.isFinite(n))) return undefined;
    return stats;
  } catch {
    return undefined;
  }
}

async function shrinkIfNeeded(out: string, crf: number, preset: string, hasAudio: boolean): Promise<void> {
  for (let next = crf + 5; statSync(out).size > MAX_BYTES && next <= 38; next += 5) {
    const tmp = out.replace(/\.mp4$/, `.crf${next}.mp4`);
    const audioArgs = hasAudio ? ["-c:a", "copy"] : ["-an"];
    await ffmpeg(["-i", out, ...x264(next, preset), ...audioArgs, tmp]);
    await rename(tmp, out);
  }
}

function x264(crf: number, preset: string): string[] {
  return [
    ...["-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-threads", THREADS],
    ...["-x264-params", "rc-lookahead=20", "-pix_fmt", "yuv420p", "-color_range", "tv", "-movflags", "+faststart"],
  ];
}

export async function ffmpeg(args: string[], cwd?: string): Promise<void> {
  let stderr = "";
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    cwd,
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`ffmpeg exited ${code}: ${stderr.trim()}`);
}

// Reads the frame size from the JPEG's start-of-frame marker.
function jpegSize(buf: Buffer): { width: number; height: number } | undefined {
  for (let i = 2; i + 9 < buf.length; ) {
    if (buf[i] !== 0xff) return undefined;
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return undefined;
}
