#!/usr/bin/env python3
"""
Fetch and optimize 2K CC0 scanned bark PBR textures from Poly Haven into
public/data/boris/green/ for Montreal Sugar Maples and Eastern White Pines.

Credits & License:
- bark_brown_02 (Sugar Maple / Acer saccharum bark): Poly Haven, CC0 1.0 Public Domain
- pine_bark (Eastern White Pine / Pinus strobus bark): Poly Haven, CC0 1.0 Public Domain
"""
import io
import json
import os
import subprocess
import sys
import urllib.request
from PIL import Image

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(REPO_ROOT, "public", "data", "boris", "green")
os.makedirs(OUT_DIR, exist_ok=True)

HEADERS = {"User-Agent": "MontrealPulse3D/3.0 (https://github.com/blackpearl006/Montreal)"}

# (polyhaven_slug, local_prefix, [(api_key, suffix, resolution, target_px, webp_quality)])
BARK_SETS = [
    (
        "bark_brown_02",
        "bark_maple",
        [
            ("Diffuse", "diff_2k", "2k", 2048, 82),
            ("nor_gl", "nor_2k", "2k", 2048, 80),
            ("Rough", "rough_1k", "1k", 1024, 76),
        ],
    ),
    (
        "pine_bark",
        "bark_pine",
        [
            ("Diffuse", "diff_2k", "2k", 2048, 82),
            ("nor_gl", "nor_2k", "2k", 2048, 80),
            ("Rough", "rough_1k", "1k", 1024, 76),
        ],
    ),
]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=90) as resp:
        return resp.read()


def convert_to_webp(raw_bytes: bytes, out_path: str, size: int, quality: int) -> int:
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)
    tmp_png = out_path + ".tmp.png"
    img.save(tmp_png, format="PNG")
    try:
        subprocess.run(
            ["cwebp", "-quiet", "-q", str(quality), "-m", "6", tmp_png, "-o", out_path],
            check=True,
        )
    finally:
        if os.path.exists(tmp_png):
            os.remove(tmp_png)
    return os.path.getsize(out_path)


def main() -> int:
    total = 0
    for slug, prefix, maps in BARK_SETS:
        print(f"[PolyHaven 2K] {slug} -> {prefix}_*.webp")
        meta = fetch_json(f"https://api.polyhaven.com/files/{slug}")
        for api_key, suffix, res_key, target_px, quality in maps:
            entry = meta.get(api_key, {})
            fmt = entry.get(res_key) or entry.get("1k") or {}
            info = fmt.get("jpg") or fmt.get("png")
            if not info or "url" not in info:
                print(f"  WARNING: missing {api_key} {res_key} for {slug}", file=sys.stderr)
                continue
            out_path = os.path.join(OUT_DIR, f"{prefix}_{suffix}.webp")
            raw = fetch_bytes(info["url"])
            sz = convert_to_webp(raw, out_path, target_px, quality)
            total += sz
            print(f"  {os.path.basename(out_path)}: {sz / 1024:.1f} KB ({target_px}x{target_px})")
    print(f"DONE: {total / (1024 * 1024):.2f} MB total written to {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
