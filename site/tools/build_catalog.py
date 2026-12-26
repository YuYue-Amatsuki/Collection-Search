#!/usr/bin/env python3
"""Build the static catalog and optimized artwork for the SDGB collection site.

Data source: SDGB StreamingAssets/A000 and later update packs (A001, A005, ...).
Art source : game AssetBundleImages/**/*.ab (UnityFS bundles) read directly via
             UnityPy; no pre-extracted Sprite directory is required.

Pack overlay:
    All sibling pack directories matching ``A###`` are read in ascending order.
    A000 is the base; later packs override earlier XML files, CollectionGenre
    files, and AssetBundleImages bundles by item id. New items/bundles are added.
    Example layout:
        StreamingAssets/A000/...
        StreamingAssets/A001/icon/icon001234/Icon.xml
        StreamingAssets/A001/AssetBundleImages/icon/ui_icon_001234.ab
        StreamingAssets/A005/AssetBundleImages/icon/ui_icon_001234.ab

The generated catalog is the single source of truth for the single-page
collections site (SaltNet-style MDUI layout). Display names and description
text are copied from the XML tables without translation or whitespace trimming.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image

try:
    import UnityPy
except ImportError:  # Allows --skip-images builds without UnityPy installed.
    UnityPy = None


SITE_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = SITE_DIR.parent
DEFAULT_STREAMING_ROOT = Path(
    r"C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets"
)
DEFAULT_A000 = DEFAULT_STREAMING_ROOT / "A000"
PACK_DIR_RE = re.compile(r"^A\d{3}$")
OUTPUT_DATA = SITE_DIR / "data" / "catalog.json"
# Runtime payload split for the browser: tiny metadata + one file per category.
# The page only fetches the category it shows first and loads the rest on demand.
OUTPUT_META = SITE_DIR / "data" / "meta.json"
OUTPUT_CATEGORY_DIR = SITE_DIR / "data" / "categories"
OUTPUT_ASSETS = SITE_DIR / "assets"
ART_CACHE_PATH = SITE_DIR / "tools" / ".art-cache.json"
IMAGE_PIPELINE_VERSION = 2

CATEGORY_ORDER = ["title", "icon", "plate", "frame", "chara", "partner"]

CATEGORY_META = {
    "title": {
        "label": "称号",
        "icon": "title",
        "typeId": 2,
    },
    "icon": {
        "label": "头像",
        "icon": "face",
        "typeId": 3,
    },
    "plate": {
        "label": "姓名框",
        "icon": "badge",
        "typeId": 1,
    },
    "frame": {
        "label": "背景",
        "icon": "image",
        "typeId": 11,
    },
    "chara": {
        "label": "旅行伙伴",
        "icon": "groups",
        "typeId": 9,
    },
    "partner": {
        "label": "搭档",
        "icon": "auto_awesome",
        "typeId": 10,
    },
}

SOURCE_SPECS = {
    "title": ("title", "Title.xml", "title", "UI_Title"),
    "icon": ("icon", "Icon.xml", "icon", "UI_Icon"),
    "plate": ("plate", "Plate.xml", "plate", "UI_Plate"),
    "frame": ("frame", "Frame.xml", "frame", "UI_Frame"),
    "chara": ("chara", "Chara.xml", "chara", "UI_Chara"),
    "partner": ("partner", "Partner.xml", "partner", "UI_Partner"),
}

IMAGE_JOBS = {
    "icon": ("icons", 92, 4, (128, 128)),
    "plate": ("plates", 90, 5, (720, 116)),
    "frame": ("frames", 86, 5, (1080, 452)),
    "chara": ("chara", 88, 5, (512, 512)),
    "partner": ("partners", 92, 4, (128, 128)),
    "partner_full": ("partners-full", 88, 5, (512, 512)),
}

# (AB filename prefix, expected Texture2D name prefix)
AB_PREFIX = {
    "icon": ("ui_icon", "UI_Icon"),
    "plate": ("ui_plate", "UI_Plate"),
    "frame": ("ui_frame", "UI_Frame"),
    "chara": ("ui_chara", "UI_Chara"),
    "partner": ("ui_partner", "UI_Partner"),
    "partner_full": ("ui_partnerresult", "UI_PartnerResult"),
}
AB_NAME_RE = re.compile(r"^(ui_icon|ui_plate|ui_frame|ui_chara|ui_partnerresult|ui_partner)_(\d+)\.ab$", re.IGNORECASE)
# Copyright partners ship no UI_PartnerResult illustration (placeholder art);
# their full-body art is the single-sprite navigation character texture instead.
NAVICHARA_DIR_RE = re.compile(r"^ui_navichara_(\d+)$", re.IGNORECASE)


def norm_key(value: str) -> str:
    return re.sub(r"\s+", "", value or "").casefold()


def clean(value: str | None) -> str:
    return (value or "").strip()


def child_text(root: ET.Element, tag: str) -> str:
    node = root.find(tag)
    if node is None:
        return ""
    return clean(node.findtext("str") if len(node) else node.text)


def child_text_raw(root: ET.Element, tag: str) -> str:
    """Return the raw <str> payload without trimming spaces or line breaks."""
    node = root.find(tag)
    if node is None:
        return ""
    return node.findtext("str") if len(node) else (node.text or "")


def parse_id(folder_name: str, prefix: str) -> int:
    raw = folder_name[len(prefix) :]
    if not raw.isdigit():
        raise ValueError(f"Unexpected folder name: {folder_name}")
    return int(raw)


def version_parts(version: str) -> tuple[int, int, int]:
    match = re.search(r"(\d+)\.(\d+)\.(\d+)", version or "")
    if not match:
        return (0, 0, 0)
    return tuple(int(v) for v in match.groups())  # type: ignore[return-value]


def version_rank(version: str) -> int:
    major, minor, patch = version_parts(version)
    return major * 10000 + minor * 100 + patch


def version_short(version: str) -> str:
    match = re.search(r"(\d+\.\d+)", version or "")
    return match.group(1) if match else ""


def localize_region_label(raw: str, mapping: dict[str, str], normalized: dict[str, str] | None = None) -> str:
    raw = clean(raw)
    if raw in mapping:
        return mapping[raw]
    if normalized is None:
        normalized = {norm_key(k): v for k, v in mapping.items()}
    return normalized.get(norm_key(raw), raw)


# ---------------------------------------------------------------------------
# Pack discovery / virtual overlay
# ---------------------------------------------------------------------------


def discover_pack_dirs(root: Path) -> list[Path]:
    """Return sibling A000/A001/A005... pack directories in overlay order."""
    root = root.expanduser().resolve()
    if PACK_DIR_RE.match(root.name):
        root = root.parent
    if not root.is_dir():
        return []
    return sorted(
        [p.resolve() for p in root.iterdir() if p.is_dir() and PACK_DIR_RE.match(p.name)],
        key=lambda p: p.name,
    )


def resolve_packs(args: argparse.Namespace) -> list[Path]:
    if args.packs:
        return [p.expanduser().resolve() for p in args.packs]
    root = args.data_root if args.data_root is not None else args.a000
    if root is None:
        root = DEFAULT_STREAMING_ROOT
    root = root.expanduser().resolve()
    if PACK_DIR_RE.match(root.name):
        root = root.parent
    packs = discover_pack_dirs(root)
    if not packs and (root / "title").is_dir():
        # Compatibility for a manually supplied single base directory.
        packs = [root]
    return packs


def overlay_files(packs: list[Path], pattern: str) -> list[Path]:
    """Overlay files matched by a pattern relative to each pack; later wins."""
    found: dict[str, Path] = {}
    for pack in packs:
        for path in sorted(pack.glob(pattern)):
            found[path.relative_to(pack).as_posix()] = path
    return [found[key] for key in sorted(found)]


def build_ab_index(packs: list[Path]) -> dict[tuple[str, int], Path]:
    """Map (AB filename prefix, numeric id) to the highest-priority bundle.

    Later packs override earlier ones by item id even if their bundle sits in a
    slightly different subfolder. Every AB filename encodes its item id.
    """
    index: dict[tuple[str, int], Path] = {}
    for pack in packs:
        assets_root = pack / "AssetBundleImages"
        if not assets_root.is_dir():
            continue
        for path in sorted(assets_root.rglob("*.ab")):
            match = AB_NAME_RE.match(path.name)
            if not match:
                continue
            key = (match.group(1).lower(), int(match.group(2)))
            index[key] = path
    return index


def build_navichara_index(packs: list[Path]) -> dict[int, Path]:
    """Map navigation character id -> the sprite bundle holding its body texture."""
    index: dict[int, Path] = {}
    for pack in packs:
        parts_root = pack / "AssetBundleImages" / "navichara" / "sprite" / "parts"
        if not parts_root.is_dir():
            continue
        for folder in parts_root.iterdir():
            match = NAVICHARA_DIR_RE.match(folder.name)
            if not match or not folder.is_dir():
                continue
            bundles = sorted(p for p in folder.glob("*.ab") if not p.name.endswith(".manifest"))
            if bundles:
                index[int(match.group(1))] = bundles[0]
    return index


# ---------------------------------------------------------------------------
# XML data
# ---------------------------------------------------------------------------


def load_collection_genres(
    packs: list[Path],
) -> tuple[dict[str, str], dict[str, str], dict[str, int]]:
    mapping: dict[str, str] = {}
    label_ids: dict[str, int] = {}
    for path in overlay_files(packs, "collectionGenre/*/*.xml"):
        root = ET.parse(path).getroot()
        name_node = root.find("name")
        name = clean(name_node.findtext("str")) if name_node is not None else ""
        label = clean(root.findtext("genreName"))
        id_text = clean(name_node.findtext("id")) if name_node is not None else ""
        if not id_text:
            match = re.search(r"(\d+)$", path.parent.name)
            id_text = match.group(1) if match else ""
        genre_id = int(id_text) if id_text.isdigit() else None
        if name:
            display_label = label or name
            mapping[name] = display_label
            if genre_id is not None:
                label_ids[display_label] = genre_id
    normalized = {norm_key(k): v for k, v in mapping.items()}
    return mapping, normalized, label_ids


def load_category(
    packs: list[Path],
    kind: str,
    mapping: dict[str, str],
    normalized: dict[str, str],
) -> list[dict]:
    sub, filename, prefix, _ = SOURCE_SPECS[kind]
    items: list[dict] = []
    for path in overlay_files(packs, f"{sub}/*/{filename}"):
        root = ET.parse(path).getroot()
        item_id = parse_id(path.parent.name, prefix)
        raw_genre = child_text(root, "genre")
        genre = localize_region_label(raw_genre, mapping, normalized) if raw_genre else ""
        raw_name = child_text_raw(root, "name")
        # Keep the XML name verbatim. The empty-name fallback preserves the
        # game's single full-width space used by title 258147.
        name = raw_name if raw_name else "\u3000"
        # normText is collection description data. Preserve it exactly,
        # including leading/trailing full-width spaces; never translate it.
        cond_raw = root.findtext("normText") or ""
        item: dict = {
            "id": item_id,
            # Display code is the plain numeric id (no zero padding).
            "code": str(item_id),
            "name": name,
            "genre": genre,
            "genreRaw": raw_genre,
            # Display condition/description information exactly as stored in
            # the game table. Never translate or rewrite these strings.
            "cond": cond_raw,
            "condRaw": cond_raw,
            "isDefault": clean(root.findtext("isDefault")) == "true",
            "isDisabled": clean(root.findtext("disable")) == "true",
            "isCopyright": clean(root.findtext("isCopyright")) == "true",
            "sourceDir": path.parent.name,
        }
        version = child_text(root, "releaseTagName")
        if kind == "chara":
            item["color"] = child_text(root, "color")
            item["img"] = f"assets/chara/{item_id}.webp" if item_id != 559999 else None
        else:
            item["version"] = version
            item["versionShort"] = version_short(version)
            item["vrank"] = version_rank(version)
        if kind == "title":
            item["rare"] = clean(root.findtext("rareType")) or "Normal"
            item["img"] = None
        elif kind == "icon":
            item["img"] = f"assets/icons/{item_id}.webp"
        elif kind == "plate":
            item["img"] = f"assets/plates/{item_id}.webp"
        elif kind == "frame":
            item["img"] = f"assets/frames/{item_id}.webp"
            item["isEffect"] = clean(root.findtext("isEffect")) == "true"
        elif kind == "partner":
            item["img"] = f"assets/partners/{item_id}.webp"
            navi_node = root.find("naviChara")
            navi_id = clean(navi_node.findtext("id")) if navi_node is not None else ""
            item["naviChara"] = int(navi_id) if navi_id.isdigit() else None
            item["roomEntryVoice"] = child_text(root, "partnerRoomEntryVoice")
            item["intimateUpVoices"] = [
                v
                for v in (
                    child_text(root, "intimateUpVoice01"),
                    child_text(root, "intimateUpVoice02"),
                    child_text(root, "intimateUpVoice03"),
                )
                if v and v != "なし"
            ]
            # UI_PartnerResult_000027 / 000033 are placeholder Derakkuma art for
            # copyright partners. Regular partners use their own result art;
            # copyright partners fall back to the navigation character sprite.
            has_full = not item["isDisabled"]
            item["art"] = f"assets/partners-full/{item_id}.webp" if has_full else None
        items.append(item)
    items.sort(key=lambda row: row["id"])
    return items


def summarize_genres(items: list[dict], genre_ids: dict[str, int]) -> list[dict]:
    counts = Counter(item["genre"] for item in items if item.get("genre"))
    raws: dict[str, list[str]] = defaultdict(list)
    for item in items:
        raw = item.get("genreRaw")
        if raw and raw not in raws[item["genre"]]:
            raws[item["genre"]].append(raw)

    def order_key(pair: tuple[str, int]) -> tuple[int, int, str]:
        name = pair[0]
        genre_id = genre_ids.get(name)
        # Categories with a CollectionGenre id come first in ascending id order;
        # unknown labels (if any) are placed at the end by name.
        return (0, genre_id, name) if genre_id is not None else (1, 0, name)

    return [
        {"id": genre_ids.get(name), "name": name, "count": count, "raw": raws[name]}
        for name, count in sorted(counts.items(), key=order_key)
    ]


def summarize_versions(items: list[dict]) -> list[dict]:
    counts = Counter(item["version"] for item in items if item.get("version"))
    out = []
    for version, count in sorted(counts.items(), key=lambda kv: version_parts(kv[0])):
        out.append(
            {
                "name": version,
                "short": version_short(version),
                "rank": version_rank(version),
                "count": count,
            }
        )
    return out


# ---------------------------------------------------------------------------
# Partner voice clips (decoded by build_voices.py from SoundData ACB/AWB banks)
# ---------------------------------------------------------------------------

VOICE_ROOT = "assets/partner-voice"


def attach_partner_voices(items: list[dict], sound_data: Path | None) -> int:
    """Add ``voices`` (name -> mp3 list) to partner items whose clips exist on disk."""
    if sound_data is None:
        return 0
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from cri_utf import Acb
    except ImportError:
        print("[warn] cri_utf.py unavailable; partner voices not indexed")
        return 0
    total = 0
    for item in items:
        voice_dir = OUTPUT_ASSETS / "partner-voice" / str(item["id"])
        acb = sound_data / f"Voice_Partner_{item['id']:06d}.acb"
        if not voice_dir.is_dir() or not acb.is_file():
            continue
        voices = []
        for name, _cue_index, _waves in Acb(acb).cues():
            candidates = sorted(voice_dir.glob(f"{name}.mp3")) + sorted(
                voice_dir.glob(f"{name}-*.mp3")
            )
            files = [
                f"{VOICE_ROOT}/{item['id']}/{path.name}"
                for path in candidates
                if path.stem == name or path.stem[len(name) + 1 :].isdigit()
            ]
            if not files:
                continue
            tags = []
            if name == item.get("roomEntryVoice"):
                tags.append("entry")
            if name in (item.get("intimateUpVoices") or []):
                tags.append("intimate")
            voices.append({"name": name, "files": files, "tags": tags})
        if voices:
            item["voices"] = voices
            total += sum(len(v["files"]) for v in voices)
    return total


# ---------------------------------------------------------------------------
# AssetBundle (UnityFS .ab) artwork extraction
# ---------------------------------------------------------------------------


def extract_texture_image(ab_path: Path, texture_name: str) -> Image.Image:
    """Read the matching Texture2D from an AB bundle and return a PIL image."""
    if UnityPy is None:
        raise RuntimeError("UnityPy is required for image conversion; run: python -m pip install -r site/tools/requirements-build.txt")
    env = UnityPy.load(str(ab_path))
    candidates: list[tuple[str, Image.Image]] = []
    for obj in env.objects:
        if obj.type.name != "Texture2D":
            continue
        data = obj.read()
        name = str(getattr(data, "m_Name", ""))
        try:
            image = data.image
        except Exception as exc:  # corrupt or unsupported texture format
            raise RuntimeError(f"texture {name!r} could not be decoded from {ab_path}: {exc}") from exc
        if image is not None:
            candidates.append((name, image))
    if not candidates:
        raise ValueError(f"no Texture2D found in {ab_path}")
    expected = texture_name.casefold()
    for name, image in candidates:
        if name.casefold() == expected:
            return image
    for name, image in candidates:
        if expected in name.casefold():
            return image
    # Fallback for a bundle that packs several textures: use the largest one.
    return max((image for _, image in candidates), key=lambda im: im.width * im.height)


def save_webp(image: Image.Image, dest: Path, quality: int, method: int) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    rgba = image.convert("RGBA")
    alpha_range = rgba.getchannel("A").getextrema()
    final_image = rgba if alpha_range[0] < 255 else rgba.convert("RGB")
    final_image.save(dest, "WEBP", quality=quality, method=method)


def load_art_cache() -> dict:
    if not ART_CACHE_PATH.exists():
        return {}
    try:
        data = json.loads(ART_CACHE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_art_cache(cache: dict) -> None:
    ART_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    ART_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def convert_one(
    key: str,
    job: tuple[str, str, int, int, str],
    previous_entry: dict | None = None,
    force: bool = False,
) -> tuple[str, int, int, str, dict]:
    """Decode one AB texture (or reuse cache) and write the WebP output."""
    source_str, dest_str, quality, method, texture_name = job
    source = Path(source_str)
    dest = Path(dest_str)
    stat = source.stat()
    entry = {
        "source": str(source),
        "mtime_ns": stat.st_mtime_ns,
        "size": stat.st_size,
        "texture": texture_name,
        "pipeline": IMAGE_PIPELINE_VERSION,
    }
    if not force and previous_entry == entry and dest.exists():
        size = dest.stat().st_size
        return key, size, size, "cached", entry
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        image = extract_texture_image(source, texture_name)
        save_webp(image, dest, quality, method)
    except Exception as exc:
        raise RuntimeError(f"failed to convert {source} (texture {texture_name}) -> {dest}: {exc}") from exc
    return key, stat.st_size, dest.stat().st_size, "converted", entry


def build_image_jobs(
    ab_index: dict[tuple[str, int], Path],
    assets: Path,
    items_by_category: dict[str, list[dict]],
    navichara_index: dict[int, Path] | None = None,
) -> tuple[list[tuple[str, tuple[str, str, int, int, str]]], list[str]]:
    jobs: list[tuple[str, tuple[str, str, int, int, str]]] = []
    missing: list[str] = []
    navichara_index = navichara_index or {}

    def add_job(kind: str, item_id: int, src: Path | None = None) -> None:
        folder, quality, method, _ = IMAGE_JOBS[kind]
        ab_prefix, tex_prefix = AB_PREFIX[kind]
        texture_name = f"{tex_prefix}_{item_id:06d}"
        if src is None:
            src = ab_index.get((ab_prefix, item_id))
        else:
            texture_name = "UI_Navichara"
        if src is None:
            missing.append(f"{kind}:{item_id} ({texture_name}, no .ab bundle in any pack)")
            return
        dest = assets / folder / f"{item_id}.webp"
        key = dest.relative_to(assets).as_posix()
        jobs.append((key, (str(src), str(dest), quality, method, texture_name)))

    for item in items_by_category["icon"]:
        add_job("icon", item["id"])
    for item in items_by_category["plate"]:
        add_job("plate", item["id"])
    for item in items_by_category["frame"]:
        add_job("frame", item["id"])
    for item in items_by_category["chara"]:
        if not item.get("img"):
            continue
        add_job("chara", item["id"])
    for item in items_by_category["partner"]:
        if item.get("img"):
            add_job("partner", item["id"])
        if item.get("art"):
            if item.get("isCopyright"):
                navi_src = navichara_index.get(item.get("naviChara") or -1)
                if navi_src is None:
                    missing.append(
                        f"partner_full:{item['id']} (copyright partner, no navichara "
                        f"{item.get('naviChara')} sprite bundle)"
                    )
                    continue
                add_job("partner_full", item["id"], navi_src)
            else:
                add_job("partner_full", item["id"])
    return jobs, missing


# ---------------------------------------------------------------------------
# Build entry point
# ---------------------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--data-root",
        "--streaming-assets",
        dest="data_root",
        type=Path,
        default=None,
        help="StreamingAssets directory containing A000 and update packs A001/A005/... (default: game StreamingAssets)",
    )
    parser.add_argument(
        "--a000",
        type=Path,
        default=None,
        help="Compatibility alias for the base A000 directory or the StreamingAssets directory; sibling A### packs are auto-overlaid",
    )
    parser.add_argument(
        "--packs",
        nargs="+",
        type=Path,
        default=None,
        help="Explicit pack directories in overlay order, from lowest to highest priority (overrides automatic A### discovery)",
    )
    parser.add_argument("--force-images", action="store_true", help="Rebuild all WebP images even if cached")
    parser.add_argument("--skip-images", action="store_true", help="Only rebuild catalog.json (no AB decoding)")
    parser.add_argument("--no-voices", action="store_true", help="Do not index partner voice clips")
    parser.add_argument("--workers", type=int, default=min(6, os.cpu_count() or 4))
    args = parser.parse_args()

    packs = resolve_packs(args)
    if not packs:
        print(
            f"[ERROR] No A### pack directories found. Checked: {args.data_root or args.a000 or DEFAULT_STREAMING_ROOT}",
            file=sys.stderr,
        )
        return 2
    if not any((pack / "title").is_dir() for pack in packs):
        print(f"[ERROR] No title/ data directory found in packs: {[str(p) for p in packs]}", file=sys.stderr)
        return 2
    print("[packs] " + " -> ".join(p.name for p in packs), flush=True)

    if not args.skip_images and UnityPy is None:
        print(
            "[ERROR] Image conversion reads .ab files directly and requires UnityPy.\n"
            "        Install dependencies with: python -m pip install -r site/tools/requirements-build.txt",
            file=sys.stderr,
        )
        return 2

    click_start = time.time()
    mapping, normalized, genre_ids = load_collection_genres(packs)
    items_by_category: dict[str, list[dict]] = {}
    for kind in CATEGORY_ORDER:
        items = load_category(packs, kind, mapping, normalized)
        items_by_category[kind] = items
        print(f"[data] {kind:8s} {len(items):5d} rows")

    # Voice clips decoded by build_voices.py (optional; needs the SoundData banks).
    voice_count = 0
    if not args.no_voices:
        sound_data = next((pack / "SoundData" for pack in packs if (pack / "SoundData").is_dir()), None)
        voice_count = attach_partner_voices(items_by_category["partner"], sound_data)
        with_voices = sum(1 for item in items_by_category["partner"] if item.get("voices"))
        print(f"[data] partner voice clips indexed: {voice_count} files across {with_voices} partners")

    # Convert artwork directly from the game's AssetBundle (.ab) files.
    missing_images: list[str] = []
    if not args.skip_images:
        if args.force_images:
            for folder in ("icons", "plates", "frames", "chara", "partners", "partners-full"):
                target = OUTPUT_ASSETS / folder
                if target.exists():
                    shutil.rmtree(target)
        ab_index = build_ab_index(packs)
        navichara_index = build_navichara_index(packs)
        print(f"[ab  ] indexed {len(ab_index)} bundle files across {len(packs)} pack(s)", flush=True)
        jobs, missing_images = build_image_jobs(ab_index, OUTPUT_ASSETS, items_by_category, navichara_index)
        cache = load_art_cache()
        next_cache: dict[str, dict] = {}
        total_done = 0
        total_before = 0
        total_after = 0
        status_counts: Counter[str] = Counter()
        # ThreadPool is used instead of ProcessPool so the build also works
        # inside restricted Windows sandboxes that deny multiprocessing pipes.
        with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
            futures = {
                pool.submit(convert_one, key, job, cache.get(key), args.force_images): key
                for key, job in jobs
            }
            for future in as_completed(futures):
                key, before, after, status, entry = future.result()
                next_cache[key] = entry
                total_done += 1
                total_before += before
                total_after += after
                status_counts[status] += 1
                if total_done % 250 == 0 or total_done == len(jobs):
                    print(
                        f"[art ] {total_done:4d}/{len(jobs)} "
                        f"{total_after / 1024 / 1024:6.1f} MB "
                        f"({'converted' if status == 'converted' else 'cached'})",
                        flush=True,
                    )
        save_art_cache(next_cache)
        print(f"[art ] completed: {dict(status_counts)}, total {total_after / 1024 / 1024:.1f} MB")
        if missing_images:
            print(f"[warn] {len(missing_images)} missing .ab bundles:")
            for path in missing_images[:20]:
                print("       ", path)

    # Build metadata.
    generated_at = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    categories: list[dict] = []
    all_versions: Counter[str] = Counter()
    for kind in CATEGORY_ORDER:
        items = items_by_category[kind]
        genres = summarize_genres(items, genre_ids)
        versions = summarize_versions(items)
        for version in versions:
            all_versions[version["name"]] += version["count"]
        rare_counts = Counter(item["rare"] for item in items if item.get("rare"))
        meta = {
            "id": kind,
            **CATEGORY_META[kind],
            "count": len(items),
            "genres": genres,
            "genreCount": len(genres),
            "versions": versions,
            "versionCount": len(versions),
            "rareCounts": dict(rare_counts),
            "defaultCount": sum(1 for item in items if item["isDefault"]),
            "disabledCount": sum(1 for item in items if item["isDisabled"]),
            "copyrightCount": sum(1 for item in items if item["isCopyright"]),
            "effectCount": sum(1 for item in items if item.get("isEffect")),
        }
        if kind == "partner":
            meta["voiceCount"] = sum(len(item.get("voices") or []) for item in items)
        categories.append(meta)

    global_versions = [
        {
            "name": version,
            "short": version_short(version),
            "rank": version_rank(version),
            "count": count,
        }
        for version, count in sorted(all_versions.items(), key=lambda kv: version_parts(kv[0]))
    ]

    catalog = {
        "meta": {
            "title": "舞萌DX 收藏品查询",
            "sourceVersion": "SDGB 1.60",
            "generatedAt": generated_at,
            "total": sum(len(items) for items in items_by_category.values()),
            "categoryOrder": CATEGORY_ORDER,
            "categories": categories,
            "versions": global_versions,
            "notes": [],
        },
        "items": items_by_category,
    }

    OUTPUT_DATA.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_DATA.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Split runtime data: meta.json + categories/<cat>.json. The split copies
    # omit fields the front end never reads (``cond`` duplicates ``condRaw``;
    # ``vrank`` / ``sourceDir`` are build-time helpers), while catalog.json stays
    # complete for the self-test and other tools.
    runtime_omit = ("cond", "vrank", "sourceDir")
    OUTPUT_META.write_text(json.dumps(catalog["meta"], ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUTPUT_CATEGORY_DIR.mkdir(parents=True, exist_ok=True)
    for kind in CATEGORY_ORDER:
        slim = [
            {key: value for key, value in item.items() if key not in runtime_omit}
            for item in items_by_category[kind]
        ]
        (OUTPUT_CATEGORY_DIR / f"{kind}.json").write_text(
            json.dumps(slim, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
    runtime_bytes = OUTPUT_META.stat().st_size + sum(
        (OUTPUT_CATEGORY_DIR / f"{kind}.json").stat().st_size for kind in CATEGORY_ORDER
    )

    print("\n[summary]")
    for category in categories:
        print(
            f"  {category['label']:4s} {category['count']:5d} 条 | "
            f"分类 {category['genreCount']:3d} | 版本 {category['versionCount']:2d} | "
            f"默认 {category['defaultCount']} | 停用 {category['disabledCount']}"
        )
    print(f"  TOTAL {catalog['meta']['total']} 条；目录 {OUTPUT_DATA.stat().st_size / 1024 / 1024:.2f} MB")
    print(f"  runtime split: meta.json + categories/*.json = {runtime_bytes / 1024 / 1024:.2f} MB raw")
    print(f"  elapsed {time.time() - click_start:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
