#!/usr/bin/env python3
"""
Fetch and optimize 10 CC0 scanned PBR texture sets from Poly Haven API
into public/textures/pbr/*.webp (512x512, cwebp optimized, <= 2.5 MB total).

License: All textures from Poly Haven (https://polyhaven.com/) are CC0 1.0 Public Domain.
"""
import io
import json
import os
import subprocess
import sys
import urllib.request
from PIL import Image

OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "public",
    "textures",
    "pbr",
)
os.makedirs(OUT_DIR, exist_ok=True)

HEADERS = {"User-Agent": "MontrealPulse3D/2.0 (https://github.com/blackpearl006/Montreal)"}

# (polyhaven_slug, local_prefix, maps, target_size)
TEXTURES = [
    ("asphalt_02", "asphalt", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("cobblestone_floor_04", "cobble", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("rocky_trail", "gravel", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("concrete_floor_worn_001", "sidewalk", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("leafy_grass", "grass", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("red_brick", "brick", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("rustic_stone_wall_02", "stone", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
    ("bark_brown_02", "bark_maple", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75)], 512),
    ("pine_bark", "bark_pine", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75)], 512),
    ("castle_wall_slates", "roof_slate", [("Diffuse", "diff", 80), ("nor_gl", "nor", 75), ("Rough", "rough", 75)], 512),
]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def convert_to_webp(raw_bytes: bytes, out_path: str, size: int, quality: int, is_color: bool) -> int:
    img = Image.open(io.BytesIO(raw_bytes))
    img = img.convert("RGB" if is_color else "RGB")
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)
    tmp_png = out_path + ".tmp.png"
    img.save(tmp_png, format="PNG")
    try:
        cmd = [
            "cwebp",
            "-quiet",
            "-q",
            str(quality),
            "-m",
            "6",
            tmp_png,
            "-o",
            out_path,
        ]
        subprocess.run(cmd, check=True)
    finally:
        if os.path.exists(tmp_png):
            os.remove(tmp_png)
    return os.path.getsize(out_path)


def main() -> int:
    total_bytes = 0
    written = 0
    for slug, prefix, maps, size in TEXTURES:
        print(f"[PolyHaven] {slug} -> {prefix}_*.webp")
        meta = fetch_json(f"https://api.polyhaven.com/files/{slug}")
        for api_key, suffix, quality in maps:
            out_path = os.path.join(OUT_DIR, f"{prefix}_{suffix}.webp")
            entry = meta.get(api_key, {})
            # Prefer 1k jpg, fall back to 1k png
            fmt = entry.get("1k", {})
            info = fmt.get("jpg") or fmt.get("png")
            if not info or "url" not in info:
                print(f"  WARNING: missing {api_key} 1k for {slug}", file=sys.stderr)
                continue
            raw = fetch_bytes(info["url"])
            sz = convert_to_webp(raw, out_path, size, quality, suffix == "diff")
            total_bytes += sz
            written += 1
            print(f"  {prefix}_{suffix}.webp: {sz / 1024:.1f} KB")

    total_mb = total_bytes / (1024 * 1024)
    print(f"\nDONE: {written} WebP PBR maps written to {OUT_DIR} ({total_mb:.2f} MB total)")
    if total_mb > 2.5:
        print(f"WARNING: total PBR size {total_mb:.2f} MB exceeds 2.5 MB target!", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
