#!/usr/bin/env python3
"""Subset the two CJK display fonts to the glyphs the site can actually show
and write WOFF2 versions into site/vendor/fonts.

The original SEGA_MARUGOTHICDB.ttf (4 MB) and MO-UDShinGoSCGb4-Reg.otf (7.7 MB)
are kept in site/tools/font-source/ for rebuilds only; they are not deployed.
The character set is collected from the built catalog plus the UI sources
(index.html, app.js, styles.css), so every collection name / description / UI
label keeps using the original typeface. Characters a source font never had
are not invented: they already fell back to system fonts before.

Dependencies: fonttools[woff] (fontTools + brotli), bundled in
site/tools/.pipdeps when present.

Usage:
    python site/tools/build_fonts.py
    python site/tools/build_fonts.py --check   # only report coverage/size
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
SITE_DIR = TOOLS_DIR.parent
BUNDLED_DEPS = TOOLS_DIR / ".pipdeps"
if BUNDLED_DEPS.is_dir() and str(BUNDLED_DEPS) not in sys.path:
    sys.path.insert(0, str(BUNDLED_DEPS))

SOURCE_DIR = TOOLS_DIR / "font-source"
OUT_DIR = SITE_DIR / "vendor" / "fonts"
CATALOG = SITE_DIR / "data" / "catalog.json"

FONTS = [
    # (source file, output woff2)
    ("SEGA_MARUGOTHICDB.ttf", "SEGA_MARUGOTHICDB.woff2"),
    ("MO-UDShinGoSCGb4-Reg.otf", "MO-UDShinGoSCGb4-Reg.woff2"),
]

# Extra punctuation / symbols that UI feedback or future labels may use even
# if they are not in today's catalog. Only glyphs present in a font are kept.
EXTRA_SYMBOLS = (
    "\u3000、。，．・：；？！゛゜´｀¨＾￣＿ヽヾゝゞ〃仝々〆〇ー―‐／＼～∥｜…‥‘’“”（）〔〕［］｛｝〈〉《》「」『』【】＋－±×÷＝≠＜＞≦≧∞∴♂♀°′″℃￥＄¢£％＃＆＊＠§☆★○●◎◇◆□■△▲▽▼※〒→←↑↓〓"
    "←→↑↓✓✔✕✖★☆♪♫♡♥❤⚠⏳⏸▶◀■□●○◆◇"
)


def collect_chars(catalog: Path, site_dir: Path) -> set[str]:
    chars: set[str] = {chr(c) for c in range(0x20, 0x7F)}
    chars.update(EXTRA_SYMBOLS)

    def walk(value) -> None:
        if isinstance(value, str):
            chars.update(value)
        elif isinstance(value, dict):
            for child in value.values():
                walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(json.loads(catalog.read_text(encoding="utf-8")))
    for name in ("index.html", "app.js", "styles.css"):
        path = site_dir / name
        if path.is_file():
            chars.update(path.read_text(encoding="utf-8"))
    return {ch for ch in chars if ord(ch) >= 0x20 and ch not in "\r\n\t"}


def build_font(source: Path, target: Path, chars: set[str], check_only: bool) -> bool:
    from fontTools import subset
    from fontTools.ttLib import TTFont

    if check_only:
        if not target.is_file():
            print(f"[font] {target.name} missing")
            return False
        out = TTFont(str(target), lazy=True)
        out_cmap = out.getBestCmap()
        out.close()
        covered = sum(1 for ch in chars if ord(ch) in out_cmap)
        print(
            f"[font] {target.name}: {target.stat().st_size / 1024:.0f} KB, "
            f"maps {covered} of {len(chars)} collected chars"
        )
        return covered > 0

    full = TTFont(str(source), lazy=True)
    cmap = full.getBestCmap()
    usable = "".join(sorted(ch for ch in chars if ord(ch) in cmap))
    missing = sorted(ch for ch in chars if ord(ch) not in cmap and ord(ch) > 0x7F)
    full.close()

    options = subset.Options()
    options.flavor = "woff2"
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.layout_features = ["*"]
    options.recalc_timestamp = False

    started = time.time()
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=usable)
    subsetter.subset(font)
    target.parent.mkdir(parents=True, exist_ok=True)
    subset.save_font(font, str(target), options)
    font.close()

    # verify that every used codepoint is still mapped
    out = TTFont(str(target), lazy=True)
    out_cmap = out.getBestCmap()
    out.close()
    lost = [ch for ch in usable if ord(ch) not in out_cmap]
    before = source.stat().st_size
    after = target.stat().st_size
    print(
        f"[font] {source.name} {before / 1024 / 1024:.2f} MB -> {target.name} {after / 1024:.0f} KB "
        f"({after / before * 100:.1f}%), glyph chars {len(usable)}, "
        f"not in source font {len(missing)}, lost after subset {len(lost)}, {time.time() - started:.1f}s"
    )
    return not lost


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--catalog", type=Path, default=CATALOG)
    parser.add_argument("--site-dir", type=Path, default=SITE_DIR)
    parser.add_argument("--source-dir", type=Path, default=SOURCE_DIR)
    parser.add_argument("--out-dir", type=Path, default=OUT_DIR)
    parser.add_argument("--check", action="store_true", help="Only verify existing WOFF2 files")
    args = parser.parse_args()

    try:
        import fontTools  # noqa: F401
        import brotli  # noqa: F401
    except ImportError:
        print(
            "[warn] fontTools/brotli not available; keeping existing WOFF2 fonts. "
            "Install with: python -m pip install 'fonttools[woff]'",
            file=sys.stderr,
        )
        return 0

    if not args.catalog.is_file():
        print(f"[warn] {args.catalog} not found; run build_catalog.py first", file=sys.stderr)
        return 0

    chars = collect_chars(args.catalog, args.site_dir)
    print(f"[font] charset: {len(chars)} characters from catalog + UI sources")
    ok = True
    for source_name, target_name in FONTS:
        source = args.source_dir / source_name
        target = args.out_dir / target_name
        if not source.is_file():
            if args.check and target.is_file():
                ok = build_font(source, target, chars, True) and ok
            else:
                print(f"[warn] font source {source} missing; keeping {target_name}")
            continue
        ok = build_font(source, target, chars, args.check) and ok
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
