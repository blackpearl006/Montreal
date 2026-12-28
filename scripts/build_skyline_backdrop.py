#!/usr/bin/env python3
"""
Bake the entire real Montréal skyline (all 130 spatial chunks / ~37,905 buildings)
plus St. Lawrence South Shore & outer-ring horizon blocks (3.5–7.5 km out) and an
outer horizon landmass skirt into a compact binary asset:

    public/data/montreal_skyline.bin  (format: MSKY v1, target <= 8 MB)

Rendered in <= 4 draw calls total by `src/world/skylineBackdrop.ts`:
  - DC 1: Instanced OBB buildings (real low-rise fabric + stepped crowns + outer ring)
  - DC 2: Merged real-polygon extruded tall & non-rectangular buildings
  - DC 3: Outer horizon landmass & South Shore riverbank skirt

Usage:
    python3 scripts/build_skyline_backdrop.py
"""

from __future__ import annotations

import json
import math
import struct
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHUNKS_DIR = ROOT / "public" / "chunks"
MANIFEST_PATH = CHUNKS_DIR / "manifest.json"
ZONE_A_PATH = ROOT / "public" / "data" / "zone_a.json"
OUT_PATH = ROOT / "public" / "data" / "montreal_skyline.bin"

MSKY_MAGIC = 0x594B534D  # "MSKY" little-endian
MSKY_VERSION = 1
OUTER_CHUNK_SENTINEL = 127

# Exact hero landmark exclusions mirrored from `src/world/lod2Buildings.ts` & `chunkBuffers.ts`
# so sculpted hero landmarks (Chalet du Mont-Royal, Complexe Desjardins, Habitat 67, etc.)
# never overlap or z-fight with the skyline backdrop.
HERO_EXCL_AABB: tuple[tuple[float, float, float, float], ...] = (
    (161.0, -391.0, 397.0, -154.0),    # Complexe Desjardins full block
    (-892.0, 816.0, -810.0, 892.0),    # Concordia Hall Building
    (1430.0, -520.0, 1620.0, -290.0),  # La Grande Roue + Bassin Bonsecours + Voiles en Voiles
    (1245.0, -60.0, 1340.0, 110.0),    # Montreal Science Centre & IMAX pier
    (1630.0, -835.0, 1770.0, -640.0),  # Tour de l'Horloge & Plage de l'Horloge
    (1835.0, 455.0, 1995.0, 695.0),    # Habitat 67
)

HERO_EXCL_CIRC: tuple[tuple[float, float, float], ...] = (
    (-537.3, 123.5, 22.0),    # McGill Roddick Gates
    (-757.0, -21.0, 44.0),    # McGill Arts Building
    (-717.8, 22.2, 24.0),     # McGill Lower Campus Drive plaza
    (-851.4, 854.1, 44.0),    # Concordia Hall Building
    (-802.1, 1046.8, 38.0),   # Concordia EV Building
    (-868.2, 1079.7, 35.0),   # Concordia JMSB (MB)
    (-1540.9, 150.0, 46.0),   # Chalet du Mont-Royal & Belvédère Kondiaronk
    (-1544.8, -433.4, 22.0),  # Mount Royal Cross
    (2824.0, -1011.0, 52.0),  # La Biosphère
    (1138.3, 1232.4, 46.0),   # Farine Five Roses
)

# Authentic Montreal architectural sRGB palettes matching `src/world/facades/facadeShader.ts`:
#   0: Plateau Red Brick Triplex
#   1: Old Montréal Greystone Ashlar
#   2: Downtown Blue-Silver Curtain-Wall Glass Tower
#   3: Saint-Marc / Indiana Limestone Commercial & Condo
#   4: Plateau Brownstone & Deep Terracotta Triplex
#   5: Downtown Charcoal / Slate Modern Office Tower
STYLE_PALETTES: tuple[tuple[tuple[int, int, int], ...], ...] = (
    # 0: Plateau red brick
    ((156, 78, 60), (140, 70, 54), (168, 88, 66), (128, 64, 52), (148, 76, 58)),
    # 1: Old Montreal greystone
    ((152, 148, 138), (138, 135, 126), (164, 158, 146), (128, 125, 118), (146, 142, 133)),
    # 2: Downtown blue-silver curtain-wall glass
    ((58, 96, 126), (70, 112, 132), (50, 82, 108), (82, 118, 140), (62, 102, 122)),
    # 3: Saint-Marc / Indiana limestone
    ((176, 168, 152), (162, 155, 140), (186, 178, 162), (150, 144, 132), (170, 162, 146)),
    # 4: Plateau brownstone & terracotta
    ((124, 84, 66), (140, 92, 68), (108, 76, 62), (132, 86, 68), (118, 80, 64)),
    # 5: Downtown charcoal / slate modern office tower (calibrated so shadowed sides read architectural, never black)
    ((94, 102, 114), (108, 114, 124), (100, 96, 94), (84, 94, 106), (102, 108, 118)),
)


class TerrainSamplerPy:
    """Exact piecewise-linear barycentric terrain sampler matching `src/world/terrainHeight.ts`."""

    def __init__(self, grid: dict):
        self.min_x = float(grid["minX"])
        self.max_x = float(grid["maxX"])
        self.min_z = float(grid["minZ"])
        self.max_z = float(grid["maxZ"])
        self.cols = int(grid["cols"])
        self.rows = int(grid["rows"])
        self.heights = [float(h) for h in grid["heights"]]
        self.step_x = (self.max_x - self.min_x) / (self.cols - 1) if self.cols > 1 else 1.0
        self.step_z = (self.max_z - self.min_z) / (self.rows - 1) if self.rows > 1 else 1.0

    def get_height(self, x: float, z: float) -> float:
        cols = self.cols
        rows = self.rows
        fx = (x - self.min_x) / self.step_x if self.step_x != 0.0 else 0.0
        fz = (z - self.min_z) / self.step_z if self.step_z != 0.0 else 0.0
        cx = max(0, min(cols - 2, int(math.floor(fx))))
        cz = max(0, min(rows - 2, int(math.floor(fz))))
        tx = max(0.0, min(1.0, fx - cx))
        tz = max(0.0, min(1.0, fz - cz))

        idx00 = cz * cols + cx
        h00 = self.heights[idx00]
        h10 = self.heights[idx00 + 1]
        h01 = self.heights[idx00 + cols]
        h11 = self.heights[idx00 + cols + 1]

        if tx + tz <= 1.0:
            return h00 + (h10 - h00) * tx + (h01 - h00) * tz
        return h11 + (h01 - h11) * (1.0 - tx) + (h10 - h11) * (1.0 - tz)


def hash_u32(a: int, b: int, c: int = 0) -> int:
    h = (a * 374761393 + b * 668265263 + c * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return (h ^ (h >> 16)) & 0xFFFFFFFF


def hash_f(x: float, z: float, salt: int = 0) -> float:
    return hash_u32(int(round(x * 10.0)), int(round(z * 10.0)), salt) / 4294967296.0


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if e0 == e1:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def signed_area_xz(pts: list[tuple[float, float]]) -> float:
    n = len(pts)
    s = 0.0
    for i in range(n):
        x0, z0 = pts[i]
        x1, z1 = pts[(i + 1) % n]
        s += x0 * z1 - x1 * z0
    return 0.5 * s


def point_in_poly_xz(x: float, z: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def is_hero_excluded(cx: float, cz: float) -> bool:
    for min_x, min_z, max_x, max_z in HERO_EXCL_AABB:
        if min_x <= cx <= max_x and min_z <= cz <= max_z:
            return True
    for ex, ez, er in HERO_EXCL_CIRC:
        dx = cx - ex
        dz = cz - ez
        if dx * dx + dz * dz <= er * er:
            return True
    return False


def convex_hull(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Andrew's monotone chain 2D convex hull (CCW order)."""
    uniq = sorted(set(pts))
    if len(uniq) <= 2:
        return uniq

    def cross(o: tuple[float, float], a: tuple[float, float], b: tuple[float, float]) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower: list[tuple[float, float]] = []
    for p in uniq:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0.0:
            lower.pop()
        lower.append(p)
    upper: list[tuple[float, float]] = []
    for p in reversed(uniq):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0.0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def compute_min_area_obb(
    pts: list[tuple[float, float]],
) -> tuple[float, float, float, float, float, float]:
    """
    Compute exact minimum-area oriented bounding box (cx, cz, width, depth, yaw, obb_area).
    `yaw` is the angle in radians such that local +X maps to (cos(yaw), -sin(yaw))
    and local +Z maps to (sin(yaw), cos(yaw)), matching Three.js Y-rotation convention.
    """
    hull = convex_hull(pts)
    m = len(hull)
    if m < 3:
        xs = [p[0] for p in pts]
        zs = [p[1] for p in pts]
        min_x, max_x = min(xs), max(xs)
        min_z, max_z = min(zs), max(zs)
        w = max(1.0, max_x - min_x)
        d = max(1.0, max_z - min_z)
        return (0.5 * (min_x + max_x), 0.5 * (min_z + max_z), w, d, 0.0, w * d)

    best_area = float("inf")
    best = (0.0, 0.0, 1.0, 1.0, 0.0)

    for i in range(m):
        x0, z0 = hull[i]
        x1, z1 = hull[(i + 1) % m]
        ex = x1 - x0
        ez = z1 - z0
        elen = math.hypot(ex, ez)
        if elen < 1e-6:
            continue
        ux = ex / elen
        uz = ez / elen
        # Perpendicular axis (-uz, ux)
        vx = -uz
        vz = ux

        min_u = float("inf")
        max_u = -float("inf")
        min_v = float("inf")
        max_v = -float("inf")
        for px, pz in hull:
            pu = px * ux + pz * uz
            pv = px * vx + pz * vz
            if pu < min_u:
                min_u = pu
            if pu > max_u:
                max_u = pu
            if pv < min_v:
                min_v = pv
            if pv > max_v:
                max_v = pv

        w = max(0.8, max_u - min_u)
        d = max(0.8, max_v - min_v)
        area = w * d
        if area < best_area:
            best_area = area
            cu = 0.5 * (min_u + max_u)
            cv = 0.5 * (min_v + max_v)
            cx = cu * ux + cv * vx
            cz = cu * uz + cv * vz
            # Local +X = (ux, uz) = (cos(yaw), -sin(yaw)) -> yaw = atan2(-uz, ux)
            # Check local +Z = (sin(yaw), cos(yaw)) = (-uz, ux) = (vx, vz)! Exact right-handed Y-rot!
            yaw = math.atan2(-uz, ux)
            best = (cx, cz, w, d, yaw)

    return (*best, best_area)


def simplify_closed_ring(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    """Simplify a closed XZ polygon ring while preserving crisp corners."""
    # Remove consecutive near-duplicates first
    clean: list[tuple[float, float]] = []
    for p in pts:
        if not clean or math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) >= 0.25:
            clean.append(p)
    if len(clean) >= 2 and math.hypot(clean[0][0] - clean[-1][0], clean[0][1] - clean[-1][1]) < 0.25:
        clean.pop()
    if len(clean) <= 4:
        return clean

    out = clean
    for _ in range(4):
        if len(out) <= 4:
            break
        nxt: list[tuple[float, float]] = []
        n = len(out)
        removed = 0
        for i in range(n):
            p0 = out[(i - 1) % n]
            p1 = out[i]
            p2 = out[(i + 1) % n]
            dx = p2[0] - p0[0]
            dz = p2[1] - p0[1]
            seg_len = math.hypot(dx, dz)
            if seg_len < 1e-6:
                removed += 1
                continue
            perp = abs((p1[0] - p0[0]) * dz - (p1[1] - p0[1]) * dx) / seg_len
            if perp < eps and (n - removed) > 4:
                removed += 1
                continue
            nxt.append(p1)
        if len(nxt) == len(out) or len(nxt) < 3:
            break
        out = nxt
    return out


def triangulate_polygon_cw(pts: list[tuple[float, float]]) -> list[tuple[int, int, int]]:
    """
    Robust ear-clipping triangulator for simple CW polygons in XZ (signed_area < 0).
    Returns triangle vertex index triples `(i0, i1, i2)` wound strictly upward (+Y normal:
    cross((p1 - p0), (p2 - p0)).y > 0).
    """
    n = len(pts)
    if n < 3:
        return []
    if n == 3:
        # Check winding for +Y normal: (z1-z0)*(x2-x0) - (x1-x0)*(z2-z0) > 0
        a, b, c = pts[0], pts[1], pts[2]
        ny = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])
        return [(0, 1, 2)] if ny >= 0.0 else [(0, 2, 1)]

    def cross_xz(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> float:
        # Positive for CCW in math (x,z), negative for CW in (x,z).
        # Note: in Three.js Y-up right-handed (X right, Y up, Z south),
        # cross((b-a), (c-a)).y = (b.z - a.z)*(c.x - a.x) - (b.x - a.x)*(c.z - a.z) = -cross_xz(a,b,c).
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def pt_in_tri(
        p: tuple[float, float],
        a: tuple[float, float],
        b: tuple[float, float],
        c: tuple[float, float],
    ) -> bool:
        c1 = cross_xz(a, b, p)
        c2 = cross_xz(b, c, p)
        c3 = cross_xz(c, a, p)
        # CW triangle has cross_xz <= 0 for interior points
        return c1 <= 1e-7 and c2 <= 1e-7 and c3 <= 1e-7

    indices = list(range(n))
    tris: list[tuple[int, int, int]] = []
    guard = n * n + 8

    while len(indices) > 3 and guard > 0:
        guard -= 1
        m = len(indices)
        ear_found = False
        for i in range(m):
            i_prev = indices[(i - 1) % m]
            i_curr = indices[i]
            i_next = indices[(i + 1) % m]
            a, b, c = pts[i_prev], pts[i_curr], pts[i_next]
            # Convex corner in CW polygon has cross_xz(a, b, c) < 0 (meaning +Y normal > 0!)
            if cross_xz(a, b, c) >= -1e-7:
                continue
            contains_other = False
            for j in range(m):
                ij = indices[j]
                if ij == i_prev or ij == i_curr or ij == i_next:
                    continue
                if pt_in_tri(pts[ij], a, b, c):
                    contains_other = True
                    break
            if not contains_other:
                tris.append((i_prev, i_curr, i_next))
                indices.pop(i)
                ear_found = True
                break
        if not ear_found:
            # Degenerate/self-intersecting edge fallback: clip sharpest valid triangle
            best_i = 0
            best_val = float("inf")
            for i in range(m):
                v = cross_xz(pts[indices[(i - 1) % m]], pts[indices[i]], pts[indices[(i + 1) % m]])
                if v < best_val:
                    best_val = v
                    best_i = i
            i_prev = indices[(best_i - 1) % m]
            i_curr = indices[best_i]
            i_next = indices[(best_i + 1) % m]
            if best_val < 0.0:
                tris.append((i_prev, i_curr, i_next))
            indices.pop(best_i)

    if len(indices) == 3:
        i0, i1, i2 = indices
        if cross_xz(pts[i0], pts[i1], pts[i2]) <= 0.0:
            tris.append((i0, i1, i2))
        else:
            tris.append((i0, i2, i1))

    return tris


def parse_hex_color(hex_str: str) -> tuple[int, int, int] | None:
    if not hex_str or not hex_str.startswith("#") or len(hex_str) != 7:
        return None
    try:
        v = int(hex_str[1:], 16)
        return ((v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF)
    except ValueError:
        return None


def pick_building_color(
    mat_code: int,
    color_hex: str,
    cx: float,
    cz: float,
    max_h: float,
) -> tuple[int, int, int, int, int]:
    """
    Pick authentic Montreal district facade sRGB color and refined styleId (0..5) + seed (0..15).
    Returns `(r, g, b, style_id, seed_4bit)`.
    """
    style = max(0, min(5, int(mat_code)))

    # Regional Montreal architectural identity refinement matching `chunkBuffers.ts` & neighborhoods.ts
    if cx > 2500.0 and style in (0, 4):
        style = 2 if style == 0 else 5
    elif max_h >= 42.0 and style in (0, 4):
        # Tall downtown/midtown high-rises are curtain-wall glass, charcoal, or limestone
        h_pick = hash_f(cx, cz, 19)
        style = 2 if h_pick < 0.50 else (5 if h_pick < 0.80 else 3)
    elif 250.0 < cx < 1550.0 and -250.0 < cz < 1100.0 and max_h < 32.0 and style == 3:
        # Old Montreal heritage greystone bias
        if hash_f(cx, cz, 23) < 0.60:
            style = 1

    palette = STYLE_PALETTES[style]
    h0 = hash_f(cx, cz, 31)
    h1 = hash_f(cx, cz, 47)
    base_r, base_g, base_b = palette[int(h0 * len(palette)) % len(palette)]

    # Subtle per-building weathering / brightness variation (zero flat clones)
    var = 0.89 + h1 * 0.22
    r = clamp(base_r * var, 28.0, 235.0)
    g = clamp(base_g * var, 28.0, 232.0)
    b = clamp(base_b * var, 30.0, 232.0)

    parsed = parse_hex_color(color_hex)
    if parsed is not None:
        pr, pg, pb = parsed
        # Blend authentic Overture facade tint subtly so landmark colors read naturally
        r = r * 0.55 + pr * 0.45
        g = g * 0.55 + pg * 0.45
        b = b * 0.55 + pb * 0.45

    seed_4bit = int(hash_f(cx, cz, 71) * 16.0) & 0x0F
    return (int(round(r)), int(round(g)), int(round(b)), style, seed_4bit)


def south_shore_bank_x(z: float) -> float:
    """
    Real St. Lawrence South Shore east bank X coordinate (Longueuil -> Saint-Lambert -> Brossard -> La Prairie)
    in our world coordinate frame (origin 45.5050N, 73.5680W).
    """
    anchors = (
        (-9000.0, 6100.0),
        (-7000.0, 5200.0),
        (-4800.0, 4050.0),
        (-3200.0, 3540.0),
        (-2200.0, 3360.0),  # Longueuil / Pont Jacques-Cartier foot
        (-600.0, 3420.0),
        (550.0, 3820.0),    # Saint-Lambert
        (1800.0, 4420.0),
        (3600.0, 4820.0),   # Brossard
        (5200.0, 4720.0),   # Pont Champlain South Shore
        (8500.0, 4860.0),   # La Prairie
    )
    if z <= anchors[0][0]:
        return anchors[0][1]
    for i in range(len(anchors) - 1):
        z0, x0 = anchors[i]
        z1, x1 = anchors[i + 1]
        if z <= z1:
            t = (z - z0) / (z1 - z0)
            return x0 + (x1 - x0) * t
    return anchors[-1][1]


def build_island_polygons(manifest: dict) -> list[list[tuple[float, float]]]:
    """Load real Montreal Island outer coastline polygons from `public/data/zone_a.json`."""
    if not ZONE_A_PATH.exists():
        return []
    za = json.loads(ZONE_A_PATH.read_text(encoding="utf-8"))
    origin_lat = float(manifest["originLat"])
    origin_lon = float(manifest["originLon"])
    m_lat = float(manifest["metersPerDegLat"])
    m_lon = float(manifest["metersPerDegLon"])

    def ll_to_xz(lon: float, lat: float) -> tuple[float, float]:
        return ((lon - origin_lon) * m_lon, -(lat - origin_lat) * m_lat)

    rings: list[list[tuple[float, float]]] = []
    for feat in za.get("island", {}).get("features", []):
        geom = feat.get("geometry", {})
        gtype = geom.get("type")
        coords = geom.get("coordinates", [])
        if gtype == "Polygon" and coords:
            rings.append([ll_to_xz(p[0], p[1]) for p in coords[0]])
        elif gtype == "MultiPolygon":
            for poly in coords:
                if poly:
                    rings.append([ll_to_xz(p[0], p[1]) for p in poly[0]])
    return rings


def outer_land_height(
    x: float,
    z: float,
    terrain: TerrainSamplerPy,
    island_rings: list[list[tuple[float, float]]],
) -> tuple[float, bool, str]:
    """
    Evaluate outer horizon elevation (meters) outside the inner [-3600..3600] x [-3600..2800] box.
    Stitches smoothly to `terrain` along all 4 boundaries so there is zero step or cliff.
    Returns `(height_m, is_dry_land, region_tag)`.
    """
    # Exact boundary clamp into inner terrain grid
    bx = clamp(x, terrain.min_x, terrain.max_x)
    bz = clamp(z, terrain.min_z, terrain.max_z)
    edge_h = terrain.get_height(bx, bz)
    dist_outside = math.hypot(x - bx, z - bz)

    # Check whether point sits on Montreal Island or South Shore
    on_island = any(point_in_poly_xz(x, z, ring) for ring in island_rings)
    ss_x = south_shore_bank_x(z)
    on_south_shore = x >= ss_x

    # Smooth gentle topographic undulation (deterministic trig fBm, zero sharp edges)
    hill_noise = (
        math.sin(x * 0.00072 + z * 0.00051) * 4.5
        + math.cos(x * 0.00145 - z * 0.00118) * 2.5
        + math.sin(x * 0.0029 + z * 0.0021) * 1.2
    )

    if on_south_shore:
        # South Shore rises gently inland from St. Lawrence riverbank, with distant Montérégie hills > 7 km
        inland = x - ss_x
        shore_ramp = smoothstep(0.0, 260.0, inland)
        far_monteregie = smoothstep(3200.0, 5200.0, inland) * (
            26.0 + 18.0 * math.sin(z * 0.00062 + 0.8) ** 2
        )
        target_h = 3.5 + shore_ramp * (9.5 + max(0.0, hill_noise * 0.7)) + far_monteregie
        blend = smoothstep(0.0, 520.0, dist_outside)
        # If border cell was water (<1.2m), ramp smoothly up from water across shore_ramp
        base_edge = edge_h if edge_h >= 1.2 else -2.2 + shore_ramp * 6.5
        h = base_edge * (1.0 - blend) + target_h * blend
        return (h, h >= 2.2 and inland >= 75.0, "south-shore")

    if on_island:
        # Outer Montreal boroughs (Rosemont, Hochelaga, Villeray, NDG, Westmount, Verdun, Nuns' Island)
        target_h = 16.0 + max(-6.0, hill_noise * 1.4)
        # Keep Westmount / Cote-des-Neiges western flank gently elevated near Mount Royal
        if x < -3400.0 and -1600.0 < z < 1600.0:
            target_h += 18.0 * math.exp(-((z + 100.0) / 1800.0) ** 2) * math.exp(-((-3600.0 - x) / 2200.0) ** 2)
        # Nuns' Island & Verdun waterfront stay lower (~6–12m)
        if z > 3200.0 and x > 600.0:
            target_h = 7.5 + max(0.0, hill_noise * 0.5)
        blend = smoothstep(0.0, 650.0, dist_outside)
        h = edge_h * (1.0 - blend) + target_h * blend
        return (h, h >= 2.2, "outer-island")

    # Open St. Lawrence River channel: cleanly below WATER_LEVEL_Y (0.85m)
    blend = smoothstep(0.0, 280.0, dist_outside)
    river_bed = min(edge_h, 0.3) * (1.0 - blend) + (-2.8) * blend
    return (river_bed, False, "river")


def build_outer_landmass_skirt(
    terrain: TerrainSamplerPy,
    island_rings: list[list[tuple[float, float]]],
) -> tuple[bytearray, bytearray, int, int]:
    """
    Build a continuous outer horizon landmass skirt surrounding `[-3600..3600] x [-3600..2800]`
    out to `[-8200..8600] x [-8200..7800]` with exact edge stitching and open St. Lawrence channel.
    Vertex layout (20 bytes): x, y, z (3xf32), nx, ny, nz (3xi8), pad (u8), r, g, b (3xu8), pad (u8).
    """
    # Non-uniform grid lines that include EXACT terrain box boundaries (-3600, 3600, -3600, 2800)
    def build_axis(lo: float, inner_lo: float, inner_hi: float, hi: float) -> list[float]:
        pts: list[float] = []
        # Outer negative ramp (finer near boundary, coarser far out)
        x = lo
        while x < inner_lo - 1e-3:
            pts.append(x)
            step = 260.0 if (inner_lo - x) < 1200.0 else 420.0
            x = min(inner_lo, x + step)
        # Inner span (150m steps along terrain boundary so border stitching is tight)
        x = inner_lo
        while x < inner_hi - 1e-3:
            pts.append(x)
            x = min(inner_hi, x + 150.0)
        pts.append(inner_hi)
        # Outer positive ramp
        x = inner_hi
        while x < hi - 1e-3:
            step = 260.0 if (x - inner_hi) < 1200.0 else 420.0
            x = min(hi, x + step)
            pts.append(x)
        return pts

    xs = build_axis(-8200.0, terrain.min_x, terrain.max_x, 8600.0)
    zs = build_axis(-8200.0, terrain.min_z, terrain.max_z, 7800.0)
    nx_n = len(xs)
    nz_n = len(zs)

    heights = [[0.0] * nx_n for _ in range(nz_n)]
    regions = [[""] * nx_n for _ in range(nz_n)]

    for iz, z in enumerate(zs):
        for ix, x in enumerate(xs):
            in_inner = (
                terrain.min_x <= x <= terrain.max_x
                and terrain.min_z <= z <= terrain.max_z
            )
            if in_inner:
                # Subtle -0.12m tuck right along the inner border seam prevents z-fighting with groundMesh
                h = terrain.get_height(x, z) - 0.12
                heights[iz][ix] = h
                regions[iz][ix] = "inner"
            else:
                h, _, reg = outer_land_height(x, z, terrain, island_rings)
                heights[iz][ix] = h
                regions[iz][ix] = reg

    # Build vertex & index buffers ONLY for cells strictly outside the inner terrain rectangle
    vert_map: dict[tuple[int, int], int] = {}
    verts_list: list[tuple[int, int]] = []
    tris: list[tuple[int, int, int]] = []

    def get_vid(iz: int, ix: int) -> int:
        key = (iz, ix)
        vid = vert_map.get(key)
        if vid is None:
            vid = len(verts_list)
            vert_map[key] = vid
            verts_list.append(key)
        return vid

    for iz in range(nz_n - 1):
        z0, z1 = zs[iz], zs[iz + 1]
        zc = 0.5 * (z0 + z1)
        for ix in range(nx_n - 1):
            x0, x1 = xs[ix], xs[ix + 1]
            xc = 0.5 * (x0 + x1)
            # Skip cells inside inner groundMesh (ZERO overlap/z-fighting with terrain.ts!)
            if terrain.min_x < xc < terrain.max_x and terrain.min_z < zc < terrain.max_z:
                continue
            # Skip pure deep-river cells below water (waterMesh covers them cleanly!)
            h00 = heights[iz][ix]
            h10 = heights[iz][ix + 1]
            h01 = heights[iz + 1][ix]
            h11 = heights[iz + 1][ix + 1]
            if max(h00, h10, h01, h11) < 0.2:
                continue

            v00 = get_vid(iz, ix)
            v10 = get_vid(iz, ix + 1)
            v01 = get_vid(iz + 1, ix)
            v11 = get_vid(iz + 1, ix + 1)
            # Upward +Y winding: (v00, v01, v10) and (v01, v11, v10)
            tris.append((v00, v01, v10))
            tris.append((v01, v11, v10))

    vbuf = bytearray()
    ibuf = bytearray()
    pack_v = struct.Struct("<fffbbbBBBBB").pack
    assert struct.calcsize("<fffbbbBBBBB") == 20
    pack_i = struct.Struct("<III").pack

    for iz, ix in verts_list:
        x = xs[ix]
        z = zs[iz]
        y = heights[iz][ix]

        # Finite-difference upward normal
        ix0 = max(0, ix - 1)
        ix1 = min(nx_n - 1, ix + 1)
        iz0 = max(0, iz - 1)
        iz1 = min(nz_n - 1, iz + 1)
        dhdx = (heights[iz][ix1] - heights[iz][ix0]) / max(1.0, xs[ix1] - xs[ix0])
        dhdz = (heights[iz1][ix] - heights[iz0][ix]) / max(1.0, zs[iz1] - zs[iz0])
        inv_l = 1.0 / math.hypot(-dhdx, 1.0, -dhdz)
        nx_b = int(round(clamp(-dhdx * inv_l, -1.0, 1.0) * 127.0))
        ny_b = int(round(clamp(inv_l, -1.0, 1.0) * 127.0))
        nz_b = int(round(clamp(-dhdz * inv_l, -1.0, 1.0) * 127.0))

        # Ground color matching Montreal's autumn urban-park palette in `terrain.ts`
        reg = regions[iz][ix]
        nv = hash_f(x * 0.01, z * 0.01, 91)
        if y < 1.2:
            # Submerged riverbank transition
            r, g, b = 74, 96, 108
        elif reg == "south-shore":
            # Lush South Shore green-olive riverbank + subtle urban earth + Montérégie forested hills
            forest_t = smoothstep(14.0, 48.0, y)
            r = int(112 * (1.0 - forest_t) + 86 * forest_t + (nv - 0.5) * 12)
            g = int(116 * (1.0 - forest_t) + 104 * forest_t + (nv - 0.5) * 12)
            b = int(96 * (1.0 - forest_t) + 74 * forest_t + (nv - 0.5) * 10)
        else:
            # Outer Montreal urban ground matching inner `terrain.ts` urbanBase (~#b5afa3 -> slightly softer)
            park_t = 0.28 + 0.25 * nv
            r = int(156 * (1.0 - park_t) + 96 * park_t)
            g = int(152 * (1.0 - park_t) + 112 * park_t)
            b = int(140 * (1.0 - park_t) + 78 * park_t)

        vbuf += pack_v(
            x,
            y,
            z,
            nx_b,
            ny_b,
            nz_b,
            0,
            int(clamp(r, 0, 255)),
            int(clamp(g, 0, 255)),
            int(clamp(b, 0, 255)),
            0,
        )

    for a, b, c in tris:
        ibuf += pack_i(a, b, c)

    return vbuf, ibuf, len(verts_list), len(tris) * 3


def generate_outer_skyline_obbs(
    terrain: TerrainSamplerPy,
    island_rings: list[list[tuple[float, float]]],
) -> list[tuple]:
    """
    Generate realistic South Shore (Longueuil, Saint-Lambert, Brossard, Boucherville)
    and outer Montreal Island (Rosemont/Hochelaga/Olympic Park, Westmount/NDG/CDN,
    Verdun/Nuns' Island) skyline blocks across 3.5–7.5 km out so the panoramic horizon
    from Mount Royal and Kondiaronk Belvedere feels continuous and expansive.
    """
    obbs: list[tuple] = []

    # Helper to append a grounded outer-ring OBB (gx=127, gz=127 -> never discarded!)
    def add_outer(
        cx: float,
        cz: float,
        w: float,
        d: float,
        h: float,
        yaw: float,
        style: int,
        is_crown: bool = False,
        roof_kind: int = 0,
    ) -> None:
        gh, is_dry, _ = outer_land_height(cx, cz, terrain, island_rings)
        if not is_dry:
            return
        palette = STYLE_PALETTES[style]
        h0 = hash_f(cx, cz, 103)
        h1 = hash_f(cx, cz, 117)
        br, bg, bb = palette[int(h0 * len(palette)) % len(palette)]
        var = 0.88 + h1 * 0.22
        r = int(clamp(br * var, 32, 232))
        g = int(clamp(bg * var, 32, 230))
        b = int(clamp(bb * var, 34, 230))
        seed = int(hash_f(cx, cz, 131) * 16.0) & 0x0F
        style_seed = (style & 0x07) | (0x08 if is_crown else 0x00) | (seed << 4)
        base_y = gh - 2.2
        obbs.append((cx, cz, base_y, h + 2.2, w, d, yaw, OUTER_CHUNK_SENTINEL, OUTER_CHUNK_SENTINEL, r, g, b, style_seed, roof_kind))

    # 1. Iconic South Shore & Outer-Island mid-rise skyline clusters (authentic geography!)
    #    - Longueuil / Place Charles-Le Moyne (~3550..4250, -2450..-1750): real riverfront towers (28–76m)
    #    - Nuns' Island / Île-des-Sœurs (~1250..2350, 4100..5400): sleek glass river condos (24–64m)
    #    - Brossard / Panama waterfront (~4850..5950, 2900..4700): modern mid-rises (20–48m)
    #    - Olympic Park / Maisonneuve East End (~950..1850, -6150..-5400): landmark silhouette + towers (24–78m)
    clusters = (
        # (name, cx, cz, rx, rz, count, h_min, h_max, styles, grid_yaw)
        ("longueuil-core", 3860.0, -2120.0, 520.0, 620.0, 58, 22.0, 76.0, (2, 3, 5, 1), 0.28),
        ("saint-lambert-mid", 4350.0, 480.0, 480.0, 950.0, 45, 14.0, 32.0, (0, 3, 1, 4), 0.14),
        ("brossard-waterfront", 5350.0, 3850.0, 680.0, 950.0, 64, 18.0, 48.0, (2, 3, 5, 0), -0.18),
        ("nuns-island", 1720.0, 4720.0, 580.0, 650.0, 48, 22.0, 62.0, (2, 3, 5), 0.35),
        ("olympic-maisonneuve", 1320.0, -5820.0, 620.0, 540.0, 44, 22.0, 68.0, (3, 2, 5, 1), -0.45),
        ("cdn-udem-west", -4350.0, -650.0, 680.0, 820.0, 52, 18.0, 46.0, (3, 1, 0, 5), -0.52),
        ("verdun-riverside", -150.0, 4650.0, 880.0, 650.0, 42, 14.0, 34.0, (0, 4, 3, 2), 0.22),
    )

    for c_idx, (_, ccx, ccz, rx, rz, count, h_min, h_max, styles, base_yaw) in enumerate(clusters):
        for i in range(count):
            a = hash_f(ccx + i * 17.3, ccz + c_idx * 41.1, 201) * math.tau
            rad = math.sqrt(hash_f(ccx + i * 29.7, ccz - i * 13.1, 211))
            px = ccx + math.cos(a) * rx * rad
            pz = ccz + math.sin(a) * rz * rad
            # Skip inner 130-chunk rectangle (real buildings already cover it!)
            if -3580.0 <= px <= 3580.0 and -3580.0 <= pz <= 2780.0:
                continue
            r_falloff = 1.0 - 0.55 * rad
            h = h_min + (h_max - h_min) * (hash_f(px, pz, 223) ** 1.35) * r_falloff
            w = 22.0 + hash_f(px, pz, 227) * 34.0
            d = 18.0 + hash_f(px, pz, 229) * 28.0
            yaw = base_yaw + (hash_f(px, pz, 233) - 0.5) * 0.22
            style = styles[int(hash_f(px, pz, 239) * len(styles)) % len(styles)]
            add_outer(px, pz, w, d, h, yaw, style)
            # Stepped penthouse crown on taller outer-ring towers
            if h >= 32.0:
                gh, is_dry, _ = outer_land_height(px, pz, terrain, island_rings)
                if is_dry:
                    cw = w * 0.52
                    cd = d * 0.52
                    ch = 4.2 + (h - 32.0) * 0.08
                    palette = STYLE_PALETTES[5 if style in (2, 5) else 3]
                    br, bg, bb = palette[0]
                    seed = int(hash_f(px, pz, 241) * 16.0) & 0x0F
                    style_seed = ((5 if style in (2, 5) else 3) & 0x07) | 0x08 | (seed << 4)
                    obbs.append((
                        px,
                        pz,
                        gh + h - 0.3,
                        ch + 0.3,
                        cw,
                        cd,
                        yaw,
                        OUTER_CHUNK_SENTINEL,
                        OUTER_CHUNK_SENTINEL,
                        br,
                        bg,
                        bb,
                        style_seed,
                        0,
                    ))

    # 2. Continuous urban fabric across the entire 3.5–7.5 km outer ring (South Shore + outer Montreal)
    #    Grid jittered urban blocks (~130m spacing, ~3,000 realistic low-rise buildings)
    cell = 138.0
    z_val = -7300.0
    while z_val <= 6900.0:
        x_val = -7300.0
        while x_val <= 7500.0:
            # Skip inner 130-chunk domain (with small 40m buffer so never overlaps real chunks)
            if -3640.0 <= x_val <= 3640.0 and -3640.0 <= z_val <= 2840.0:
                x_val += cell
                continue
            dist_origin = math.hypot(x_val, z_val)
            if dist_origin > 7650.0:
                x_val += cell
                continue

            jx = (hash_f(x_val, z_val, 307) - 0.5) * cell * 0.65
            jz = (hash_f(x_val, z_val, 311) - 0.5) * cell * 0.65
            px = x_val + jx
            pz = z_val + jz

            gh, is_dry, reg = outer_land_height(px, pz, terrain, island_rings)
            if not is_dry:
                x_val += cell
                continue

            # Natural urban density variation (parks, highway corridors, green spaces)
            density = 0.62 if dist_origin < 5600.0 else 0.44
            if reg == "south-shore" and px < south_shore_bank_x(pz) + 1200.0:
                density = 0.72  # Rich visible South Shore skyline from Kondiaronk Belvedere!
            if hash_f(px, pz, 313) > density:
                x_val += cell
                continue

            # District-authentic heights & architectural styles
            u_h = hash_f(px, pz, 317)
            if reg == "south-shore":
                # Mix of suburban low-rises (7–14m) and occasional avenue mid-rises (15–26m)
                h = 7.5 + u_h * 9.5 + (10.0 * (u_h ** 4) if px < 5800.0 else 0.0)
                s_pick = hash_f(px, pz, 331)
                style = 0 if s_pick < 0.34 else (3 if s_pick < 0.64 else (4 if s_pick < 0.84 else 1))
                base_yaw = 0.24
            elif pz < -3600.0:
                # Rosemont / Villeray / Hochelaga: authentic Montreal red brick & brownstone blocks
                h = 8.5 + u_h * 8.5 + (9.0 * (u_h ** 4))
                s_pick = hash_f(px, pz, 337)
                style = 0 if s_pick < 0.46 else (4 if s_pick < 0.78 else (3 if s_pick < 0.92 else 1))
                base_yaw = -0.52
            elif px < -3600.0:
                # Westmount / NDG / CDN / Outremont: warm brick, greystone & limestone apartments
                h = 8.5 + u_h * 11.0 + (12.0 * (u_h ** 4))
                s_pick = hash_f(px, pz, 347)
                style = 0 if s_pick < 0.35 else (1 if s_pick < 0.62 else (3 if s_pick < 0.85 else 4))
                base_yaw = -0.54
            else:
                # Verdun / LaSalle / South Montreal
                h = 8.0 + u_h * 9.0 + (8.0 * (u_h ** 4))
                s_pick = hash_f(px, pz, 353)
                style = 0 if s_pick < 0.42 else (4 if s_pick < 0.72 else 3)
                base_yaw = 0.28

            # Realistic city block massing (wide enough to read cleanly at 4–7 km without shimmering!)
            w = 24.0 + hash_f(px, pz, 359) * 34.0
            d = 18.0 + hash_f(px, pz, 367) * 26.0
            yaw = base_yaw + (0.0 if hash_f(px, pz, 373) < 0.5 else math.pi * 0.5)
            add_outer(px, pz, w, d, h, yaw, style)

            x_val += cell
        z_val += cell

    return obbs


def bake() -> None:
    t0 = time.perf_counter()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    terrain = TerrainSamplerPy(manifest["terrain"])
    island_rings = build_island_polygons(manifest)
    chunk_keys: list[str] = sorted(manifest["chunks"])

    obb_records: list[tuple] = []
    poly_vbuf = bytearray()
    poly_ibuf = bytearray()
    poly_vert_count = 0
    poly_index_count = 0

    pack_poly_v = struct.Struct("<fffbbbBhhBBBbbxxx").pack  # 28 bytes exact!
    assert struct.calcsize("<fffbbbBhhBBBbbxxx") == 28

    # Exact 28-byte aligned OBB struct:
    # cx(f32), cz(f32), baseY(f32), height_q(u16), width_q(u16), depth_q(u16), yaw_q(i16),
    # gx(i8), gz(i8), r(u8), g(u8), b(u8), styleSeed(u8), roofKind(u8), pad(u8)
    # = 12 + 8 + 8 = 28 bytes exact!
    pack_obb = struct.Struct("<fffHHHhbbBBBBBB").pack
    assert struct.calcsize("<fffHHHhbbBBBBBB") == 28
    pack_tri = struct.Struct("<III").pack

    def push_poly_vert(
        x: float,
        y: float,
        z: float,
        nx: float,
        ny: float,
        nz: float,
        style_seed: int,
        u_m: float,
        v_m: float,
        r: int,
        g: int,
        b: int,
        gx: int,
        gz: int,
    ) -> int:
        nonlocal poly_vert_count
        idx = poly_vert_count
        poly_vert_count += 1
        nxb = int(round(clamp(nx, -1.0, 1.0) * 127.0))
        nyb = int(round(clamp(ny, -1.0, 1.0) * 127.0))
        nzb = int(round(clamp(nz, -1.0, 1.0) * 127.0))
        # Quantize architectural meters to decimeters (int16 range +/- 3276.7m)
        uq = int(round(clamp(u_m * 10.0, -32767.0, 32767.0)))
        vq = int(round(clamp(v_m * 10.0, -32767.0, 32767.0)))
        poly_vbuf.extend(
            pack_poly_v(x, y, z, nxb, nyb, nzb, style_seed, uq, vq, r, g, b, gx, gz)
        )
        return idx

    total_raw_buildings = 0
    real_buildings_baked = 0
    real_poly_buildings = 0
    real_obb_buildings = 0
    crown_obbs = 0
    skipped_hero = 0
    skipped_degen = 0

    for key in chunk_keys:
        chunk_path = CHUNKS_DIR / f"{key}.json"
        if not chunk_path.exists():
            continue
        data = json.loads(chunk_path.read_text(encoding="utf-8"))
        gx = int(data["gx"])
        gz = int(data["gz"])
        assert -8 <= gx <= 7 and -8 <= gz <= 7, f"Chunk ({gx}, {gz}) out of 16x16 mask range!"

        for b_entry in data.get("b", []):
            total_raw_buildings += 1
            min_h, max_h, mat_code, roof_code, color_hex, flat = b_entry
            n_pts = len(flat) // 2
            if n_pts < 3 or max_h <= min_h + 0.5:
                skipped_degen += 1
                continue

            pts = [(float(flat[i * 2]), float(flat[i * 2 + 1])) for i in range(n_pts)]
            area = signed_area_xz(pts)
            abs_area = abs(area)
            if abs_area < 4.0:
                skipped_degen += 1
                continue
            # Ensure CW winding in XZ (signed_area < 0), matching `chunkBuffers.ts`
            if area > 0.0:
                pts.reverse()

            # Compute exact barycentric terrain minY/maxY and centroid
            min_y = float("inf")
            max_y = -float("inf")
            cx_sum = 0.0
            cz_sum = 0.0
            for px, pz in pts:
                cx_sum += px
                cz_sum += pz
                ty = terrain.get_height(px, pz)
                if ty < min_y:
                    min_y = ty
                if ty > max_y:
                    max_y = ty
            cx = cx_sum / n_pts
            cz = cz_sum / n_pts

            if is_hero_excluded(cx, cz):
                skipped_hero += 1
                continue

            base_y = (max_y + min_h) if min_h > 0.2 else (min_y - 3.5)
            eave_y = max_y + max_h
            b_height = max(1.0, eave_y - base_y)

            r, g, b, style, seed = pick_building_color(mat_code, color_hex, cx, cz, max_h)
            obb_cx, obb_cz, obb_w, obb_d, obb_yaw, obb_area = compute_min_area_obb(pts)
            fill_ratio = abs_area / max(1.0, obb_area)

            # Use exact real polygon extrusion for:
            # - ALL towers >= 28m (Place Ville Marie cruciform, Sun Life, 1000 DLG, 1250 RL, etc.)
            # - ALL stepped upper building parts (min_h > 0.5)
            # - Non-rectangular large buildings (courtyards, L-shapes, churches, arenas, universities)
            # - Pitched/domed taller buildings (roof_code in (1, 2) and max_h >= 14m)
            use_poly = (
                max_h >= 28.0
                or min_h > 0.5
                or (abs_area >= 240.0 and fill_ratio < 0.78)
                or (roof_code in (1, 2) and max_h >= 14.0)
            )

            real_buildings_baked += 1
            style_seed_wall = (style & 0x07) | (seed << 4)
            style_seed_roof = (style & 0x07) | 0x08 | (seed << 4)

            if use_poly:
                real_poly_buildings += 1
                eps = 0.30 if max_h >= 28.0 else 0.70
                sp = simplify_closed_ring(pts, eps)
                if len(sp) < 3:
                    sp = pts
                # Re-verify CW winding after simplification
                if signed_area_xz(sp) > 0.0:
                    sp.reverse()
                m = len(sp)

                # Extrude outward walls (vM = 0 at eave_y, -b_height at base_y)
                u_cursor = 0.0
                for i in range(m):
                    x0, z0 = sp[i]
                    x1, z1 = sp[(i + 1) % m]
                    dx = x1 - x0
                    dz = z1 - z0
                    elen = math.hypot(dx, dz)
                    if elen < 0.25:
                        continue
                    # True outward normal for CW polygon in XZ
                    nx = -dz / elen
                    nz = dx / elen
                    u0 = u_cursor
                    u1 = u_cursor + elen
                    u_cursor = u1

                    v0 = push_poly_vert(x0, base_y, z0, nx, 0.0, nz, style_seed_wall, u0, -b_height, r, g, b, gx, gz)
                    v1 = push_poly_vert(x1, base_y, z1, nx, 0.0, nz, style_seed_wall, u1, -b_height, r, g, b, gx, gz)
                    v2 = push_poly_vert(x1, eave_y, z1, nx, 0.0, nz, style_seed_wall, u1, 0.0, r, g, b, gx, gz)
                    v3 = push_poly_vert(x0, eave_y, z0, nx, 0.0, nz, style_seed_wall, u0, 0.0, r, g, b, gx, gz)
                    poly_ibuf.extend(pack_tri(v0, v1, v2))
                    poly_ibuf.extend(pack_tri(v0, v2, v3))
                    poly_index_count += 6

                # Roof: pitched/pyramidal star-convex peak or ear-clipped flat polygon roof
                emitted_pitched = False
                if roof_code in (1, 2) and m <= 16 and point_in_poly_xz(cx, cz, sp):
                    star_convex = True
                    for i in range(m):
                        x0, z0 = sp[i]
                        x1, z1 = sp[(i + 1) % m]
                        if (x1 - x0) * (cz - z0) - (z1 - z0) * (cx - x0) >= -1e-4:
                            star_convex = False
                            break
                    if star_convex:
                        peak_h = (
                            clamp(max_h * 0.16, 4.5, 24.0)
                            if roof_code == 2
                            else clamp(math.sqrt(abs_area) * 0.22, 2.6, 6.5)
                        )
                        apex_y = eave_y + peak_h
                        for i in range(m):
                            x0, z0 = sp[i]
                            x1, z1 = sp[(i + 1) % m]
                            ux, uz = x1 - x0, z1 - z0
                            vx, vy, vz = cx - x0, apex_y - eave_y, cz - z0
                            rnx = -uz * vy
                            rny = uz * vx - ux * vz
                            rnz = ux * vy
                            nlen = math.hypot(rnx, rny, rnz) or 1.0
                            rnx, rny, rnz = rnx / nlen, rny / nlen, rnz / nlen
                            if rny < 0.0:
                                rnx, rny, rnz = -rnx, -rny, -rnz
                            a = push_poly_vert(x0, eave_y, z0, rnx, rny, rnz, style_seed_roof, 0.0, 0.0, r, g, b, gx, gz)
                            b_i = push_poly_vert(x1, eave_y, z1, rnx, rny, rnz, style_seed_roof, 0.0, 0.0, r, g, b, gx, gz)
                            c_i = push_poly_vert(cx, apex_y, cz, rnx, rny, rnz, style_seed_roof, 3.0, 3.0, r, g, b, gx, gz)
                            poly_ibuf.extend(pack_tri(a, b_i, c_i))
                            poly_index_count += 3
                        emitted_pitched = True

                if not emitted_pitched:
                    roof_tris = triangulate_polygon_cw(sp)
                    if roof_tris:
                        base_vid = poly_vert_count
                        for px, pz in sp:
                            push_poly_vert(px, eave_y, pz, 0.0, 1.0, 0.0, style_seed_roof, 0.0, 0.0, r, g, b, gx, gz)
                        for i0, i1, i2 in roof_tris:
                            poly_ibuf.extend(pack_tri(base_vid + i0, base_vid + i1, base_vid + i2))
                            poly_index_count += 3
            else:
                real_obb_buildings += 1
                obb_records.append((
                    obb_cx,
                    obb_cz,
                    base_y,
                    b_height,
                    obb_w,
                    obb_d,
                    obb_yaw,
                    gx,
                    gz,
                    r,
                    g,
                    b,
                    style_seed_wall,
                    int(roof_code),
                ))

            # Add stepped rooftop mechanical penthouses / setback crowns on tall flat-roof towers
            if (
                min_h <= 0.2
                and roof_code == 0
                and max_h >= 26.0
                and min(obb_w, obb_d) >= 9.0
                and point_in_poly_xz(obb_cx, obb_cz, pts)
            ):
                ph_w = clamp(obb_w * 0.42, 4.5, 22.0)
                ph_d = clamp(obb_d * 0.42, 4.5, 22.0)
                ph_h = clamp(3.4 + (max_h - 26.0) * 0.045, 3.4, 8.0)
                cr, cg, cb = (int(r * 0.82), int(g * 0.82), int(b * 0.84))
                obb_records.append((
                    obb_cx,
                    obb_cz,
                    eave_y - 0.25,
                    ph_h + 0.25,
                    ph_w,
                    ph_d,
                    obb_yaw,
                    gx,
                    gz,
                    cr,
                    cg,
                    cb,
                    style_seed_roof,
                    0,
                ))
                crown_obbs += 1
                # Second upper crown tier on major skyscrapers (>= 72m)
                if max_h >= 72.0 and min(ph_w, ph_d) >= 8.0:
                    ph2_h = clamp(2.8 + (max_h - 72.0) * 0.03, 2.8, 6.0)
                    obb_records.append((
                        obb_cx,
                        obb_cz,
                        eave_y + ph_h - 0.2,
                        ph2_h + 0.2,
                        ph_w * 0.58,
                        ph_d * 0.58,
                        obb_yaw,
                        gx,
                        gz,
                        int(cr * 0.90),
                        int(cg * 0.90),
                        int(cb * 0.92),
                        style_seed_roof,
                        0,
                    ))
                    crown_obbs += 1

    # Add realistic South Shore & outer-ring skyline blocks (3.5–7.5 km out)
    outer_obbs = generate_outer_skyline_obbs(terrain, island_rings)
    obb_records.extend(outer_obbs)

    # Pack OBB section
    obb_buf = bytearray(len(obb_records) * 28)
    off = 0
    for rec in obb_records:
        cx, cz, base_y, h, w, d, yaw, gx, gz, r, g, b, style_seed, roof_kind = rec
        hq = int(round(clamp(h / 0.05, 1.0, 65535.0)))
        wq = int(round(clamp(w / 0.05, 1.0, 65535.0)))
        dq = int(round(clamp(d / 0.05, 1.0, 65535.0)))
        # Wrap yaw into [-pi, pi]
        wyaw = ((yaw + math.pi) % math.tau) - math.pi
        yaw_q = int(round(clamp(wyaw / math.pi * 32767.0, -32767.0, 32767.0)))
        obb_buf[off : off + 28] = pack_obb(
            cx,
            cz,
            base_y,
            hq,
            wq,
            dq,
            yaw_q,
            gx,
            gz,
            r,
            g,
            b,
            style_seed,
            roof_kind & 0xFF,
            0,
        )
        off += 28

    # Build outer horizon landmass & South Shore riverbank skirt
    skirt_vbuf, skirt_ibuf, skirt_vert_count, skirt_index_count = build_outer_landmass_skirt(
        terrain, island_rings
    )

    header = struct.pack(
        "<IIIIIIII",
        MSKY_MAGIC,
        MSKY_VERSION,
        len(obb_records),
        poly_vert_count,
        poly_index_count,
        skirt_vert_count,
        skirt_index_count,
        real_buildings_baked,
    )

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUT_PATH.open("wb") as f:
        f.write(header)
        f.write(obb_buf)
        f.write(poly_vbuf)
        f.write(poly_ibuf)
        f.write(skirt_vbuf)
        f.write(skirt_ibuf)

    size_bytes = OUT_PATH.stat().st_size
    size_mb = size_bytes / (1024 * 1024)
    dt = time.perf_counter() - t0

    print(f"[skyline] Baked {OUT_PATH.relative_to(ROOT)} in {dt:.2f}s")
    print(
        f"[skyline] Chunks: {len(chunk_keys)} | Raw buildings: {total_raw_buildings} | "
        f"Baked real buildings: {real_buildings_baked} "
        f"(poly: {real_poly_buildings}, obb: {real_obb_buildings}, "
        f"hero-excl: {skipped_hero}, degen: {skipped_degen})"
    )
    print(
        f"[skyline] Stepped crowns: {crown_obbs} | South Shore + outer-ring blocks: {len(outer_obbs)} | "
        f"Total OBB instances: {len(obb_records)}"
    )
    print(
        f"[skyline] Poly mesh: {poly_vert_count:,} verts, {poly_index_count // 3:,} tris | "
        f"Skirt mesh: {skirt_vert_count:,} verts, {skirt_index_count // 3:,} tris"
    )
    print(
        f"[skyline] Sections: OBB={len(obb_buf)/1024:.1f} KB, "
        f"PolyV={len(poly_vbuf)/1024:.1f} KB, PolyI={len(poly_ibuf)/1024:.1f} KB, "
        f"Skirt={(len(skirt_vbuf)+len(skirt_ibuf))/1024:.1f} KB"
    )
    print(f"[skyline] Total file size: {size_bytes:,} bytes ({size_mb:.2f} MB) | target <= 8.00 MB")
    assert size_mb <= 8.0, f"montreal_skyline.bin exceeded 8 MB target: {size_mb:.2f} MB"


if __name__ == "__main__":
    bake()
