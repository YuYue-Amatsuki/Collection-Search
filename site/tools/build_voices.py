#!/usr/bin/env python3
"""Decode maimai DX (Sinmai) partner voice banks into web-playable MP3 files.

Pipeline
    Voice_Partner_0000NN.acb/.awb  (CRIWARE ACB + AFS2 wave bank, HCA "cipher 56")
      -> hca2wav.exe  (vgmstream's clHCA decoder, key 7F4551499DF55E68)
      -> ffmpeg       (mono 48 kbps MP3)
      -> site/assets/partner-voice/<partner id>/<cue name>.mp3

Cue names come from the ACB (@UTF tables). A cue that references several
waveforms (random sequence) produces <cue>-1.mp3, <cue>-2.mp3, ...

Usage
    python site/tools/build_voices.py                 # all partners in catalog
    python site/tools/build_voices.py --partners 27 33
    python site/tools/build_voices.py --skip-existing # only new banks

Requirements: site/tools/hca/hca2wav.exe (see build_hca.bat) and ffmpeg
(found in PATH, or pass --ffmpeg).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
SITE_DIR = TOOLS_DIR.parent
sys.path.insert(0, str(TOOLS_DIR))
from cri_utf import Acb, read_afs2  # noqa: E402

DEFAULT_SOUND_DATA = Path(
    r"C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets\A000\SoundData"
)
DEFAULT_KEY = "7F4551499DF55E68"
HCA2WAV = TOOLS_DIR / "hca" / "hca2wav.exe"
OUTPUT_ROOT = SITE_DIR / "assets" / "partner-voice"
WORK_ROOT = TOOLS_DIR / ".voice-work"
CACHE_PATH = TOOLS_DIR / ".voice-cache.json"
SILENCE_DB = -60.0  # clips whose peak falls below this are treated as silent
# Voice ids that partner 17/22/26/27/29/33/34 only ship as placeholders (reusing
# another character's recording) or without any audio. They are not exported.
PLACEHOLDER_PARTNERS = {17, 22, 26, 27, 29, 33, 34}
PLACEHOLDER_RANGES = [
    (80, 88), (103, 104), (109, 109), (113, 113), (151, 153), (155, 155),
    (157, 159), (187, 188), (190, 206), (209, 210), (222, 222), (243, 245),
    (253, 254),
]
# Partner-specific placeholders on top of the shared list.
PLACEHOLDER_EXTRA = {33: [(265, 265)]}
for _pid in (22, 26, 27, 33, 34):
    PLACEHOLDER_EXTRA.setdefault(_pid, []).extend([(133, 133), (246, 248)])


def is_placeholder(partner_id: int, cue_name: str) -> bool:
    ranges = PLACEHOLDER_RANGES if partner_id in PLACEHOLDER_PARTNERS else []
    ranges = ranges + PLACEHOLDER_EXTRA.get(partner_id, [])
    if not ranges or not cue_name.startswith("VO_"):
        return False
    try:
        number = int(cue_name[3:])
    except ValueError:
        return False
    return any(low <= number <= high for low, high in ranges)


def wav_peak_db(wav: Path) -> float:
    """Peak level of a 16-bit WAV in dBFS (pure Python, no numpy needed)."""
    import array
    import wave

    with wave.open(str(wav), "rb") as handle:
        frames = handle.readframes(handle.getnframes())
    samples = array.array("h", frames)
    if not samples:
        return -120.0
    peak = max(abs(v) for v in samples)
    if peak == 0:
        return -120.0
    import math

    return 20 * math.log10(peak / 32768.0)
FFMPEG_CANDIDATES = [
    "ffmpeg",
    r"C:\Program Files (x86)\MarukoToolbox\tools\ffmpeg.exe",
    r"C:\Program Files\oopz\ffmpeg.exe",
]


def find_ffmpeg(explicit: str | None) -> str:
    if explicit:
        return explicit
    for candidate in FFMPEG_CANDIDATES:
        if shutil.which(candidate) or Path(candidate).is_file():
            return candidate
    raise SystemExit("ffmpeg not found; install it or pass --ffmpeg <path>")


def load_cache() -> dict:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except ValueError:
            pass
    return {}


def save_cache(cache: dict) -> None:
    CACHE_PATH.write_text(json.dumps(cache, indent=1), encoding="utf-8")


def decode_bank(ffmpeg: str, awb: Path, acb: Path, partner_id: int, key: str, cache: dict, skip_existing: bool) -> list[str]:
    """Decode one partner bank; returns list of produced mp3 relative paths."""
    out_dir = OUTPUT_ROOT / str(partner_id)
    stamp = f"{awb.stat().st_size}:{awb.stat().st_mtime_ns}"
    wav_dir = WORK_ROOT / f"{partner_id}"
    cue_map = acb.stat().st_mtime_ns
    if skip_existing and cache.get(str(partner_id)) == f"{stamp}:{cue_map}" and out_dir.is_dir():
        print(f"[voice] partner {partner_id}: up to date")
        return sorted(str(p.relative_to(OUTPUT_ROOT)) for p in out_dir.glob("*.mp3"))
    if out_dir.exists():
        shutil.rmtree(out_dir)
    if wav_dir.exists():
        shutil.rmtree(wav_dir)
    wav_dir.mkdir(parents=True)
    out_dir.mkdir(parents=True)

    # wave id -> AWB stream index (AFS2 id list is per stream)
    count, ids, _offsets = read_afs2(awb)
    id_to_stream = {wave_id: i for i, wave_id in enumerate(ids)}

    result = subprocess.run(
        [str(HCA2WAV), str(awb), str(wav_dir), key],
        capture_output=True,
        text=True,
    )
    bad = [line for line in result.stdout.splitlines() if "status=0" not in line]
    if result.returncode != 0 or not any(wav_dir.glob("*.wav")):
        raise RuntimeError(f"hca2wav failed for {awb.name}: {result.returncode} {result.stderr[:200]}")
    if bad:
        print(f"[warn] {awb.name}: {len(bad)} streams failed: {bad[:3]}")

    produced: list[str] = []
    skipped_silent: list[str] = []
    skipped_placeholder: list[str] = []
    cues = Acb(acb).cues()
    for name, _cue_index, wave_ids in cues:
        if is_placeholder(partner_id, name):
            skipped_placeholder.append(name)
            continue
        streams = [id_to_stream.get(w, w) for w in wave_ids]
        if not streams:
            continue
        multi = len(streams) > 1
        for k, stream in enumerate(streams, start=1):
            wav = wav_dir / f"{stream:03d}.wav"
            if not wav.exists():
                print(f"[warn] partner {partner_id} cue {name}: stream {stream} missing")
                continue
            peak_db = wav_peak_db(wav)
            if peak_db < SILENCE_DB:
                skipped_silent.append(name if len(streams) == 1 else f"{name}-{k}")
                continue
            mp3_name = f"{name}-{k}.mp3" if multi else f"{name}.mp3"
            mp3 = out_dir / mp3_name
            subprocess.run(
                [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                    "-i", str(wav), "-ac", "1", "-ar", "48000",
                    "-codec:a", "libmp3lame", "-b:a", "48k", "-q:a", "9",
                    str(mp3),
                ],
                check=True,
            )
            produced.append(str(mp3.relative_to(OUTPUT_ROOT)))
    shutil.rmtree(wav_dir, ignore_errors=True)
    cache[str(partner_id)] = f"{stamp}:{cue_map}"
    total = sum(p.stat().st_size for p in out_dir.glob("*.mp3"))
    message = f"[voice] partner {partner_id}: {len(produced)} clips, {total / 1024:.0f} KB"
    if skipped_placeholder:
        message += f"; {len(skipped_placeholder)} placeholder cues skipped"
    if skipped_silent:
        message += f"; silent clips skipped: {' '.join(skipped_silent)}"
    print(message)
    return produced


def partner_ids(catalog: Path) -> list[int]:
    data = json.loads(catalog.read_text(encoding="utf-8"))
    return [item["id"] for item in data["items"]["partner"]]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sound-data", type=Path, default=DEFAULT_SOUND_DATA)
    parser.add_argument("--catalog", type=Path, default=SITE_DIR / "data" / "catalog.json")
    parser.add_argument("--partners", type=int, nargs="+", default=None)
    parser.add_argument("--ffmpeg", default=None)
    parser.add_argument("--key", default=DEFAULT_KEY)
    parser.add_argument("--skip-existing", action="store_true")
    parser.add_argument("--force", action="store_true", help="Re-decode every bank even if unchanged")
    args = parser.parse_args()

    if not HCA2WAV.is_file():
        print(f"[ERROR] {HCA2WAV} missing; compile it with site/tools/build_hca.bat", file=sys.stderr)
        return 2
    ffmpeg = find_ffmpeg(args.ffmpeg)
    ids = args.partners or partner_ids(args.catalog)
    cache = load_cache()
    skip_existing = args.skip_existing and not args.force
    for partner_id in ids:
        stem = f"Voice_Partner_{partner_id:06d}"
        awb = args.sound_data / f"{stem}.awb"
        acb = args.sound_data / f"{stem}.acb"
        if not awb.is_file() or not acb.is_file():
            print(f"[warn] {stem}: bank not found, skipped")
            continue
        decode_bank(ffmpeg, awb, acb, partner_id, args.key, cache, skip_existing)
    save_cache(cache)
    if WORK_ROOT.exists() and not any(WORK_ROOT.iterdir()):
        WORK_ROOT.rmdir()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
