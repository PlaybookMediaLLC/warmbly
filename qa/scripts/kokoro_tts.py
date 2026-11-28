#!/usr/bin/env python3
"""Local Kokoro ONNX text-to-speech helper for Warmbly narrated PR evidence."""

import argparse
import hashlib
import inspect
import math
import os
import re
import sys
import urllib.request
from pathlib import Path

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
MODEL_SHA256 = "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"
VOICES_SHA256 = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"
DOWNLOAD_TIMEOUT_SEC = 60
VOICE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")
MAX_BLEND_PARTS = 8

# Spoken-only pronunciation fixes for engineering terms Kokoro's phonemizer otherwise misreads.
# On-screen captions and transcripts always preserve the original spelling.
SPEECH_REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b1920\s*[x×]\s*1080\b", re.IGNORECASE), "nineteen twenty by ten eighty"),
    (re.compile(r"\b1080p\b", re.IGNORECASE), "ten eighty p"),
    (re.compile(r"\bH\.?264\b", re.IGNORECASE), "H two sixty four"),
    (re.compile(r"\bCI/CD\b"), "C I C D"),
    (re.compile(r"\bQA\b"), "Q A"),
    (re.compile(r"\bCI\b"), "C I"),
    (re.compile(r"\bCLI\b"), "C L I"),
    (re.compile(r"\bAAC\b"), "A A C"),
    (re.compile(r"\b2FA\b", re.IGNORECASE), "two F A"),
    (re.compile(r"\bIMAP\b"), "eye-map"),
    (re.compile(r"\bSaaS\b", re.IGNORECASE), "sass"),
    (re.compile(r"\bPostgreSQL\b", re.IGNORECASE), "post-gress Q L"),
    (re.compile(r"\bPostgres\b", re.IGNORECASE), "post-gress"),
    (re.compile(r"\bRedis\b", re.IGNORECASE), "red-iss"),
    (re.compile(r"\btsconfig\b", re.IGNORECASE), "T S config"),
]


def normalize_for_speech(text: str) -> str:
    spoken = re.sub(r"\s+", " ", text).strip()
    for pattern, replacement in SPEECH_REPLACEMENTS:
        spoken = pattern.sub(replacement, spoken)
    return spoken


def parse_bounded_float(raw: str | None, fallback: float, name: str, lo: float, hi: float) -> float:
    if raw is None or raw.strip() == "":
        return fallback
    try:
        val = float(raw)
    except ValueError as exc:
        raise ValueError(f"invalid {name} {raw!r}: expected a finite number in [{lo}, {hi}]") from exc
    if not math.isfinite(val) or val < lo or val > hi:
        raise ValueError(f"invalid {name} {raw!r}: must be finite and within [{lo}, {hi}]")
    return val


def default_model_dir() -> Path:
    env_dir = os.environ.get("QA_KOKORO_MODEL_DIR")
    if env_dir:
        return Path(env_dir)
    cache_home = os.environ.get("XDG_CACHE_HOME", os.path.join(Path.home(), ".cache"))
    return Path(cache_home) / "warmbly-tts" / "kokoro"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def verify_sha256(path: Path, expected: str) -> None:
    actual = sha256_file(path)
    if actual != expected:
        raise ValueError(
            f"SHA-256 mismatch for {path.name}: expected {expected}, got {actual}"
        )


def download_file(url: str, dest: Path, expected_sha256: str) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f"{dest.name}.{os.getpid()}.tmp")
    print(f"downloading {dest.name}...", file=sys.stderr)
    h = hashlib.sha256()
    try:
        with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SEC) as resp, tmp.open("wb") as out:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                h.update(chunk)
                out.write(chunk)
        actual = h.hexdigest()
        if actual != expected_sha256:
            raise ValueError(
                f"SHA-256 mismatch downloading {dest.name}: expected {expected_sha256}, got {actual}"
            )
        tmp.replace(dest)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def ensure_models(model_dir: Path, allow_download: bool, verify_existing: bool = False) -> tuple[Path, Path]:
    assets = [
        (model_dir / "kokoro-v1.0.onnx", MODEL_URL, MODEL_SHA256),
        (model_dir / "voices-v1.0.bin", VOICES_URL, VOICES_SHA256),
    ]
    for path, url, digest in assets:
        if not path.exists():
            if not allow_download:
                raise FileNotFoundError(
                    f"Kokoro asset missing at {path}. Run: python3 scripts/kokoro_tts.py --download-models"
                )
            download_file(url, path, digest)
        elif verify_existing:
            verify_sha256(path, digest)
    return assets[0][0], assets[1][0]


def resolve_voice(kokoro, voice_spec: str):
    """Resolves either a single Kokoro voice name or a weighted blend like 'af_heart:0.7,af_bella:0.3'."""
    spec = (voice_spec or "").strip()
    if not spec:
        raise ValueError("voice specification cannot be empty")
    raw_parts = spec.split(",")
    if len(raw_parts) > MAX_BLEND_PARTS:
        raise ValueError(f"voice blend cannot exceed {MAX_BLEND_PARTS} parts")
    if len(raw_parts) == 1 and ":" not in raw_parts[0]:
        name = raw_parts[0].strip()
        if not VOICE_NAME_RE.match(name):
            raise ValueError(f"invalid voice name {name!r}")
        if name not in kokoro.voices:
            raise ValueError(f"unknown Kokoro voice {name!r}")
        return name

    blended = None
    total_weight = 0.0
    for raw_part in raw_parts:
        part = raw_part.strip()
        if not part:
            raise ValueError(f"empty segment in voice blend {voice_spec!r}")
        if ":" in part:
            name, weight_str = part.split(":", 1)
            if not weight_str.strip():
                raise ValueError(f"missing voice weight for {name!r}")
            weight = parse_bounded_float(weight_str, -1.0, f"voice weight for {name!r}", 1e-6, 1.0)
        else:
            name, weight = part, 1.0
        name = name.strip()
        if not VOICE_NAME_RE.match(name):
            raise ValueError(f"invalid voice name {name!r}")
        if name not in kokoro.voices:
            raise ValueError(f"unknown Kokoro voice {name!r}")
        style = kokoro.get_voice_style(name)
        blended = style * weight if blended is None else blended + (style * weight)
        total_weight += weight
    if blended is None or not math.isfinite(total_weight) or total_weight <= 0:
        raise ValueError(f"invalid voice specification: {voice_spec!r}")
    return blended / total_weight


def apply_natural_edges(samples, sample_rate: int):
    """Applies a gentle 15ms cosine fade-in/out and 60ms trailing room breath to prevent clipped endings."""
    import numpy as np

    audio = np.asarray(samples, dtype=np.float32)
    if audio.size == 0:
        return audio
    fade_len = min(int(sample_rate * 0.015), audio.size // 4)
    if fade_len > 1:
        ramp = 0.5 * (1.0 - np.cos(np.linspace(0.0, np.pi, fade_len, dtype=np.float32)))
        audio = audio.copy()
        audio[:fade_len] *= ramp
        audio[-fade_len:] *= ramp[::-1]
    pad = np.zeros(int(sample_rate * 0.06), dtype=np.float32)
    return np.concatenate([audio, pad])


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize natural human speech with local Kokoro ONNX.")
    parser.add_argument("--text", help="Text to synthesize")
    parser.add_argument("--text-stdin", action="store_true", help="Read text to synthesize from stdin")
    parser.add_argument("--out", help="Output WAV path")
    parser.add_argument("--voice", default=None)
    parser.add_argument("--speed", default=None)
    parser.add_argument("--sentence-pause", default=None)
    parser.add_argument("--clause-pause", default=None)
    parser.add_argument("--lang", default=None)
    parser.add_argument("--model-dir", default=str(default_model_dir()))
    parser.add_argument("--download-models", action="store_true", help="Download and verify Kokoro v1.0 model files")
    parser.add_argument("--check", action="store_true", help="Verify kokoro_onnx and model SHA-256 digests")
    args = parser.parse_args()

    model_dir = Path(args.model_dir)

    try:
        from kokoro_onnx import Kokoro
        import soundfile as sf
    except ImportError as exc:
        print(
            f"kokoro_onnx or soundfile not installed ({exc}). Install with: pip install kokoro-onnx soundfile",
            file=sys.stderr,
        )
        return 2

    if args.download_models:
        model_path, voices_path = ensure_models(model_dir, allow_download=True, verify_existing=True)
        print(f"ok: {model_path} ({model_path.stat().st_size} bytes), {voices_path} ({voices_path.stat().st_size} bytes)")
        return 0

    if args.check:
        try:
            model_path, voices_path = ensure_models(model_dir, allow_download=False, verify_existing=True)
            print(f"ok: {model_path}, {voices_path}")
            return 0
        except (FileNotFoundError, ValueError) as exc:
            print(str(exc), file=sys.stderr)
            return 3

    text = sys.stdin.read() if args.text_stdin else (args.text or "")
    text = normalize_for_speech(text)
    if not text or not args.out:
        parser.error("--text (or --text-stdin) and --out are required unless --check or --download-models is set")

    try:
        voice_spec = (args.voice if args.voice is not None else os.environ.get("QA_TTS_VOICE") or "af_heart").strip()
        speed = parse_bounded_float(
            args.speed if args.speed is not None else os.environ.get("QA_TTS_SPEED"),
            0.98,
            "speed",
            0.5,
            2.0,
        )
        sentence_pause = parse_bounded_float(
            args.sentence_pause if args.sentence_pause is not None else os.environ.get("QA_TTS_SENTENCE_PAUSE"),
            0.32,
            "sentence-pause",
            0.0,
            2.0,
        )
        clause_pause = parse_bounded_float(
            args.clause_pause if args.clause_pause is not None else os.environ.get("QA_TTS_CLAUSE_PAUSE"),
            0.14,
            "clause-pause",
            0.0,
            2.0,
        )
        lang = (args.lang if args.lang is not None else os.environ.get("QA_TTS_LANG") or "en-us").strip()
    except ValueError as exc:
        parser.error(str(exc))

    allow_auto = os.environ.get("QA_KOKORO_AUTO_DOWNLOAD", "0") == "1"
    model_path, voices_path = ensure_models(model_dir, allow_download=allow_auto, verify_existing=False)

    kokoro = Kokoro(str(model_path), str(voices_path))
    try:
        voice = resolve_voice(kokoro, voice_spec)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 4

    create_params = inspect.signature(kokoro.create).parameters
    extra_kwargs = {}
    if "sentence_pause" in create_params:
        extra_kwargs["sentence_pause"] = sentence_pause
    if "clause_pause" in create_params:
        extra_kwargs["clause_pause"] = clause_pause

    samples, sample_rate = kokoro.create(text, voice=voice, speed=speed, lang=lang, **extra_kwargs)
    samples = apply_natural_edges(samples, sample_rate)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), samples, sample_rate, subtype="PCM_16")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
