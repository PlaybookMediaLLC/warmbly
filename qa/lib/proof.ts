import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { ensureSession, type Account } from "./auth.ts";
import { env, RUN_DIR, VIDEO } from "./env.ts";
import {
  assertNoSecrets,
  assertSlug,
  type AcceptanceCriterion,
  type NarrationCue,
  type VideoProbe,
  type ZoomSegment,
} from "./evidence.ts";
import { Recorder } from "./recorder.ts";
import { synthesizeSpeech, type TtsProvider } from "./tts.ts";

export type Box = { x: number; y: number; width: number; height: number };
// `ignore` holds regions, in the still's own pixels, that comparisons skip.
export type Shot = { name: string; file: string; caption: string; ignore?: Box[] };

export type FlowMeta = {
  slug: string;
  title: string;
  file: string;
  status: TestInfo["status"];
  // Spooled frames waiting for the end-of-run encode; `video` replaces it once encoded.
  frames?: string;
  rawVideo?: string;
  video?: string;
  captionsSrt?: string;
  captionsVtt?: string;
  captionsAss?: string;
  transcript?: string;
  traceSrc?: string;
  trace?: string;
  narrated?: boolean;
  ttsProvider?: TtsProvider;
  routes?: string[];
  cues?: NarrationCue[];
  zooms?: ZoomSegment[];
  criteria?: AcceptanceCriterion[];
  probe?: VideoProbe;
  shots: Shot[];
};

export type NarrateOptions = {
  highlight?: Locator;
  label?: string;
  color?: string;
  zoom?: number;
  criterion?: { id: string; description: string };
  action?: () => Promise<void>;
  pauseAfterMs?: number;
  keepHighlight?: boolean;
  keepZoom?: boolean;
};

// Pages a signed-in flow must never land on: each means the session or the account setup is wrong.
const GATES: [RegExp, string][] = [
  [/^\/auth\//, "the sign-in page: the saved session was refused. Delete qa/.artifacts/auth and run again"],
  [/^\/onboarding/, "onboarding: the account has not finished setup. Delete qa/.artifacts/auth so global setup completes it"],
  [/^\/select-org/, "the workspace picker: the account belongs to several workspaces; open the one the flow needs first"],
];

// Dev-only chrome that would otherwise sit in every frame (the React Query devtools button).
const HIDE_DEV_CHROME = `.tsqd-parent-container, .tsqd-open-btn-container { display: none !important; }`;

export class Proof {
  readonly shots: Shot[] = [];
  readonly cues: NarrationCue[] = [];
  readonly zooms: ZoomSegment[] = [];
  readonly criteria: AcceptanceCriterion[] = [];
  readonly routes: Set<string> = new Set();
  readonly dir: string;
  private readonly page: Page;
  private readonly recorder: Recorder;
  private readonly narratedMode: boolean;
  private lastCueEndMs = 0;
  private activeZoom: { startMs: number; cx: number; cy: number; scale: number } | undefined;
  private highlighted = false;

  constructor(page: Page, dir: string, recorder: Recorder, narratedMode: boolean) {
    this.page = page;
    this.dir = dir;
    this.recorder = recorder;
    this.narratedMode = narratedMode;
  }

  private recordRoute(): string {
    try {
      const path = new URL(this.page.url()).pathname;
      if (path && path !== "blank") this.routes.add(path);
      return path;
    } catch {
      return "/";
    }
  }

  // A title card in the video, so a reviewer knows what the next few seconds show.
  async chapter(title: string, description?: string): Promise<void> {
    assertNoSecrets(title, "chapter title");
    if (description) assertNoSecrets(description, "chapter description");
    this.recordRoute();
    await this.page.screencast.showChapter(title, { description, duration: 1600 });
  }

  // Records an acceptance criterion verified by this flow.
  criterion(id: string, description: string, verified = true, timestampSec?: number): void {
    assertNoSecrets(description, "acceptance criterion");
    const ts = timestampSec ?? Math.round((this.recorder.elapsedMs() / 1000) * 10) / 10;
    const existing = this.criteria.find((c) => c.id === id);
    if (existing) {
      existing.description = description;
      existing.verified = verified;
      existing.timestampSec = ts;
    } else {
      this.criteria.push({ id, description, verified, timestampSec: ts });
    }
  }

  // Draws a clean, non-decorative bounding box and optional callout label around a UI element.
  async highlight(target: Locator, opts: { label?: string; color?: string } = {}): Promise<void> {
    if (opts.label) assertNoSecrets(opts.label, "highlight label");
    const box = await target.boundingBox();
    if (!box) return;
    const color = opts.color ?? "#2563eb";
    const label = opts.label ?? "";
    this.highlighted = true;
    await this.page.evaluate(
      ({ b, c, text }) => {
        const id = "__warmbly_qa_highlight__";
        document.getElementById(id)?.remove();
        const root = document.createElement("div");
        root.id = id;
        root.setAttribute("data-qa-annotation", "1");
        const pad = 6;
        const left = Math.max(4, b.x - pad);
        const top = Math.max(4, b.y - pad);
        const width = Math.min(window.innerWidth - left - 4, b.width + pad * 2);
        const height = Math.min(window.innerHeight - top - 4, b.height + pad * 2);
        Object.assign(root.style, {
          position: "fixed",
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
          border: `3px solid ${c}`,
          borderRadius: "8px",
          backgroundColor: `${c}14`,
          boxShadow: `0 0 0 2px rgba(255,255,255,0.85), 0 8px 24px rgba(15,23,42,0.16)`,
          pointerEvents: "none",
          zIndex: "2147483640",
          boxSizing: "border-box",
        });
        if (text) {
          const badge = document.createElement("div");
          badge.textContent = text;
          const placeBelow = top < 38;
          Object.assign(badge.style, {
            position: "absolute",
            left: "0px",
            top: placeBelow ? `${height + 6}px` : "-32px",
            backgroundColor: c,
            color: "#ffffff",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
            fontSize: "13px",
            fontWeight: "600",
            lineHeight: "18px",
            padding: "4px 10px",
            borderRadius: "6px",
            whiteSpace: "nowrap",
            boxShadow: "0 4px 12px rgba(15,23,42,0.22)",
          });
          root.appendChild(badge);
        }
        document.body.appendChild(root);
      },
      { b: box, c: color, text: label },
    );
  }

  async clearHighlight(): Promise<void> {
    if (!this.highlighted) return;
    this.highlighted = false;
    await this.page.evaluate(() => {
      document.getElementById("__warmbly_qa_highlight__")?.remove();
    }).catch(() => {});
  }

  // Records a smooth, restrained camera zoom segment applied in ffmpeg post-processing without mutating DOM layout.
  async zoom(target: Locator, opts: { scale?: number } = {}): Promise<void> {
    const box = await target.boundingBox();
    if (!box) return;
    if (this.activeZoom) await this.resetZoom();
    const scale = Math.min(1.32, Math.max(1.08, opts.scale ?? 1.18));
    const cx = Math.min(0.92, Math.max(0.08, (box.x + box.width / 2) / VIDEO.width));
    const cy = Math.min(0.88, Math.max(0.08, (box.y + box.height / 2) / VIDEO.height));
    this.activeZoom = { startMs: this.recorder.elapsedMs(), cx, cy, scale };
  }

  async resetZoom(): Promise<void> {
    if (!this.activeZoom) return;
    const z = this.activeZoom;
    this.activeZoom = undefined;
    const endMs = this.recorder.elapsedMs();
    if (endMs > z.startMs + 250) {
      this.zooms.push({ startMs: z.startMs, endMs, cx: z.cx, cy: z.cy, scale: z.scale });
    }
  }

  // Synchronizes spoken TTS narration, optional visual highlight/zoom, and an action on the recording timeline.
  async narrate(text: string, opts: NarrateOptions = {}): Promise<void> {
    assertNoSecrets(text, "narration cue");
    const route = this.recordRoute();

    if (!this.narratedMode) {
      try {
        if (opts.highlight) await this.highlight(opts.highlight, { label: opts.label, color: opts.color });
        if (opts.action) await opts.action();
        else await this.dwell(700);
        if (opts.criterion) this.criterion(opts.criterion.id, opts.criterion.description, true);
      } finally {
        if (opts.highlight && !opts.keepHighlight) await this.clearHighlight();
      }
      return;
    }

    // Pause screencast timeline accounting during synthesis so cache misses never inject dead air.
    const index = this.cues.length + 1;
    const audioDir = join(this.dir, "audio");
    mkdirSync(audioDir, { recursive: true });
    const audioFile = join(audioDir, `cue-${String(index).padStart(3, "0")}.wav`);
    this.recorder.pause();
    let speech;
    try {
      speech = await synthesizeSpeech(text, audioFile);
    } finally {
      this.recorder.resume();
    }

    try {
      if (opts.highlight) await this.highlight(opts.highlight, { label: opts.label, color: opts.color });

      const minGapMs = 180;
      const nowElapsed = this.recorder.elapsedMs();
      if (this.lastCueEndMs > 0 && nowElapsed < this.lastCueEndMs + minGapMs) {
        await this.page.waitForTimeout(this.lastCueEndMs + minGapMs - nowElapsed);
      }

      const startMs =
        this.lastCueEndMs > 0
          ? Math.max(this.recorder.elapsedMs(), this.lastCueEndMs + minGapMs)
          : this.recorder.elapsedMs();
      const wallStart = Date.now();

      if (opts.action) {
        await opts.action();
      }
      if (opts.zoom && opts.highlight) {
        await this.zoom(opts.highlight, { scale: opts.zoom });
      }
      if (opts.criterion) {
        this.criterion(opts.criterion.id, opts.criterion.description, true, Math.round((startMs / 1000) * 10) / 10);
      }

      // Hold the highlighted screen until spoken narration completes plus a short breathing pause.
      const pauseAfterMs = opts.pauseAfterMs ?? 400;
      const elapsedAction = Date.now() - wallStart;
      const remaining = speech.durationMs + pauseAfterMs - elapsedAction;
      if (remaining > 0) {
        await this.page.waitForTimeout(remaining);
      }

      const endMs = startMs + speech.durationMs;
      this.lastCueEndMs = endMs;
      this.cues.push({
        index,
        startMs,
        endMs,
        durationMs: speech.durationMs,
        text: text.replace(/\s+/g, " ").trim(),
        route,
        audioFile,
        provider: speech.provider,
        voice: speech.voice,
        criterionId: opts.criterion?.id,
      });
    } finally {
      if (opts.zoom && !opts.keepZoom) await this.resetZoom();
      if (opts.highlight && !opts.keepHighlight) await this.clearHighlight();
    }
  }

  private async setAnnotationsVisible(visible: boolean): Promise<void> {
    await this.page.evaluate((show) => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-qa-annotation]")) {
        el.style.visibility = show ? "visible" : "hidden";
      }
    }, visible).catch(() => {});
  }

  // A named full-resolution still. Keep names stable: follow-up comments diff stills by name.
  // `ignore` names content that changes on its own (relative times, live counters): the still is
  // published as is, and those regions are skipped when it is compared with the previous publish.
  async shot(name: string, opts: { caption?: string; target?: Locator; ignore?: Locator[] } = {}): Promise<void> {
    this.recordRoute();
    assertSlug(name, "shot name");
    if (opts.caption) assertNoSecrets(opts.caption, "shot caption");
    if (this.shots.some((s) => s.name === name)) throw new Error(`shot "${name}" taken twice in one flow`);
    const file = join(this.dir, "shots", `${name}.png`);
    const origin = opts.target ? await opts.target.boundingBox() : { x: 0, y: 0 };
    const ignore: Box[] = [];
    for (const locator of opts.ignore ?? []) {
      for (const el of await locator.all()) {
        const b = await el.boundingBox();
        if (b && origin) ignore.push({ x: Math.floor(b.x - origin.x), y: Math.floor(b.y - origin.y), width: Math.ceil(b.width) + 1, height: Math.ceil(b.height) + 1 });
      }
    }
    const options = { path: file, animations: "disabled" as const, caret: "hide" as const };
    await this.page.screencast.hideOverlays();
    await this.setAnnotationsVisible(false);
    try {
      if (opts.target) await opts.target.screenshot(options);
      else await this.page.screenshot(options);
    } finally {
      await this.setAnnotationsVisible(true);
      await this.page.screencast.showOverlays();
    }
    this.shots.push({ name, file, caption: opts.caption ?? name, ignore: ignore.length ? ignore : undefined });
  }

  // Lets a result sit on screen long enough to be read in the video.
  async dwell(ms = 1200): Promise<void> {
    await this.page.waitForTimeout(ms);
  }
}

export function slugOf(info: TestInfo): string {
  return info.titlePath
    .slice(1)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export type Seed = "rich" | "sandbox";

// The seed each stack mode loads; a stack the harness did not start ("external") is trusted as is.
const SEED_OF_MODE: Record<string, Seed | undefined> = { lite: "rich", full: "rich", sandbox: "sandbox" };

export const test = base.extend<{ proof: Proof; signedIn: boolean; seed: Seed; account: Account | undefined }>({
  // `test.use({ signedIn: false })` for a flow that starts on the sign-in pages.
  signedIn: [true, { option: true }],
  // `test.use({ account: { email, password } })` for a flow recorded as another seeded or fixture account.
  account: [undefined, { option: true }],
  // `test.use({ seed: "sandbox" })` for a flow written against the Sunrise Labs sandbox data.
  seed: ["rich", { option: true }],
  storageState: async ({ signedIn, account, storageState }, use) => {
    if (!signedIn) return use({ cookies: [], origins: [] });
    await use(account ? await ensureSession(account) : storageState);
  },
  proof: [
    async ({ page, signedIn, seed }, use, info) => {
      const loaded = SEED_OF_MODE[env.mode];
      const fix = seed === "sandbox" ? "pnpm stack reset-data sandbox" : "pnpm stack reset-data lite";
      if (loaded !== undefined && loaded !== seed) {
        const why = `written for the ${seed} seed, but the stack has the ${loaded} seed (${fix})`;
        console.log(`skipped "${info.title}": ${why}`);
        info.skip(true, why);
      }
      const slug = slugOf(info);
      const dir = join(RUN_DIR, slug);
      mkdirSync(join(dir, "shots"), { recursive: true });
      await page.addInitScript((css) => {
        const add = () => document.head.appendChild(Object.assign(document.createElement("style"), { textContent: css }));
        if (document.head) add();
        else document.addEventListener("DOMContentLoaded", add);
      }, HIDE_DEV_CHROME);

      const narratedMode = process.env.QA_NARRATED === "1";
      const frames = join(dir, "frames");
      const recorder = new Recorder(page, frames);
      await recorder.start();
      await page.screencast.showActions({ cursor: "pointer", duration: 700, fontSize: 20, position: "top-right" });
      const proof = new Proof(page, dir, recorder, narratedMode);

      await use(proof);

      await proof.clearHighlight();
      await proof.resetZoom();
      const lastEndMs = proof.cues.length ? proof.cues[proof.cues.length - 1].endMs + 600 : 0;
      const captured = await recorder.stop(800, lastEndMs);
      // A failed flow's video is never published, so its frames are not worth encoding unless asked for.
      const keep = captured && (info.status === "passed" || process.env.QA_VIDEO_ON_FAIL === "1");
      if (!keep) rmSync(frames, { recursive: true, force: true });

      const path = new URL(page.url()).pathname;
      if (path && path !== "blank") proof.routes.add(path);

      const meta: FlowMeta = {
        slug,
        title: info.title,
        file: info.file,
        status: info.status,
        frames: keep ? frames : undefined,
        traceSrc: join(info.outputDir, "trace.zip"),
        narrated: proof.cues.length > 0,
        ttsProvider: proof.cues.some((c) => c.provider === "espeak") ? "espeak" : proof.cues[0]?.provider,
        routes: [...proof.routes],
        cues: proof.cues.length ? proof.cues : undefined,
        zooms: proof.zooms.length ? proof.zooms : undefined,
        criteria: proof.criteria.length ? proof.criteria : undefined,
        shots: proof.shots,
      };
      writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2));
      const gate = signedIn ? GATES.find(([re]) => re.test(path)) : undefined;
      if (gate) throw new Error(`the dashboard sent this flow to ${gate[1]}.`);
    },
    { auto: true },
  ],
});

export { expect };
