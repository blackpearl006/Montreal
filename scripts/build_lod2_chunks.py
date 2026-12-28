#!/usr/bin/env python3
"""
Convert ALL official City of Montréal LOD2 CityGML zips overlapping Zone A
(https://donnees.montreal.ca/ — CC-BY 4.0) into compact, geometry-only,
lazy-streamed binary mesh chunks (`public/lod2/{chunk}.bin`) + `public/lod2/index.json`.

- Geometry ONLY (WallSurface submesh 0, RoofSurface submesh 1), NO photo atlases (`*_a*.webp`).
- Skips `GroundSurface` (used only for ground elevation + footprint AABB) to cut size & avoid
  underground z-fighting.
- Deduplicates vertices per submesh for ~40% smaller `.bin` files and faster GPU rendering.
- Encodes semantic per-building style seed (`uv.x`) and height-above-ground (`uv.y = h / 64m`)
  so world-space architectural PBR + interior-mapping shaders align floors cleanly on sloped terrain.
- Excludes McGill Roddick Gates (`-537.3, 123.5`, r=22 m), hero landmarks, and the Lachine Canal.
- Includes cross-chunk boundary footprints so `ChunkWorldStore` suppresses Overture overlaps cleanly.

Usage:
  python3 scripts/build_lod2_chunks.py
"""
import glob
import json
import math
import os
import struct
import sys
import time
import zipfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from typing import Dict, List, Optional, Set, Tuple

import numpy as np
from lxml import etree

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Override with `MTL_LOD2_ZIP_DIR=/path/to/zipfiles` when running outside the default layout.
# When adding a new hero landmark, append its footprint AABB to `EXCLUDE_AABBS` below
# (and to `src/world/workers/chunkBuffers.ts`) so generic LOD2 geometry never clips it.
ZIP_DIR = os.environ.get("MTL_LOD2_ZIP_DIR", os.path.join(os.path.dirname(PROJECT_ROOT), "zipfiles"))
MANIFEST_PATH = os.path.join(PROJECT_ROOT, "public", "chunks", "manifest.json")
OUT_DIR = os.path.join(PROJECT_ROOT, "public", "lod2")
os.makedirs(OUT_DIR, exist_ok=True)

MAGIC_LOD2 = 0x32444F4C  # "LOD2" little-endian
SUBMESH_WALL = 0
SUBMESH_ROOF = 1
MAX_FILE_BYTES = 90 * 1024 * 1024  # Hard per-file cap (<90 MB)
MAX_HEIGHT_ENCODE_M = 64.0

# Exact hero AABB exclusions matching src/world/workers/chunkBuffers.ts
EXCLUDE_AABBS: List[Tuple[float, float, float, float]] = [
    (161.0, -391.0, 397.0, -154.0),    # Complexe Desjardins full block (all 3 towers + podium)
    (-892.0, 816.0, -810.0, 892.0),    # Concordia Hall Building
    (1430.0, -520.0, 1620.0, -290.0),  # La Grande Roue + Bassin Bonsecours + Voiles en Voiles
    (1245.0, -60.0, 1340.0, 110.0),    # Montreal Science Centre & IMAX pier
    (1630.0, -835.0, 1770.0, -640.0),  # Tour de l'Horloge & Plage de l'Horloge
    (1835.0, 455.0, 1995.0, 695.0),    # Habitat 67
    (1038.0, -450.0, 1124.0, -402.0),  # Montréal City Hall (lm-city-hall)
    (1128.0, -437.0, 1186.0, -399.0),  # Château Ramezay (lm-chateau-ramezay, +3m eave margin)
    (-218.0, 495.0, -124.0, 571.0),    # Sun Life Building (lm-sun-life)
    (-103.0, 804.0, 0.0, 872.0),       # Windsor Station (lm-windsor-station)
    (-160.0, 944.0, -28.0, 1048.0),    # Bell Centre (lm-bell-centre)
    (-989.0, 658.0, -909.0, 717.0),    # Montreal Museum of Fine Arts (lm-mbam, +3m eave margin)
    (2800.0, -1065.0, 2905.0, -955.0), # La Biosphère (lm-biosphere)
]

# Exact exclusion circles for hand-sculpted hero landmarks & Roddick Gates!
EXCLUDE_CIRCLES: List[Tuple[float, float, float]] = [
    (-537.3, 123.5, 22.0),   # McGill Roddick Gates (NEVER block hero gates & campus drive!)
    (-757.0, -21.0, 44.0),   # McGill Arts Building (heroDistricts.ts)
    (-717.8, 22.2, 24.0),    # McGill Lower Campus Drive plaza
    (-851.4, 854.1, 44.0),   # Concordia Hall Building
    (-802.1, 1046.8, 38.0),  # Concordia EV Building
    (-868.2, 1079.7, 35.0),  # Concordia JMSB (MB)
    (919.9, 58.8, 42.0),     # Notre-Dame Basilica
    (-22.9, 644.5, 36.0),    # Mary, Queen of the World Cathedral
    (-166.7, 138.6, 32.0),   # Christ Church Cathedral
    (239.3, 160.3, 30.0),    # St. Patrick's Basilica
    (624.1, 66.7, 46.0),     # Palais des congrès de Montréal
    (1285.7, -435.0, 55.0),  # Marché Bonsecours
    (148.3, -313.9, 28.0),   # Quartier des Spectacles festival stage
    (-1540.9, 150.0, 46.0),  # Chalet du Mont-Royal & Belvédère Kondiaronk
    (-1544.8, -433.4, 22.0), # Mount Royal Cross
    (2853.4, -1009.8, 56.0), # La Biosphère (reconciled OSM/LANDMARKS_30 coord)
    (1138.3, 1232.4, 46.0),  # Farine Five Roses grain elevator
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

BLDG_NS = "{http://www.opengis.net/citygml/building/1.0}"
GML_NS = "{http://www.opengis.net/gml}"
BLDG_TAG = f"{BLDG_NS}Building"
BOUNDED_BY_TAG = f"{BLDG_NS}boundedBy"
EXTERIOR_RING_PATH = f".//{GML_NS}exterior/{GML_NS}LinearRing"
ANY_RING_PATH = f".//{GML_NS}LinearRing"
POSLIST_TAG = f"{GML_NS}posList"


def load_manifest() -> dict:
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


def mtm8_to_world_xz(
    E: float, N: float, origin_lat: float, origin_lon: float, mlat: float, mlon: float
) -> Tuple[float, float]:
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
            + (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * T1 * T1 - 252.0 * ep2 - 3.0 * C1 * C1)
            * (D ** 6)
            / 720.0
        )
    )
    lon = math.degrees(
        lon_cm
        + (
            D
            - (1.0 + 2.0 * T1 + C1) * (D ** 3) / 6.0
            + (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * C1 * C1 + 8.0 * ep2 + 24.0 * T1 * T1)
            * (D ** 5)
            / 120.0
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


def is_point_excluded(x: float, z: float) -> bool:
    for min_x, min_z, max_x, max_z in EXCLUDE_AABBS:
        if min_x <= x <= max_x and min_z <= z <= max_z:
            return True
    for ex, ez, r in EXCLUDE_CIRCLES:
        dx = x - ex
        dz = z - ez
        if dx * dx + dz * dz < r * r:
            return True
    return is_in_canal(x, z)


def aabb_hits_roddick_gates(min_x: float, min_z: float, max_x: float, max_z: float) -> bool:
    """Closest-point-on-AABB check against Roddick Gates (-537.3, 123.5, r=22m)."""
    gx, gz, gr = -537.3, 123.5, 22.0
    qx = max(min_x, min(gx, max_x))
    qz = max(min_z, min(gz, max_z))
    dx = qx - gx
    dz = qz - gz
    return dx * dx + dz * dz < gr * gr


def hash_unit(cx: float, cz: float) -> float:
    """Deterministic [0, 1) hash from rounded world centroid."""
    v = math.sin(round(cx, 1) * 127.1 + round(cz, 1) * 311.7) * 43758.5453123
    return v - math.floor(v)


def compute_building_style_seed(cx: float, cz: float, height: float) -> float:
    """
    Encode district-authentic Montreal architectural palette + per-building variation into [0, 1]:
      [0.00, 0.37) -> Montreal warm red / terracotta / brownstone triplex brick
      [0.37, 0.72) -> Classic Montreal greystone & dressed limestone
      [0.72, 1.00] -> Downtown glass curtain-wall & modernist charcoal/steel tower
    """
    h = hash_unit(cx, cz)
    h2 = hash_unit(cx * 1.7 + 13.3, cz * 1.3 - 7.1)

    if height >= 45.0:
        # Tall towers: predominantly modern curtain-wall glass + limestone high-rises
        if h < 0.65:
            return 0.73 + h2 * 0.26
        return 0.42 + h2 * 0.28

    in_old_mtl = (350.0 <= cx <= 1650.0) and (-700.0 <= cz <= 650.0)
    in_plateau = (-2600.0 <= cx <= 1200.0) and (cz <= -550.0)
    in_sud_ouest = cz >= 900.0
    in_downtown_core = (-950.0 <= cx <= 450.0) and (-550.0 <= cz <= 900.0)

    if in_old_mtl:
        # Historic Montreal greystone & warm limestone with heritage brick accents
        if h < 0.72:
            return 0.38 + h2 * 0.32
        return 0.04 + h2 * 0.31

    if in_downtown_core:
        if height >= 22.0:
            if h < 0.46:
                return 0.73 + h2 * 0.26
            if h < 0.80:
                return 0.38 + h2 * 0.32
            return 0.04 + h2 * 0.31
        if h < 0.48:
            return 0.38 + h2 * 0.32
        if h < 0.82:
            return 0.04 + h2 * 0.31
        return 0.73 + h2 * 0.24

    if in_plateau:
        # Iconic Plateau / Mile End red, ochre, and brown triplex brick + greystone bays
        if h < 0.68:
            return 0.01 + h2 * 0.35
        if h < 0.94:
            return 0.38 + h2 * 0.32
        return 0.73 + h2 * 0.20

    if in_sud_ouest:
        # Griffintown / Saint-Henri heritage industrial brick + contemporary glass lofts
        if h < 0.56:
            return 0.02 + h2 * 0.34
        if h < 0.80:
            return 0.38 + h2 * 0.32
        return 0.73 + h2 * 0.24

    # Outremont / Mount Royal flanks / East end: balanced brick & greystone
    if h < 0.55:
        return 0.02 + h2 * 0.34
    if h < 0.92:
        return 0.38 + h2 * 0.32
    return 0.73 + h2 * 0.22


def triangulate_polygon_3d(pts: np.ndarray) -> List[Tuple[int, int, int]]:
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

    # Newell normal for best-fit projection plane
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

    # Ear clipping on p2 preserving original polygon winding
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
            for k in range(1, len(idxs) - 1):
                tris.append(
                    (idxs[0], idxs[k], idxs[k + 1])
                    if area2 >= 0
                    else (idxs[0], idxs[k + 1], idxs[k])
                )
            return tris
    if len(idxs) == 3:
        tris.append((idxs[0], idxs[1], idxs[2]) if area2 >= 0 else (idxs[0], idxs[2], idxs[1]))
    return tris


@dataclass
class BuildingMesh:
    chunk_key: str
    cx: float
    cz: float
    min_x: float
    min_z: float
    max_x: float
    max_z: float
    wall_pos: Optional[np.ndarray]
    wall_nrm: Optional[np.ndarray]
    wall_uv: Optional[np.ndarray]
    roof_pos: Optional[np.ndarray]
    roof_nrm: Optional[np.ndarray]
    roof_uv: Optional[np.ndarray]


def _extract_rings(elem) -> List[np.ndarray]:
    rings = elem.findall(EXTERIOR_RING_PATH)
    if not rings:
        rings = elem.findall(ANY_RING_PATH)
    out: List[np.ndarray] = []
    for lr in rings:
        pl = lr.find(POSLIST_TAG)
        if pl is None or not pl.text:
            continue
        vals = np.fromstring(pl.text, sep=" ", dtype=np.float64)
        if len(vals) >= 9 and len(vals) % 3 == 0:
            out.append(vals.reshape(-1, 3))
    return out


# Global worker state initialized once per process
_WORKER_MANIFEST: Optional[dict] = None
_WORKER_TERRAIN: Optional[TerrainSampler] = None
_WORKER_VALID_CHUNKS: Optional[Set[str]] = None


def _init_worker(manifest: dict):
    global _WORKER_MANIFEST, _WORKER_TERRAIN, _WORKER_VALID_CHUNKS
    _WORKER_MANIFEST = manifest
    _WORKER_TERRAIN = TerrainSampler(manifest["terrain"])
    _WORKER_VALID_CHUNKS = set(manifest["chunks"])


def extract_buildings_from_zip(zip_path: str) -> Tuple[str, List[BuildingMesh], float]:
    t0 = time.time()
    manifest = _WORKER_MANIFEST
    terrain = _WORKER_TERRAIN
    valid_chunks = _WORKER_VALID_CHUNKS
    assert manifest is not None and terrain is not None and valid_chunks is not None

    origin_lat = float(manifest["originLat"])
    origin_lon = float(manifest["originLon"])
    mlat = float(manifest["metersPerDegLat"])
    mlon = float(manifest["metersPerDegLon"])
    chunk_size = float(manifest["chunkSize"])
    bounds = manifest["bounds"]
    b_min_x = float(bounds["minX"])
    b_max_x = float(bounds["maxX"])
    b_min_z = float(bounds["minZ"])
    b_max_z = float(bounds["maxZ"])

    extracted: List[BuildingMesh] = []

    with zipfile.ZipFile(zip_path, "r") as zf:
        gml_names = [n for n in zf.namelist() if n.lower().endswith(".gml")]
        if not gml_names:
            return os.path.basename(zip_path), [], time.time() - t0
        gml_name = gml_names[0]

        with zf.open(gml_name) as f:
            for _ev, elem in etree.iterparse(f, events=("end",), tag=BLDG_TAG):
                wall_raw: List[np.ndarray] = []
                roof_raw: List[np.ndarray] = []
                other_raw: List[np.ndarray] = []
                ground_raw: List[np.ndarray] = []

                bounded_bys = elem.findall(BOUNDED_BY_TAG)
                if bounded_bys:
                    for bb in bounded_bys:
                        for surf in bb:
                            st = surf.tag.split("}")[-1]
                            rings = _extract_rings(surf)
                            if not rings:
                                continue
                            if st == "GroundSurface":
                                ground_raw.extend(rings)
                            elif st == "RoofSurface":
                                roof_raw.extend(rings)
                            elif st == "WallSurface":
                                wall_raw.extend(rings)
                            else:
                                other_raw.extend(rings)
                else:
                    other_raw.extend(_extract_rings(elem))

                elem.clear()

                if not (wall_raw or roof_raw or other_raw):
                    continue

                # Compute MTM8 centroid & elevation bounds from all rings (including ground)
                all_groups = wall_raw + roof_raw + other_raw + ground_raw
                all_pts = np.concatenate(all_groups, axis=0)
                cx_mtm = float(np.mean(all_pts[:, 0]))
                cy_mtm = float(np.mean(all_pts[:, 1]))
                cx, cz = mtm8_to_world_xz(cx_mtm, cy_mtm, origin_lat, origin_lon, mlat, mlon)

                if cx < b_min_x or cx > b_max_x or cz < b_min_z or cz > b_max_z:
                    continue

                chunk_key = f"{int(math.floor(cx / chunk_size))}_{int(math.floor(cz / chunk_size))}"
                if chunk_key not in valid_chunks:
                    continue
                if is_point_excluded(cx, cz):
                    continue

                min_z_raw = float(all_pts[:, 2].min())
                max_z_raw = float(all_pts[:, 2].max())
                height = max_z_raw - min_z_raw
                if height < 2.5:
                    continue

                # Local linear tangent transform around building centroid (accurate to <1 cm)
                ex1, ez1 = mtm8_to_world_xz(cx_mtm + 10.0, cy_mtm, origin_lat, origin_lon, mlat, mlon)
                nx1, nz1 = mtm8_to_world_xz(cx_mtm, cy_mtm + 10.0, origin_lat, origin_lon, mlat, mlon)
                d_east_wx = (ex1 - cx) * 0.1
                d_east_wz = (ez1 - cz) * 0.1
                d_north_wx = (nx1 - cx) * 0.1
                d_north_wz = (nz1 - cz) * 0.1

                # Compute footprint AABB in world XZ
                de_all = all_pts[:, 0] - cx_mtm
                dn_all = all_pts[:, 1] - cy_mtm
                wx_all = cx + de_all * d_east_wx + dn_all * d_north_wx
                wz_all = cz + de_all * d_east_wz + dn_all * d_north_wz
                min_x = float(wx_all.min())
                max_x = float(wx_all.max())
                min_z = float(wz_all.min())
                max_z = float(wz_all.max())

                # Never allow any building footprint overlapping McGill Roddick Gates!
                if aabb_hits_roddick_gates(min_x, min_z, max_x, max_z):
                    continue

                # Slope-safe ground snap: CityGML Z already follows real hillside elevation, so
                # compute datum delta (terrain_y - raw_z) at the building's lowest points so even
                # 250m-wide Mount Royal hillside complexes NEVER float above the downhill slope!
                z_all = all_pts[:, 2]
                low_mask = z_all <= (min_z_raw + 2.0)
                low_idx = np.nonzero(low_mask)[0]
                step = max(1, len(low_idx) // 24)
                deltas = [
                    terrain.get_height(float(wx_all[i]), float(wz_all[i])) - float(z_all[i])
                    for i in low_idx[::step]
                ]
                terrain_c = terrain.get_height(cx, cz)
                if deltas:
                    y_shift = min(deltas) - 0.50
                else:
                    y_shift = (terrain_c - 0.50) - min_z_raw
                ground_ref_y = min_z_raw + y_shift + 0.50  # sidewalk level reference for floor/storefront alignment

                style_seed = compute_building_style_seed(cx, cz, height)

                w_pos: List[np.ndarray] = []
                w_nrm: List[np.ndarray] = []
                w_uv: List[np.ndarray] = []
                r_pos: List[np.ndarray] = []
                r_nrm: List[np.ndarray] = []
                r_uv: List[np.ndarray] = []

                def emit_polys(poly_list: List[np.ndarray], forced_kind: int):
                    # forced_kind: 0=wall, 1=roof, -1=auto by normal
                    for pts_enu in poly_list:
                        de = pts_enu[:, 0] - cx_mtm
                        dn = pts_enu[:, 1] - cy_mtm
                        wx = cx + de * d_east_wx + dn * d_north_wx
                        wz = cz + de * d_east_wz + dn * d_north_wz
                        wy = pts_enu[:, 2] + y_shift
                        wpts = np.column_stack([wx, wy, wz])

                        tris = triangulate_polygon_3d(wpts)
                        if not tris:
                            continue

                        for a, b, c in tris:
                            p0, p1, p2 = wpts[a], wpts[b], wpts[c]
                            n = np.cross(p1 - p0, p2 - p0)
                            nlen = float(np.linalg.norm(n))
                            if nlen < 1e-4:
                                continue
                            n /= nlen

                            kind = forced_kind
                            if kind < 0:
                                kind = SUBMESH_ROOF if abs(n[1]) > 0.55 else SUBMESH_WALL

                            if kind == SUBMESH_ROOF:
                                # Ensure roof triangles face upward (+Y)
                                if n[1] < -0.05:
                                    p1, p2 = p2, p1
                                    n = -n
                            else:
                                # Drop stray flat downward underside caps inside WallSurface
                                if n[1] < -0.78 and max(p0[1], p1[1], p2[1]) < ground_ref_y + 0.3:
                                    continue

                            v0 = max(0.0, min(1.0, (p0[1] - ground_ref_y) / MAX_HEIGHT_ENCODE_M))
                            v1 = max(0.0, min(1.0, (p1[1] - ground_ref_y) / MAX_HEIGHT_ENCODE_M))
                            v2 = max(0.0, min(1.0, (p2[1] - ground_ref_y) / MAX_HEIGHT_ENCODE_M))

                            tp = np.array([p0, p1, p2], dtype=np.float32)
                            tn = np.array([n, n, n], dtype=np.float32)
                            tu = np.array(
                                [[style_seed, v0], [style_seed, v1], [style_seed, v2]],
                                dtype=np.float32,
                            )

                            if kind == SUBMESH_ROOF:
                                r_pos.append(tp)
                                r_nrm.append(tn)
                                r_uv.append(tu)
                            else:
                                w_pos.append(tp)
                                w_nrm.append(tn)
                                w_uv.append(tu)

                emit_polys(wall_raw, SUBMESH_WALL)
                emit_polys(roof_raw, SUBMESH_ROOF)
                if other_raw:
                    emit_polys(other_raw, -1)

                if not w_pos and not r_pos:
                    continue

                extracted.append(
                    BuildingMesh(
                        chunk_key=chunk_key,
                        cx=cx,
                        cz=cz,
                        min_x=min_x,
                        min_z=min_z,
                        max_x=max_x,
                        max_z=max_z,
                        wall_pos=np.concatenate(w_pos, axis=0) if w_pos else None,
                        wall_nrm=np.concatenate(w_nrm, axis=0) if w_nrm else None,
                        wall_uv=np.concatenate(w_uv, axis=0) if w_uv else None,
                        roof_pos=np.concatenate(r_pos, axis=0) if r_pos else None,
                        roof_nrm=np.concatenate(r_nrm, axis=0) if r_nrm else None,
                        roof_uv=np.concatenate(r_uv, axis=0) if r_uv else None,
                    )
                )

    return os.path.basename(zip_path), extracted, time.time() - t0


def pack_indexed_submesh(
    pos: np.ndarray, nrm: np.ndarray, uv: np.ndarray
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Deduplicate identical (1mm quantized pos, int8 normal, uint16 uv) vertices within a submesh.
    Preserves exact flat/sharp normals while cutting vertex buffer size by ~40-50%.
    """
    pos_f32 = pos.astype("<f4", copy=False)
    nrm_i8 = np.clip(np.round(nrm * 127.0), -127, 127).astype(np.int8)
    uv_u16 = np.clip(np.round(uv * 65535.0), 0, 65535).astype("<u2")

    n_verts = len(pos_f32)
    if n_verts == 0:
        return pos_f32, nrm_i8, uv_u16, np.empty(0, dtype="<u4")

    # Build packed structured key: 3x int32 (mm) + 3x int8 (normal) + 2x uint16 (uv)
    key_dtype = np.dtype(
        [
            ("px", "<i4"),
            ("py", "<i4"),
            ("pz", "<i4"),
            ("nx", "i1"),
            ("ny", "i1"),
            ("nz", "i1"),
            ("u", "<u2"),
            ("v", "<u2"),
        ]
    )
    keys = np.empty(n_verts, dtype=key_dtype)
    qpos = np.round(pos_f32 * 1000.0).astype("<i4")
    keys["px"] = qpos[:, 0]
    keys["py"] = qpos[:, 1]
    keys["pz"] = qpos[:, 2]
    keys["nx"] = nrm_i8[:, 0]
    keys["ny"] = nrm_i8[:, 1]
    keys["nz"] = nrm_i8[:, 2]
    keys["u"] = uv_u16[:, 0]
    keys["v"] = uv_u16[:, 1]

    _, first_idx, inverse = np.unique(keys, return_index=True, return_inverse=True)
    return pos_f32[first_idx], nrm_i8[first_idx], uv_u16[first_idx], inverse.astype("<u4")


def write_chunk_bin(
    chunk_key: str,
    submeshes: List[Tuple[int, np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
) -> int:
    """Write compact little-endian LOD2 binary chunk file (`LOD2` magic)."""
    bin_path = os.path.join(OUT_DIR, f"{chunk_key}.bin")
    with open(bin_path, "wb") as f:
        f.write(struct.pack("<II", MAGIC_LOD2, len(submeshes)))
        for surf_type, pos_f32, nrm_i8, uv_u16, idx_u32 in submeshes:
            v_count = len(pos_f32)
            i_count = len(idx_u32)
            f.write(struct.pack("<III", surf_type, v_count, i_count))
            f.write(pos_f32.tobytes())
            f.write(nrm_i8.tobytes())
            f.write(uv_u16.tobytes())
            f.write(idx_u32.tobytes())
    size = os.path.getsize(bin_path)
    if size >= MAX_FILE_BYTES:
        raise RuntimeError(
            f"LOD2 chunk {chunk_key}.bin exceeded 90 MB hard cap: {size / (1024 * 1024):.2f} MB"
        )
    return size


def _rasterize_triangles_to_cells(
    pos: np.ndarray, idx: np.ndarray, cell_size: float, occupied: Set[Tuple[int, int]]
) -> None:
    """
    Mark exact 2D `cell_size` m grid cells covered by triangles in (pos, idx).
    Uses exact triangle vertex + centroid + interior grid sampling so diagonal or
    multi-block CityGML groups never emit oversized empty-space AABBs while 100% of
    real building interiors are covered.
    """
    if len(idx) < 3:
        return
    inv = 1.0 / cell_size
    tris = idx.reshape(-1, 3)
    p0 = pos[tris[:, 0]]
    p1 = pos[tris[:, 1]]
    p2 = pos[tris[:, 2]]

    # Vectorized vertex + centroid cell marking
    for px, pz in (
        (p0[:, 0], p0[:, 2]),
        (p1[:, 0], p1[:, 2]),
        (p2[:, 0], p2[:, 2]),
        ((p0[:, 0] + p1[:, 0] + p2[:, 0]) / 3.0, (p0[:, 2] + p1[:, 2] + p2[:, 2]) / 3.0),
    ):
        gx = np.floor(px * inv).astype(np.int32)
        gz = np.floor(pz * inv).astype(np.int32)
        pairs = np.unique(np.column_stack([gx, gz]), axis=0)
        for cx_i, cz_i in pairs:
            occupied.add((int(cx_i), int(cz_i)))

    # For large roof/wall triangles spanning > 1.5 cells, sample interior cell centers
    min_x = np.minimum(np.minimum(p0[:, 0], p1[:, 0]), p2[:, 0])
    max_x = np.maximum(np.maximum(p0[:, 0], p1[:, 0]), p2[:, 0])
    min_z = np.minimum(np.minimum(p0[:, 2], p1[:, 2]), p2[:, 2])
    max_z = np.maximum(np.maximum(p0[:, 2], p1[:, 2]), p2[:, 2])
    big_mask = ((max_x - min_x) > cell_size * 1.4) | ((max_z - min_z) > cell_size * 1.4)
    big_indices = np.nonzero(big_mask)[0]
    for ti in big_indices:
        ax, az = float(p0[ti, 0]), float(p0[ti, 2])
        bx, bz = float(p1[ti, 0]), float(p1[ti, 2])
        cx, cz = float(p2[ti, 0]), float(p2[ti, 2])
        gx0 = int(math.floor(min(ax, bx, cx) * inv))
        gx1 = int(math.floor(max(ax, bx, cx) * inv))
        gz0 = int(math.floor(min(az, bz, cz) * inv))
        gz1 = int(math.floor(max(az, bz, cz) * inv))
        # Guard degenerate huge triangles
        if (gx1 - gx0 + 1) * (gz1 - gz0 + 1) > 400:
            continue
        v0x, v0z = cx - ax, cz - az
        v1x, v1z = bx - ax, bz - az
        denom = v0x * v1z - v1x * v0z
        if abs(denom) < 1e-4:
            continue
        inv_d = 1.0 / denom
        for gxi in range(gx0, gx1 + 1):
            qx = (gxi + 0.5) * cell_size - ax
            for gzi in range(gz0, gz1 + 1):
                if (gxi, gzi) in occupied:
                    continue
                qz = (gzi + 0.5) * cell_size - az
                u = (qx * v1z - v1x * qz) * inv_d
                v = (v0x * qz - qx * v0z) * inv_d
                if u >= -0.15 and v >= -0.15 and (u + v) <= 1.15:
                    occupied.add((gxi, gzi))


def _merge_cells_to_rectangles(
    cells: Set[Tuple[int, int]], cell_size: float, max_span_cells: int = 8
) -> List[List[int]]:
    """
    Greedily merge occupied 2D grid cells into maximal axis-aligned rectangles.
    Cuts per-chunk footprint counts by 4-8x (boosting ChunkWorldStore suppression speed)
    without ever swallowing empty streets, parks, or non-LOD2 blocks.
    """
    remaining = set(cells)
    rects: List[List[int]] = []
    # Sort row-major (z, x) for deterministic compact packing
    for gz, gx in sorted((z, x) for (x, z) in remaining):
        if (gx, gz) not in remaining:
            continue
        # Expand width along +x
        w = 1
        while w < max_span_cells and (gx + w, gz) in remaining:
            w += 1
        # Expand height along +z while full row width is occupied
        h = 1
        while h < max_span_cells:
            row_ok = True
            for dx in range(w):
                if (gx + dx, gz + h) not in remaining:
                    row_ok = False
                    break
            if not row_ok:
                break
            h += 1
        for dz in range(h):
            for dx in range(w):
                remaining.discard((gx + dx, gz + dz))
        rects.append(
            [
                int(round(gx * cell_size)),
                int(round(gz * cell_size)),
                int(round((gx + w) * cell_size)),
                int(round((gz + h) * cell_size)),
            ]
        )
    return rects


def _filter_hero_triangles(pos: np.ndarray, idx: np.ndarray) -> np.ndarray:
    """Drop any individual triangle whose XZ AABB overlaps a hero landmark or Roddick Gates."""
    if len(idx) < 3:
        return idx
    tris = idx.reshape(-1, 3)
    tx0 = pos[tris, 0].min(axis=1)
    tx1 = pos[tris, 0].max(axis=1)
    tz0 = pos[tris, 2].min(axis=1)
    tz1 = pos[tris, 2].max(axis=1)
    cx = (pos[tris[:, 0], 0] + pos[tris[:, 1], 0] + pos[tris[:, 2], 0]) / 3.0
    cz = (pos[tris[:, 0], 2] + pos[tris[:, 1], 2] + pos[tris[:, 2], 2]) / 3.0
    keep = np.ones(len(tris), dtype=bool)
    for min_x, min_z, max_x, max_z in EXCLUDE_AABBS:
        hit = (tx1 >= min_x) & (tx0 <= max_x) & (tz1 >= min_z) & (tz0 <= max_z)
        keep &= ~hit
    for ex, ez, r in EXCLUDE_CIRCLES:
        hit = ((cx - ex) ** 2 + (cz - ez) ** 2) < (r * r)
        keep &= ~hit
    if keep.all():
        return idx
    return tris[keep].reshape(-1).astype("<u4")


def _read_chunk_bin(
    bin_path: str,
) -> List[Tuple[int, np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    data = open(bin_path, "rb").read()
    magic, n_sub = struct.unpack_from("<II", data, 0)
    assert magic == MAGIC_LOD2, f"Bad magic in {bin_path}"
    off = 8
    out = []
    for _ in range(n_sub):
        st, vc, ic = struct.unpack_from("<III", data, off)
        off += 12
        pos = np.frombuffer(data, dtype="<f4", count=vc * 3, offset=off).reshape(-1, 3).copy()
        off += vc * 12
        nrm = np.frombuffer(data, dtype=np.int8, count=vc * 3, offset=off).reshape(-1, 3).copy()
        off += vc * 3
        uv = np.frombuffer(data, dtype="<u2", count=vc * 2, offset=off).reshape(-1, 2).copy()
        off += vc * 4
        idx = np.frombuffer(data, dtype="<u4", count=ic, offset=off).copy()
        off += ic * 4
        out.append((st, pos, nrm, uv, idx))
    return out


def rebuild_index_and_filter_bins(manifest: dict, bldg_counts: Optional[Dict[str, int]] = None) -> int:
    """
    Filter any hero-excluded triangles out of existing `.bin` files and rebuild
    compact merged-rectangle `index.json` footprints across all chunks.
    """
    t0 = time.time()
    chunk_size = float(manifest["chunkSize"])
    valid_chunks = set(manifest["chunks"])
    cell_size = 10.0

    # Preserve existing building counts if running --rebuild-index-only
    if bldg_counts is None:
        bldg_counts = {}
        idx_path = os.path.join(OUT_DIR, "index.json")
        if os.path.exists(idx_path):
            old = json.load(open(idx_path, "r", encoding="utf-8"))
            for ck, entry in old.get("chunks", {}).items():
                bldg_counts[ck] = int(entry.get("buildingCount", 0))

    terrain = TerrainSampler(manifest["terrain"])
    bin_files = sorted(glob.glob(os.path.join(OUT_DIR, "*.bin")))
    global_cells: Set[Tuple[int, int]] = set()
    active_chunks: List[str] = []
    total_bin_bytes = 0
    total_tris = 0
    total_verts = 0
    stripped_tris = 0
    seated_bldgs = 0
    max_bin_bytes = 0
    max_bin_key = ""

    for bp in bin_files:
        ck = os.path.splitext(os.path.basename(bp))[0]
        if ck not in valid_chunks:
            continue
        submeshes = _read_chunk_bin(bp)
        changed = False

        # Seat any hillside building (grouped by uv[:, 0] styleSeed) whose lowest vertices sit > 0.8m above local terrain
        seed_shifts: Dict[int, float] = {}
        for st, pos, _nrm, uv, _idx in submeshes:
            if st != SUBMESH_WALL or len(pos) == 0:
                continue
            seeds = uv[:, 0]
            uniq, inv = np.unique(seeds, return_inverse=True)
            for ui in range(len(uniq)):
                p = pos[inv == ui]
                if len(p) == 0:
                    continue
                miny = float(p[:, 1].min())
                bot = p[p[:, 1] <= miny + 1.5]
                step = max(1, len(bot) // 24)
                gaps = [
                    float(b[1]) - terrain.get_height(float(b[0]), float(b[2]))
                    for b in bot[::step]
                ]
                if gaps and min(gaps) > 0.8:
                    # Drop building cleanly onto terrain with 0.55m slope skirt
                    seed_shifts[int(uniq[ui])] = -(max(gaps) + 0.55) if (max(gaps) - min(gaps) < 8.0) else -(min(gaps) + 0.55)
        if seed_shifts:
            seated_bldgs += len(seed_shifts)
            changed = True
            for _st, pos, _nrm, uv, _idx in submeshes:
                seeds = uv[:, 0]
                for s_val, dy in seed_shifts.items():
                    mask = seeds == s_val
                    if mask.any():
                        pos[mask, 1] += dy

        new_submeshes = []
        for st, pos, nrm, uv, idx in submeshes:
            filtered_idx = _filter_hero_triangles(pos, idx)
            if len(filtered_idx) != len(idx):
                stripped_tris += (len(idx) - len(filtered_idx)) // 3
                changed = True
            if len(filtered_idx) == 0:
                changed = True
                continue
            _rasterize_triangles_to_cells(pos, filtered_idx, cell_size, global_cells)
            new_submeshes.append((st, pos, nrm, uv, filtered_idx))
            total_tris += len(filtered_idx) // 3
            total_verts += len(pos)

        if not new_submeshes:
            os.remove(bp)
            continue

        if changed:
            bin_bytes = write_chunk_bin(ck, new_submeshes)
        else:
            bin_bytes = os.path.getsize(bp)

        active_chunks.append(ck)
        total_bin_bytes += bin_bytes
        if bin_bytes > max_bin_bytes:
            max_bin_bytes = bin_bytes
            max_bin_key = ck

    # Partition global occupied 10m cells into each active chunk (with ±2m border overlap)
    # and merge into tight maximal rectangles (<= 80m per side)
    chunk_cell_buckets: Dict[str, Set[Tuple[int, int]]] = defaultdict(set)
    active_set = set(active_chunks)
    for cell_x, cell_z in global_cells:
        x0 = cell_x * cell_size - 2.0
        x1 = (cell_x + 1) * cell_size + 2.0
        z0 = cell_z * cell_size - 2.0
        z1 = (cell_z + 1) * cell_size + 2.0
        gx0 = int(math.floor(x0 / chunk_size))
        gx1 = int(math.floor(x1 / chunk_size))
        gz0 = int(math.floor(z0 / chunk_size))
        gz1 = int(math.floor(z1 / chunk_size))
        for gx in range(gx0, gx1 + 1):
            for gz in range(gz0, gz1 + 1):
                ck = f"{gx}_{gz}"
                if ck in active_set:
                    chunk_cell_buckets[ck].add((cell_x, cell_z))

    index_data = {
        "version": 2,
        "source": "Ville de Montréal — Maquette numérique LOD2 (CC-BY 4.0)",
        "chunks": {},
    }
    total_rects = 0
    max_rects = 0
    for ck in sorted(active_chunks):
        rects = _merge_cells_to_rectangles(chunk_cell_buckets[ck], cell_size, max_span_cells=8)
        total_rects += len(rects)
        max_rects = max(max_rects, len(rects))
        index_data["chunks"][ck] = {
            "bin": f"{ck}.bin",
            "atlases": [],
            "buildingCount": bldg_counts.get(ck, 0),
            "footprints": rects,
        }

    idx_path = os.path.join(OUT_DIR, "index.json")
    with open(idx_path, "w", encoding="utf-8") as f:
        json.dump(index_data, f, separators=(",", ":"))
    idx_bytes = os.path.getsize(idx_path)
    total_bytes = total_bin_bytes + idx_bytes

    print(
        f"\nINDEX & FILTER DONE in {time.time() - t0:.1f}s! "
        f"{len(index_data['chunks'])} LOD2 chunks | {sum(bldg_counts.values())} buildings | "
        f"stripped {stripped_tris:,} hero-overlap tris | seated {seated_bldgs} hillside buildings"
    )
    print(
        f"Merged footprints: {total_rects:,} rects (max {max_rects}/chunk) | "
        f"Triangles: {total_tris:,} | Vertices: {total_verts:,}"
    )
    print(
        f"Largest chunk: {max_bin_key}.bin ({max_bin_bytes / (1024 * 1024):.2f} MB) | "
        f"index.json: {idx_bytes / 1024:.1f} KB | Total public/lod2/: {total_bytes / (1024 * 1024):.2f} MB"
    )
    return 0


def main() -> int:
    t_start = time.time()
    manifest = load_manifest()

    if "--rebuild-index-only" in sys.argv:
        return rebuild_index_and_filter_bins(manifest)

    # Auto-discover ALL CityGML .zip files (skip *3dm.zip Rhino files!)
    all_zips = sorted(
        z for z in glob.glob(os.path.join(ZIP_DIR, "*.zip")) if not z.lower().endswith("3dm.zip")
    )
    print(f"Found {len(all_zips)} CityGML zip archives in {ZIP_DIR} (skipping *3dm.zip)")

    chunk_buckets: Dict[str, List[BuildingMesh]] = defaultdict(list)
    # Spatial hash grid (2.0m cells) for O(1) cross-zip centroid deduplication
    seen_grid: Dict[Tuple[int, int], List[Tuple[float, float]]] = defaultdict(list)

    def is_duplicate_centroid(cx: float, cz: float) -> bool:
        gx = int(math.floor(cx * 0.5))
        gz = int(math.floor(cz * 0.5))
        for ox in (-1, 0, 1):
            for oz in (-1, 0, 1):
                for sx, sz in seen_grid.get((gx + ox, gz + oz), ()):
                    if abs(cx - sx) < 2.0 and abs(cz - sz) < 2.0:
                        return True
        seen_grid[(gx, gz)].append((cx, cz))
        return False

    workers = min(4, max(1, os.cpu_count() or 2))
    total_raw = 0
    total_kept = 0
    with ProcessPoolExecutor(
        max_workers=workers, initializer=_init_worker, initargs=(manifest,)
    ) as pool:
        for zname, bldgs, dt in pool.map(extract_buildings_from_zip, all_zips):
            total_raw += len(bldgs)
            kept = 0
            for b in bldgs:
                if is_duplicate_centroid(b.cx, b.cz):
                    continue
                chunk_buckets[b.chunk_key].append(b)
                kept += 1
            total_kept += kept
            print(
                f"  {zname:16s} -> {len(bldgs):5d} in Zone A | {kept:5d} unique ({dt:.1f}s)",
                flush=True,
            )

    print(
        f"\nExtracted {total_kept} unique LOD2 buildings (from {total_raw} raw) "
        f"across {len(chunk_buckets)} chunks in {time.time() - t_start:.1f}s"
    )

    # Remove stale files in OUT_DIR (including any legacy *_a*.webp photo atlases!)
    for old in os.listdir(OUT_DIR):
        if old.endswith((".bin", ".webp", ".json")):
            os.remove(os.path.join(OUT_DIR, old))

    bldg_counts: Dict[str, int] = {}
    print("\nDeduplicating vertices & writing geometry-only binary LOD2 chunks...")
    for ck in sorted(chunk_buckets.keys()):
        bldgs = chunk_buckets[ck]
        w_pos_l = [b.wall_pos for b in bldgs if b.wall_pos is not None]
        w_nrm_l = [b.wall_nrm for b in bldgs if b.wall_nrm is not None]
        w_uv_l = [b.wall_uv for b in bldgs if b.wall_uv is not None]

        r_pos_l = [b.roof_pos for b in bldgs if b.roof_pos is not None]
        r_nrm_l = [b.roof_nrm for b in bldgs if b.roof_nrm is not None]
        r_uv_l = [b.roof_uv for b in bldgs if b.roof_uv is not None]

        submeshes: List[Tuple[int, np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
        if w_pos_l:
            wp, wn, wu, wi = pack_indexed_submesh(
                np.concatenate(w_pos_l, axis=0),
                np.concatenate(w_nrm_l, axis=0),
                np.concatenate(w_uv_l, axis=0),
            )
            submeshes.append((SUBMESH_WALL, wp, wn, wu, wi))

        if r_pos_l:
            rp, rn, ru, ri = pack_indexed_submesh(
                np.concatenate(r_pos_l, axis=0),
                np.concatenate(r_nrm_l, axis=0),
                np.concatenate(r_uv_l, axis=0),
            )
            submeshes.append((SUBMESH_ROOF, rp, rn, ru, ri))

        if not submeshes:
            continue

        write_chunk_bin(ck, submeshes)
        bldg_counts[ck] = len(bldgs)

    return rebuild_index_and_filter_bins(manifest, bldg_counts)


if __name__ == "__main__":
    raise SystemExit(main())
