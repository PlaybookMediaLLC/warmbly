#!/usr/bin/env python3
"""Local Kokoro ONNX text-to-speech helper for Warmbly narrated PR evidence."""

import argparse
import hashlib
import os
import sys
import urllib.request
from pathlib import Path

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx"
MODEL_SHA256 = "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"
VOICES_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"
VOICES_SHA256 = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"
DOWNLOAD_TIMEOUT_SEC = 60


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


def main() -> int:
    parser = argparse.ArgumentParser(description="Synthesize speech with local Kokoro ONNX.")
    parser.add_argument("--text", help="Text to synthesize")
    parser.add_argument("--text-stdin", action="store_true", help="Read text to synthesize from stdin")
    parser.add_argument("--out", help="Output WAV path")
    parser.add_argument("--voice", default=os.environ.get("QA_TTS_VOICE", "af_heart"))
    parser.add_argument("--speed", type=float, default=float(os.environ.get("QA_TTS_SPEED", "1.05")))
    parser.add_argument("--lang", default=os.environ.get("QA_TTS_LANG", "en-us"))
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
    text = text.strip()
    if not text or not args.out:
        parser.error("--text (or --text-stdin) and --out are required unless --check or --download-models is set")

    allow_auto = os.environ.get("QA_KOKORO_AUTO_DOWNLOAD", "0") == "1"
    model_path, voices_path = ensure_models(model_dir, allow_download=allow_auto, verify_existing=False)

    kokoro = Kokoro(str(model_path), str(voices_path))
    samples, sample_rate = kokoro.create(text, voice=args.voice, speed=args.speed, lang=args.lang)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), samples, sample_rate, subtype="PCM_16")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
