#!/usr/bin/env python3
"""
Convert official City of Montréal LOD2 textured CityGML zips
(https://donnees.montreal.ca/ — CC-BY 4.0) into compact, lazy-streamed
binary mesh chunks (`public/lod2/{chunk}.bin`) + WebP mega-atlases
(`public/lod2/{chunk}_a{i}.webp`) + `public/lod2/index.json`.

Usage:
  python3 scripts/build_lod2_chunks.py
"""
import io
import json
import math
import os
import struct
import subprocess
import sys
import zipfile
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import numpy as np
from lxml import etree
from PIL import Image

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIP_DIR = "/Users/ninad/Documents/Projects/Montreal/zipfiles"
MANIFEST_PATH = os.path.join(PROJECT_ROOT, "public", "chunks", "manifest.json")
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "lod2")
os.makedirs(OUT_DIR, exist_ok=True)

TARGET_CHUNKS = [
    "-1_0", "0_0", "-1_1", "0_1", "1_0", "0_-1",
    "-1_-1", "-1_-2", "-2_-2", "0_2", "1_2", "0_3",
]
TARGET_CHUNK_SET = set(TARGET_CHUNKS)

SOURCE_ZIPS = [
    "vm082013.zip",
    "vm042013.zip",
    "vm122013.zip",
    "vm072013.zip",
    "vm012013.zip",
    "vm032013.zip",
    "pmr012013.zip",
    "pmr022013.zip",
    "so092013.zip",
    "so112013.zip",
]

# Exact exclusion zones for our hand-sculpted hero churches & Palais des congrès
# (keeps full sculpted Gothic spires, domes, and rainbow glass free of Z-fighting!)
EXCLUDE_CIRCLES = [
    (919.9, 58.8, 42.0),     # Notre-Dame Basilica
    (-22.9, 644.5, 36.0),    # Mary, Queen of the World Cathedral
    (-166.7, 138.6, 32.0),   # Christ Church Cathedral
    (239.3, 160.3, 30.0),    # St. Patrick's Basilica
    (624.1, 66.7, 46.0),     # Palais des congrès de Montréal (rainbow glass)
    (1285.7, -435.0, 55.0),  # Marché Bonsecours (silver dome)
    (148.3, -313.9, 28.0),   # Quartier des Spectacles festival stage
]

# Exact 16-point Lachine Canal centerline (matches src/world/lachineCanal.ts)
CANAL_CTRL = [
    (-308.0, 2672.0, 18.0),
    (-180.0, 2540.0, 18.0),
    (-60.0, 2410.0, 18.0),
    (55.0, 2285.0, 16.0),
    (125.0, 2205.0, 12.0),
    (185.5, 2144.8, 5.3),
    (228.0, 2112.0, 12.0),
    (266.0, 2085.0, 17.5),
    (342.0, 2036.0, 19.0),
    (440.0, 1962.0, 20.0),
    (550.0, 1875.0, 20.0),
    (650.0, 1795.0, 20.0),
    (745.0, 1715.0, 20.0),
    (832.0, 1638.0, 20.0),
    (910.0, 1580.0, 22.0),
    (975.0, 1542.0, 25.0),
]

ATLAS_SIZE = 2048
SLOT_PAD = 2  # 2px edge-bleed gutter to prevent mipmap bleeding
MAGIC_LOD2 = 0x32444F4C  # "LOD2" little-endian
MAX_ATLASES_PER_CHUNK = 3
CHUNK_SIZE = 600.0


def load_manifest():
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


class TerrainSampler:
    """Exact Three.js r176 PlaneGeometry anti-diagonal barycentric sampler."""

    def __init__(self, terrain: dict):
        self.min_x = float(terrain["minX"])
        self.max_x = float(terrain["maxX"])
        self.min_z = float(terrain["minZ"])
        self.max_z = float(terrain["maxZ"])
        self.cols = int(terrain["cols"])
        self.rows = int(terrain["rows"])
        self.heights = terrain["heights"]
        self.step_x = (self.max_x - self.min_x) / (self.cols - 1)
        self.step_z = (self.max_z - self.min_z) / (self.rows - 1)

    def get_height(self, x: float, z: float) -> float:
        gx = (x - self.min_x) / self.step_x
        gz = (z - self.min_z) / self.step_z
        ix = max(0, min(self.cols - 2, int(math.floor(gx))))
        iz = max(0, min(self.rows - 2, int(math.floor(gz))))
        tx = max(0.0, min(1.0, gx - ix))
        tz = max(0.0, min(1.0, gz - iz))
        h00 = self.heights[iz * self.cols + ix]
        h10 = self.heights[iz * self.cols + ix + 1]
        h01 = self.heights[(iz + 1) * self.cols + ix]
        h11 = self.heights[(iz + 1) * self.cols + ix + 1]
        if tx + tz <= 1.0:
            return h00 + tx * (h10 - h00) + tz * (h01 - h00)
        return h11 + (1.0 - tx) * (h01 - h11) + (1.0 - tz) * (h10 - h11)


def mtm8_to_world_xz(E: float, N: float, origin_lat: float, origin_lon: float, mlat: float, mlon: float) -> Tuple[float, float]:
    """Exact NAD83 / MTM Zone 8 (EPSG:32188) -> WGS84 -> world (x, z)."""
    a = 6378137.0
    f = 1.0 / 298.257222101
    e2 = 2.0 * f - f * f
    ep2 = e2 / (1.0 - e2)
    k0 = 0.9999
    lon_cm = math.radians(-73.5)
    x = E - 304800.0
    M = N / k0
    mu = M / (a * (1.0 - e2 / 4.0 - 3.0 * e2 * e2 / 64.0 - 5.0 * e2 * e2 * e2 / 256.0))
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
    phi1 = (
        mu
        + (1.5 * e1 - 27.0 * (e1 ** 3) / 32.0) * math.sin(2.0 * mu)
        + (21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0) * math.sin(4.0 * mu)
        + (151.0 * (e1 ** 3) / 96.0) * math.sin(6.0 * mu)
        + (1097.0 * (e1 ** 4) / 512.0) * math.sin(8.0 * mu)
    )
    sinp = math.sin(phi1)
    cosp = math.cos(phi1)
    tanp = math.tan(phi1)
    N1 = a / math.sqrt(1.0 - e2 * sinp * sinp)
    T1 = tanp * tanp
    C1 = ep2 * cosp * cosp
    R1 = a * (1.0 - e2) / ((1.0 - e2 * sinp * sinp) ** 1.5)
    D = x / (N1 * k0)
    lat = math.degrees(
        phi1
        - (N1 * tanp / R1)
        * (
            D * D / 2.0
            - (5.0 + 3.0 * T1 + 10.0 * C1 - 4.0 * C1 * C1 - 9.0 * ep2) * (D ** 4) / 24.0
            + (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * T1 * T1 - 252.0 * ep2 - 3.0 * C1 * C1) * (D ** 6) / 720.0
        )
    )
    lon = math.degrees(
        lon_cm
        + (
            D
            - (1.0 + 2.0 * T1 + C1) * (D ** 3) / 6.0
            + (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * C1 * C1 + 8.0 * ep2 + 24.0 * T1 * T1) * (D ** 5) / 120.0
        )
        / cosp
    )
    return (lon - origin_lon) * mlon, -(lat - origin_lat) * mlat


def is_in_canal(x: float, z: float) -> bool:
    for i in range(len(CANAL_CTRL) - 1):
        ax, az, ahw = CANAL_CTRL[i]
        bx, bz, bhw = CANAL_CTRL[i + 1]
        vx, vz = bx - ax, bz - az
        l2 = vx * vx + vz * vz
        t = 0.0 if l2 < 1e-9 else max(0.0, min(1.0, ((x - ax) * vx + (z - az) * vz) / l2))
        px, pz = ax + t * vx, az + t * vz
        hw = ahw + t * (bhw - ahw)
        if math.hypot(x - px, z - pz) < hw + 1.0:
            return True
    return False


def is_excluded(cx: float, cz: float) -> bool:
    for ex, ez, r in EXCLUDE_CIRCLES:
        if math.hypot(cx - ex, cz - ez) < r:
            return True
    return is_in_canal(cx, cz)


def triangulate_polygon_3d(pts: np.ndarray, uvs: np.ndarray) -> List[Tuple[int, int, int]]:
    """Fast reliable triangulation for CityGML building polygons (3, 4, or N-gons)."""
    n = len(pts)
    if n < 3:
        return []
    # Strip closing duplicate vertex
    if n >= 4 and np.linalg.norm(pts[0] - pts[-1]) < 1e-4:
        n -= 1
    if n < 3:
        return []
    if n == 3:
        return [(0, 1, 2)]
    if n == 4:
        return [(0, 1, 2), (0, 2, 3)]

    # Project onto best-fit plane for ear clipping
    e1 = pts[1] - pts[0]
    normal = np.zeros(3, dtype=np.float64)
    for i in range(n):
        j = (i + 1) % n
        normal[0] += (pts[i, 1] - pts[j, 1]) * (pts[i, 2] + pts[j, 2])
        normal[1] += (pts[i, 2] - pts[j, 2]) * (pts[i, 0] + pts[j, 0])
        normal[2] += (pts[i, 0] - pts[j, 0]) * (pts[i, 1] + pts[j, 1])
    nlen = np.linalg.norm(normal)
    if nlen < 1e-7:
        return [(0, i, i + 1) for i in range(1, n - 1)]
    normal /= nlen
    ax = np.array([1.0, 0.0, 0.0]) if abs(normal[0]) < 0.8 else np.array([0.0, 1.0, 0.0])
    u_axis = np.cross(normal, ax)
    u_axis /= max(1e-9, np.linalg.norm(u_axis))
    v_axis = np.cross(normal, u_axis)
    p2 = np.column_stack([(pts[:n] - pts[0]) @ u_axis, (pts[:n] - pts[0]) @ v_axis])

    # Ear clipping on p2
    area2 = 0.0
    for i in range(n):
        j = (i + 1) % n
        area2 += p2[i, 0] * p2[j, 1] - p2[j, 0] * p2[i, 1]
    if area2 < 0:
        idxs = list(range(n - 1, -1, -1))
    else:
        idxs = list(range(n))

    tris: List[Tuple[int, int, int]] = []
    guard = n * n + 10
    i = 0
    while len(idxs) > 3 and guard > 0:
        guard -= 1
        m = len(idxs)
        a_i, b_i, c_i = idxs[(i - 1) % m], idxs[i % m], idxs[(i + 1) % m]
        a, b, c = p2[a_i], p2[b_i], p2[c_i]
        cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if cross > 1e-8:
            # Check no other vertex strictly inside triangle (a, b, c)
            inside = False
            for k in idxs:
                if k == a_i or k == b_i or k == c_i:
                    continue
                p = p2[k]
                c1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
                c2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0])
                c3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0])
                if c1 >= -1e-8 and c2 >= -1e-8 and c3 >= -1e-8:
                    inside = True
                    break
            if not inside:
                tris.append((a_i, b_i, c_i) if area2 >= 0 else (a_i, c_i, b_i))
                idxs.pop(i % m)
                i = 0
                continue
        i += 1
        if i > m * 2:
            # Degenerate fallback: simple fan
            for k in range(1, len(idxs) - 1):
                tris.append((idxs[0], idxs[k], idxs[k + 1]) if area2 >= 0 else (idxs[0], idxs[k + 1], idxs[k]))
            return tris
    if len(idxs) == 3:
        tris.append((idxs[0], idxs[1], idxs[2]) if area2 >= 0 else (idxs[0], idxs[2], idxs[1]))
    return tris


@dataclass
class BuildingData:
    zip_path: str
    tex_uri: str
    chunk_key: str
    cx: float
    cz: float
    height: float
    min_x: float
    min_z: float
    max_x: float
    max_z: float
    positions: np.ndarray   # (V, 3) float32
    normals: np.ndarray     # (V, 3) float32
    uvs: np.ndarray         # (V, 2) float32


def choose_slot_size(height: float) -> int:
    if height >= 55.0:
        return 512
    if height >= 26.0:
        return 256
    return 128


def pack_chunk_atlases(chunk_key: str, buildings: List[BuildingData]) -> Tuple[List[str], List[Tuple[int, int, int, np.ndarray, np.ndarray, np.ndarray]], List[BuildingData]]:
    """Pack chunk building textures into up to MAX_ATLASES_PER_CHUNK 2048x2048 WebP atlases."""
    # Sort tallest first for optimal shelf packing & hero quality priority
    buildings.sort(key=lambda b: (-b.height, -len(b.positions)))

    atlas_imgs: List[Image.Image] = []
    # Each atlas tracks (x, y, shelf_h)
    shelves: List[Tuple[int, int, int]] = []
    # Map zip_path -> ZipFile handle (keep open within chunk packing)
    zip_handles: Dict[str, zipfile.ZipFile] = {}

    packed_meshes: List[List[Tuple[np.ndarray, np.ndarray, np.ndarray]]] = []
    placed_buildings: List[BuildingData] = []

    def alloc_slot(slot_sz: int) -> Optional[Tuple[int, int, int]]:
        padded = slot_sz + SLOT_PAD * 2
        for ai in range(len(atlas_imgs)):
            sx, sy, sh = shelves[ai]
            if sx + padded > ATLAS_SIZE:
                sx = 0
                sy += sh
                sh = 0
            if sy + padded <= ATLAS_SIZE:
                shelves[ai] = (sx + padded, sy, max(sh, padded))
                return ai, sx + SLOT_PAD, sy + SLOT_PAD
        if len(atlas_imgs) < MAX_ATLASES_PER_CHUNK:
            ai = len(atlas_imgs)
            atlas_imgs.append(Image.new("RGB", (ATLAS_SIZE, ATLAS_SIZE), (120, 120, 120)))
            shelves.append((padded, 0, padded))
            packed_meshes.append([])
            return ai, SLOT_PAD, SLOT_PAD
        return None

    try:
        placed = 0
        for b in buildings:
            slot_sz = choose_slot_size(b.height)
            # If tight, gracefully step slot size down so every building fits!
            slot = alloc_slot(slot_sz)
            if slot is None and slot_sz > 256:
                slot_sz = 256
                slot = alloc_slot(slot_sz)
            if slot is None and slot_sz > 128:
                slot_sz = 128
                slot = alloc_slot(slot_sz)
            if slot is None:
                continue

            ai, px, py = slot
            zf = zip_handles.get(b.zip_path)
            if zf is None:
                zf = zipfile.ZipFile(b.zip_path, "r")
                zip_handles[b.zip_path] = zf

            try:
                raw = zf.read(b.tex_uri)
                img = Image.open(io.BytesIO(raw)).convert("RGB")
            except Exception:
                continue

            # Preserve aspect ratio inside square slot if very non-square
            iw, ih = img.size
            if iw >= ih:
                tw = slot_sz
                th = max(16, int(round(slot_sz * ih / iw)))
            else:
                th = slot_sz
                tw = max(16, int(round(slot_sz * iw / ih)))
            resized = img.resize((tw, th), Image.Resampling.LANCZOS)

            canvas = atlas_imgs[ai]
            canvas.paste(resized, (px, py))
            # 2px edge-bleed clamp to avoid mipmap seam lines!
            arr = np.asarray(resized)
            top_row = Image.fromarray(np.repeat(arr[:1, :, :], SLOT_PAD, axis=0))
            bot_row = Image.fromarray(np.repeat(arr[-1:, :, :], SLOT_PAD, axis=0))
            left_col = Image.fromarray(np.repeat(arr[:, :1, :], SLOT_PAD, axis=1))
            right_col = Image.fromarray(np.repeat(arr[:, -1:, :], SLOT_PAD, axis=1))
            canvas.paste(top_row, (px, py - SLOT_PAD))
            canvas.paste(bot_row, (px, py + th))
            canvas.paste(left_col, (px - SLOT_PAD, py))
            canvas.paste(right_col, (px + tw, py))

            # Exact flipY=true UV remap into mega-atlas pixel box (px, py, tw, th)
            u_old = np.clip(b.uvs[:, 0], 0.0, 1.0)
            v_old = np.clip(b.uvs[:, 1], 0.0, 1.0)
            u_new = (px + u_old * tw) / ATLAS_SIZE
            v_new = 1.0 - (py + (1.0 - v_old) * th) / ATLAS_SIZE
            uv_remapped = np.column_stack([
                np.clip(u_new, 0.0, 1.0),
                np.clip(v_new, 0.0, 1.0),
            ]).astype(np.float32)

            packed_meshes[ai].append((b.positions, b.normals, uv_remapped))
            placed_buildings.append(b)
            placed += 1
    finally:
        for zf in zip_handles.values():
            zf.close()

    # Export WebP atlases
    atlas_files: List[str] = []
    submeshes = []
    for ai, img in enumerate(atlas_imgs):
        if not packed_meshes[ai]:
            continue
        webp_name = f"{chunk_key}_a{ai}.webp"
        webp_path = os.path.join(OUT_DIR, webp_name)
        tmp_png = webp_path + ".tmp.png"
        img.save(tmp_png, format="PNG")
        try:
            subprocess.run(
                ["cwebp", "-quiet", "-q", "76", "-m", "4", tmp_png, "-o", webp_path],
                check=True,
            )
        finally:
            if os.path.exists(tmp_png):
                os.remove(tmp_png)
        atlas_files.append(webp_name)

        pos = np.concatenate([m[0] for m in packed_meshes[ai]], axis=0)
        nrm = np.concatenate([m[1] for m in packed_meshes[ai]], axis=0)
        uv = np.concatenate([m[2] for m in packed_meshes[ai]], axis=0)
        submeshes.append((len(atlas_files) - 1, pos, nrm, uv))

    print(f"  [{chunk_key}] packed {placed}/{len(buildings)} buildings into {len(atlas_files)} WebP atlas(es)")
    return atlas_files, submeshes, placed_buildings


def write_chunk_bin(chunk_key: str, submeshes) -> int:
    """Write compact little-endian LOD2 binary chunk file."""
    bin_path = os.path.join(OUT_DIR, f"{chunk_key}.bin")
    with open(bin_path, "wb") as f:
        f.write(struct.pack("<II", MAGIC_LOD2, len(submeshes)))
        for atlas_idx, pos, nrm, uv in submeshes:
            v_count = len(pos)
            # Non-indexed triangle soup packed cleanly with 0..v_count-1 uint32 indices
            # (matches per-face flat normals & unique UV islands seamlessly)
            i_count = v_count
            f.write(struct.pack("<III", atlas_idx, v_count, i_count))
            f.write(pos.astype("<f4").tobytes())
            nrm_i8 = np.clip(np.round(nrm * 127.0), -127, 127).astype(np.int8)
            f.write(nrm_i8.tobytes())
            uv_u16 = np.clip(np.round(uv * 65535.0), 0, 65535).astype("<u2")
            f.write(uv_u16.tobytes())
            idx = np.arange(i_count, dtype="<u4")
            f.write(idx.tobytes())
    return os.path.getsize(bin_path)


def extract_buildings_from_zip(zip_path: str, manifest: dict, terrain: TerrainSampler) -> List[BuildingData]:
    origin_lat = manifest["originLat"]
    origin_lon = manifest["originLon"]
    mlat = manifest["metersPerDegLat"]
    mlon = manifest["metersPerDegLon"]

    extracted: List[BuildingData] = []
    # Map ring_id -> (tex_uri, uv_array)
    ring_uvs: Dict[str, Tuple[str, np.ndarray]] = {}

    with zipfile.ZipFile(zip_path, "r") as zf:
        gml_names = [n for n in zf.namelist() if n.lower().endswith(".gml")]
        if not gml_names:
            return []
        gml_name = gml_names[0]
        available_jpgs = set(zf.namelist())

        print(f"  Parsing {os.path.basename(zip_path)} ({gml_name})...")
        with zf.open(gml_name) as f:
            for ev, elem in etree.iterparse(f, events=("end",)):
                tag = elem.tag.split("}")[-1]
                if tag == "ParameterizedTexture":
                    uri_el = elem.find("{http://www.opengis.net/citygml/appearance/1.0}imageURI")
                    if uri_el is not None and uri_el.text:
                        tex_uri = uri_el.text.strip().replace("\\", "/")
                        if tex_uri in available_jpgs:
                            for tc in elem.iter("{http://www.opengis.net/citygml/appearance/1.0}textureCoordinates"):
                                rid = tc.get("ring", "").lstrip("#")
                                if rid and tc.text:
                                    try:
                                        uv_vals = np.fromstring(tc.text, sep=" ", dtype=np.float32)
                                        if len(uv_vals) >= 6 and len(uv_vals) % 2 == 0:
                                            ring_uvs[rid] = (tex_uri, uv_vals.reshape(-1, 2))
                                    except Exception:
                                        pass
                    elem.clear()

                elif tag == "Building":
                    tex_counts: Dict[str, int] = defaultdict(int)
                    raw_polys = []
                    for lr in elem.iter("{http://www.opengis.net/gml}LinearRing"):
                        rid = lr.get("{http://www.opengis.net/gml}id", "")
                        if rid not in ring_uvs:
                            continue
                        pl = lr.find("{http://www.opengis.net/gml}posList")
                        if pl is None or not pl.text:
                            continue
                        vals = np.fromstring(pl.text, sep=" ", dtype=np.float64)
                        if len(vals) < 9 or len(vals) % 3 != 0:
                            continue
                        pts_enu = vals.reshape(-1, 3)
                        tex_uri, uvs = ring_uvs[rid]
                        if len(uvs) != len(pts_enu):
                            continue
                        tex_counts[tex_uri] += 1
                        raw_polys.append((tex_uri, pts_enu, uvs))

                    elem.clear()
                    if not raw_polys or not tex_counts:
                        continue

                    # Dominant texture URI for this building
                    dom_uri = max(tex_counts.items(), key=lambda kv: kv[1])[0]
                    # Compute building bounds in MTM8 and project centroid
                    all_pts = np.concatenate([p[1] for p in raw_polys], axis=0)
                    cx_mtm = float(np.mean(all_pts[:, 0]))
                    cy_mtm = float(np.mean(all_pts[:, 1]))
                    cx, cz = mtm8_to_world_xz(cx_mtm, cy_mtm, origin_lat, origin_lon, mlat, mlon)

                    chunk_key = f"{int(math.floor(cx / CHUNK_SIZE))}_{int(math.floor(cz / CHUNK_SIZE))}"
                    if chunk_key not in TARGET_CHUNK_SET:
                        continue
                    if is_excluded(cx, cz):
                        continue

                    min_z_raw = float(all_pts[:, 2].min())
                    max_z_raw = float(all_pts[:, 2].max())
                    height = max_z_raw - min_z_raw
                    if height < 2.5:
                        continue

                    terrain_y = terrain.get_height(cx, cz)
                    # Ground snap with 0.45m slope skirt
                    y_shift = (terrain_y - 0.45) - min_z_raw

                    # Local linear tangent transform relative to building centroid (accurate to <1cm!)
                    d_east_wx = (mtm8_to_world_xz(cx_mtm + 10.0, cy_mtm, origin_lat, origin_lon, mlat, mlon)[0] - cx) / 10.0
                    d_east_wz = (mtm8_to_world_xz(cx_mtm + 10.0, cy_mtm, origin_lat, origin_lon, mlat, mlon)[1] - cz) / 10.0
                    d_north_wx = (mtm8_to_world_xz(cx_mtm, cy_mtm + 10.0, origin_lat, origin_lon, mlat, mlon)[0] - cx) / 10.0
                    d_north_wz = (mtm8_to_world_xz(cx_mtm, cy_mtm + 10.0, origin_lat, origin_lon, mlat, mlon)[1] - cz) / 10.0

                    # Build triangle soup
                    tri_pos: List[np.ndarray] = []
                    tri_nrm: List[np.ndarray] = []
                    tri_uv: List[np.ndarray] = []
                    min_x = 1e9
                    max_x = -1e9
                    min_z = 1e9
                    max_z = -1e9

                    for tex_uri, pts_enu, uvs in raw_polys:
                        if tex_uri != dom_uri:
                            continue
                        de = pts_enu[:, 0] - cx_mtm
                        dn = pts_enu[:, 1] - cy_mtm
                        wx = cx + de * d_east_wx + dn * d_north_wx
                        wz = cz + de * d_east_wz + dn * d_north_wz
                        wy = pts_enu[:, 2] + y_shift
                        wpts = np.column_stack([wx, wy, wz])

                        min_x = min(min_x, float(wx.min()))
                        max_x = max(max_x, float(wx.max()))
                        min_z = min(min_z, float(wz.min()))
                        max_z = max(max_z, float(wz.max()))

                        tris = triangulate_polygon_3d(wpts, uvs)
                        if not tris:
                            continue

                        for a, b, c in tris:
                            p0, p1, p2 = wpts[a], wpts[b], wpts[c]
                            n = np.cross(p1 - p0, p2 - p0)
                            nlen = float(np.linalg.norm(n))
                            if nlen < 1e-5:
                                continue
                            n /= nlen
                            # Enforce upward normals for roofs and outward-from-centroid for vertical walls
                            if abs(n[1]) > 0.65:
                                if n[1] < 0:
                                    p1, p2 = p2, p1
                                    b, c = c, b
                                    n = -n
                            else:
                                mid = (p0 + p1 + p2) / 3.0
                                out_dx, out_dz = mid[0] - cx, mid[2] - cz
                                if n[0] * out_dx + n[2] * out_dz < 0:
                                    p1, p2 = p2, p1
                                    b, c = c, b
                                    n = -n
                            tri_pos.append(np.array([p0, p1, p2], dtype=np.float32))
                            tri_nrm.append(np.array([n, n, n], dtype=np.float32))
                            tri_uv.append(np.array([uvs[a], uvs[b], uvs[c]], dtype=np.float32))

                    if not tri_pos:
                        continue

                    extracted.append(BuildingData(
                        zip_path=zip_path,
                        tex_uri=dom_uri,
                        chunk_key=chunk_key,
                        cx=cx,
                        cz=cz,
                        height=height,
                        min_x=round(min_x, 2),
                        min_z=round(min_z, 2),
                        max_x=round(max_x, 2),
                        max_z=round(max_z, 2),
                        positions=np.concatenate(tri_pos, axis=0),
                        normals=np.concatenate(tri_nrm, axis=0),
                        uvs=np.concatenate(tri_uv, axis=0),
                    ))

    print(f"    -> extracted {len(extracted)} buildings in target chunks")
    return extracted


def main() -> int:
    manifest = load_manifest()
    terrain = TerrainSampler(manifest["terrain"])

    chunk_buckets: Dict[str, List[BuildingData]] = defaultdict(list)
    seen_centroids: Dict[str, List[Tuple[float, float]]] = defaultdict(list)

    for zname in SOURCE_ZIPS:
        zp = os.path.join(ZIP_DIR, zname)
        if not os.path.exists(zp):
            print(f"  SKIP missing {zp}")
            continue
        bldgs = extract_buildings_from_zip(zp, manifest, terrain)
        kept = 0
        for b in bldgs:
            # Deduplicate overlapping buildings across adjacent CityGML zips (< 2.0m centroid)
            dup = False
            for sx, sz in seen_centroids[b.chunk_key]:
                if abs(b.cx - sx) < 2.0 and abs(b.cz - sz) < 2.0:
                    dup = True
                    break
            if dup:
                continue
            seen_centroids[b.chunk_key].append((b.cx, b.cz))
            chunk_buckets[b.chunk_key].append(b)
            kept += 1
        print(f"    -> kept {kept} unique buildings (deduped)")

    # Remove stale files in OUT_DIR
    for old in os.listdir(OUT_DIR):
        if old.endswith((".bin", ".webp", ".json")):
            os.remove(os.path.join(OUT_DIR, old))

    index_data = {"version": 1, "source": "Ville de Montréal — Maquette numérique LOD2 (CC-BY 4.0)", "chunks": {}}
    total_bytes = 0
    total_bldgs = 0

    print("\nPacking WebP mega-atlases & writing binary LOD2 chunks...")
    for ck in TARGET_CHUNKS:
        bldgs = chunk_buckets.get(ck, [])
        if not bldgs:
            continue
        atlas_files, submeshes, placed_bldgs = pack_chunk_atlases(ck, bldgs)
        if not submeshes:
            continue
        bin_bytes = write_chunk_bin(ck, submeshes)
        atlas_bytes = sum(os.path.getsize(os.path.join(OUT_DIR, af)) for af in atlas_files)
        total_bytes += bin_bytes + atlas_bytes
        total_bldgs += len(placed_bldgs)

        # Save footprint AABBs ONLY for buildings actually packed into this chunk's .bin/atlases!
        # (Prevents suppressing Overture fallback boxes where a CityGML building was skipped.)
        footprints = [[b.min_x, b.min_z, b.max_x, b.max_z] for b in placed_bldgs]
        index_data["chunks"][ck] = {
            "bin": f"{ck}.bin",
            "atlases": atlas_files,
            "buildingCount": len(placed_bldgs),
            "footprints": footprints,
        }
        print(f"    -> {ck}.bin ({bin_bytes/1024:.0f} KB) + {len(atlas_files)} atlases ({atlas_bytes/1024:.0f} KB) = {(bin_bytes+atlas_bytes)/1024:.0f} KB")

    idx_path = os.path.join(OUT_DIR, "index.json")
    with open(idx_path, "w", encoding="utf-8") as f:
        json.dump(index_data, f, separators=(",", ":"))
    idx_bytes = os.path.getsize(idx_path)
    total_bytes += idx_bytes

    print(f"\nDONE! {len(index_data['chunks'])} LOD2 chunks | {total_bldgs} real photographed Montreal buildings")
    print(f"index.json: {idx_bytes/1024:.1f} KB | Total public/lod2/: {total_bytes/(1024*1024):.2f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
