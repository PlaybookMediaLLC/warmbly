import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUN_DIR } from "./env.ts";
import { probeVideo, writeAss, writeSrt, writeTranscript, writeVtt } from "./evidence.ts";
import { releaseRecordingLock } from "./lock.ts";
import type { FlowMeta } from "./proof.ts";
import { encodeFrames } from "./recorder.ts";

// Runs after the workers, and their browser, have exited: encodes each flow's frames one at a time.
export default async function globalTeardown(): Promise<void> {
  try {
    if (!existsSync(RUN_DIR)) return;
    for (const entry of readdirSync(RUN_DIR, { withFileTypes: true })) {
      const flowDir = join(RUN_DIR, entry.name);
      const metaFile = join(flowDir, "meta.json");
      if (!entry.isDirectory() || !existsSync(metaFile)) continue;
      const meta = JSON.parse(readFileSync(metaFile, "utf8")) as FlowMeta;

      if (!meta.trace && meta.traceSrc && existsSync(meta.traceSrc)) {
        const dest = join(flowDir, "trace.zip");
        copyFileSync(meta.traceSrc, dest);
        meta.trace = dest;
      }

      if (!meta.frames) {
        writeFileSync(metaFile, JSON.stringify(meta, null, 2));
        continue;
      }

      const out = join(flowDir, "video.mp4");
      const cues = meta.cues ?? [];
      let rawOut: string | undefined;
      let captionsSrt: string | undefined;
      let captionsVtt: string | undefined;
      let captionsAss: string | undefined;
      let transcript: string | undefined;

      if (cues.length > 0) {
        rawOut = join(flowDir, "raw.mp4");
        captionsSrt = join(flowDir, "captions.srt");
        captionsVtt = join(flowDir, "captions.vtt");
        captionsAss = join(flowDir, "captions.ass");
        transcript = join(flowDir, "transcript.txt");
        writeSrt(captionsSrt, cues);
        writeVtt(captionsVtt, cues);
        writeAss(captionsAss, cues);
        writeTranscript(transcript, cues);
        writeFileSync(join(flowDir, "narration.json"), JSON.stringify(cues, null, 2));
      }

      const started = Date.now();
      await encodeFrames(meta.frames, out, { rawOut, cues, zooms: meta.zooms, captionsAss, captionsSrt });
      meta.video = out;
      meta.rawVideo = rawOut;
      meta.captionsSrt = captionsSrt;
      meta.captionsVtt = captionsVtt;
      meta.captionsAss = captionsAss;
      meta.transcript = transcript;
      meta.probe = probeVideo(out);
      meta.frames = undefined;
      writeFileSync(metaFile, JSON.stringify(meta, null, 2));
      const audioTag = meta.probe.hasAudio ? ` + ${meta.probe.audioCodec}` : "";
      console.log(
        `encoded ${entry.name}/video.mp4 (${meta.probe.width}x${meta.probe.height} ${meta.probe.videoCodec}${audioTag}, ${meta.probe.durationSec}s) in ${((Date.now() - started) / 1000).toFixed(1)}s`,
      );
    }
  } finally {
    releaseRecordingLock();
  }
}
