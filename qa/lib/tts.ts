import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ARTIFACTS, QA_DIR } from "./env.ts";
import { assertNoSecrets } from "./evidence.ts";

export type TtsProvider = "kokoro" | "openai" | "elevenlabs" | "espeak";

export type SpeechResult = {
  provider: TtsProvider;
  voice: string;
  audioFile: string;
  durationMs: number;
};

const CACHE_DIR = join(ARTIFACTS, "tts-cache");
const KOKORO_SCRIPT = join(QA_DIR, "scripts", "kokoro_tts.py");
const VOICE_RE = /^[A-Za-z0-9_.-]+$/;

export function configuredTtsProvider(): TtsProvider {
  const raw = (process.env.QA_TTS_PROVIDER ?? "kokoro").toLowerCase();
  if (raw === "kokoro" || raw === "openai" || raw === "elevenlabs" || raw === "espeak") return raw;
  throw new Error(`unsupported QA_TTS_PROVIDER "${raw}" (expected kokoro, openai, elevenlabs, or espeak)`);
}

export function configuredVoice(provider: TtsProvider): string {
  const voice =
    process.env.QA_TTS_VOICE ??
    (provider === "kokoro"
      ? "af_heart"
      : provider === "openai"
        ? "alloy"
        : provider === "elevenlabs"
          ? (process.env.ELEVENLABS_VOICE_ID ?? "EXAVITQu4vr4xnSDxMaL")
          : "en-us");
  if (!VOICE_RE.test(voice)) {
    throw new Error(`invalid TTS voice "${voice}" (must match ${VOICE_RE})`);
  }
  return voice;
}

export function checkKokoro(): { ok: boolean; detail: string } {
  const res = spawnSync("python3", ["-B", KOKORO_SCRIPT, "--check"], { encoding: "utf8" });
  const detail = `${res.stdout ?? ""}${res.stderr ?? ""}`.trim();
  return { ok: res.status === 0, detail };
}

function isCloudProvider(provider: TtsProvider): boolean {
  return provider === "openai" || provider === "elevenlabs";
}

function execAsync(
  cmd: string,
  args: string[],
  stdinText?: string,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: [stdinText !== undefined ? "pipe" : "ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    if (stdinText !== undefined && child.stdin) {
      child.stdin.end(stdinText);
    }
  });
}

// Synthesizes a narration cue to a local WAV file and measures its exact duration.
export async function synthesizeSpeech(
  text: string,
  destFile: string,
  opts: { provider?: TtsProvider; voice?: string; speed?: number } = {},
): Promise<SpeechResult> {
  const cleanText = text.replace(/\s+/g, " ").trim();
  if (!cleanText) throw new Error("narration text cannot be empty");
  assertNoSecrets(cleanText, "TTS narration");

  const requested = opts.provider ?? configuredTtsProvider();
  const speed = opts.speed ?? Number(process.env.QA_TTS_SPEED ?? 1.05);
  if (!Number.isFinite(speed) || speed < 0.5 || speed > 2.5) {
    throw new Error(`invalid QA_TTS_SPEED "${process.env.QA_TTS_SPEED ?? speed}" (expected finite number between 0.5 and 2.5)`);
  }

  const providers: TtsProvider[] = [requested];
  // Local fallback stays strictly local (espeak) unless an explicit cloud fallback is configured.
  if (requested === "kokoro" && process.env.QA_TTS_ALLOW_FALLBACK === "1") {
    providers.push("espeak");
  }
  const cloudFallback = (process.env.QA_TTS_CLOUD_FALLBACK ?? "").toLowerCase();
  if (cloudFallback && (cloudFallback === "openai" || cloudFallback === "elevenlabs") && !providers.includes(cloudFallback)) {
    providers.push(cloudFallback);
  }

  let lastError = "";
  for (const provider of providers) {
    const voice = opts.voice ?? configuredVoice(provider);
    if (!VOICE_RE.test(voice)) throw new Error(`invalid TTS voice "${voice}"`);
    if (isCloudProvider(provider) && process.env.QA_TTS_ALLOW_CLOUD !== "1") {
      lastError = `${provider}: cloud TTS requires explicit QA_TTS_ALLOW_CLOUD=1 opt-in`;
      continue;
    }

    const cacheKey = createHash("sha256")
      .update(JSON.stringify({ provider, voice, speed, text: cleanText }))
      .digest("hex")
      .slice(0, 24);
    mkdirSync(CACHE_DIR, { recursive: true });
    const cached = join(CACHE_DIR, `${provider}-${cacheKey}.wav`);

    try {
      if (!existsSync(cached)) {
        if (isCloudProvider(provider)) {
          console.warn(`tts: synthesizing cue via explicitly enabled cloud provider "${provider}"`);
        }
        const tmp = `${cached}.${process.pid}.${Date.now()}.tmp.wav`;
        try {
          await renderWithProvider(provider, cleanText, tmp, voice, speed);
          // Validate header and duration before committing into the shared disk cache.
          wavDurationMs(tmp);
          renameSync(tmp, cached);
        } catch (err) {
          rmSync(tmp, { force: true });
          throw err;
        }
      }
      copyFileSync(cached, destFile);
      const durationMs = wavDurationMs(destFile);
      return { provider, voice, audioFile: destFile, durationMs };
    } catch (err) {
      lastError = `${provider}: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  throw new Error(`TTS synthesis failed (${lastError})`);
}

async function renderWithProvider(
  provider: TtsProvider,
  text: string,
  outWav: string,
  voice: string,
  speed: number,
): Promise<void> {
  if (provider === "kokoro") {
    const res = await execAsync(
      "python3",
      ["-B", KOKORO_SCRIPT, "--text-stdin", "--out", outWav, "--voice", voice, "--speed", String(speed)],
      text,
    );
    if (res.status !== 0) {
      throw new Error((res.stderr || res.stdout || `exit ${res.status}`).trim());
    }
    return;
  }

  if (provider === "espeak") {
    const wpm = Math.round(165 * speed);
    const res = await execAsync("espeak-ng", ["-v", voice, "-s", String(wpm), "-w", outWav, "--", text]);
    if (res.status !== 0) {
      throw new Error((res.stderr || `espeak-ng exit ${res.status}`).trim());
    }
    return;
  }

  if (provider === "openai") {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("OPENAI_API_KEY is not set for cloud TTS fallback");
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.QA_OPENAI_TTS_MODEL ?? "gpt-4o-mini-tts", voice, input: text, response_format: "wav", speed }),
    });
    if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}: ${await res.text()}`);
    writeFileSync(outWav, Buffer.from(await res.arrayBuffer()));
    return;
  }

  if (provider === "elevenlabs") {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) throw new Error("ELEVENLABS_API_KEY is not set for cloud TTS fallback");
    const mp3File = `${outWav}.mp3`;
    try {
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}`, {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "xi-api-key": apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify({ text, model_id: process.env.QA_ELEVENLABS_MODEL ?? "eleven_turbo_v2_5" }),
      });
      if (!res.ok) throw new Error(`ElevenLabs TTS HTTP ${res.status}: ${await res.text()}`);
      writeFileSync(mp3File, Buffer.from(await res.arrayBuffer()));
      const conv = await execAsync("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "mp3",
        "-i",
        mp3File,
        "-ar",
        "24000",
        "-ac",
        "1",
        outWav,
      ]);
      if (conv.status !== 0) throw new Error(`ffmpeg decode failed: ${conv.stderr}`);
    } finally {
      rmSync(mp3File, { force: true });
    }
  }
}

// Parses a RIFF/WAVE header to compute exact duration in milliseconds, clamping streaming 0xFFFFFFFF sizes.
export function wavDurationMs(file: string): number {
  const buf = readFileSync(file);
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`${file} is not a valid WAV file`);
  }
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt " && offset + 20 <= buf.length) {
      byteRate = buf.readUInt32LE(offset + 16);
    } else if (id === "data") {
      const remaining = Math.max(0, buf.length - (offset + 8));
      dataSize = size === 0 || size === 0xffffffff || size > remaining ? remaining : size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (!byteRate || !dataSize) throw new Error(`could not determine WAV duration for ${file}`);
  return Math.ceil((dataSize / byteRate) * 1000);
}
