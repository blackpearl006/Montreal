#!/usr/bin/env python3
"""
Prepare compact, static Montreal Island (ARTM Zone A) datasets for Montréal Pulse 3D.

Sources (all public open data, zero API keys):
  1. STM Static GTFS (https://www.stm.info/sites/default/files/gtfs/gtfs_stm.zip)
  2. Ville de Montréal Réseau cyclable (donnees.montreal.ca)
  3. Ville de Montréal Limites administratives de l'agglomération (donnees.montreal.ca)
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import re
import statistics
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

STM_GTFS_URL = "https://www.stm.info/sites/default/files/gtfs/gtfs_stm.zip"
MTL_BIKE_URL = (
    "https://donnees.montreal.ca/dataset/5ea29f40-1b5b-4f34-85b3-7c67088ff536"
    "/resource/0dc6612a-be66-406b-b2d9-59c9e1c65ebf/download/reseau_cyclable.geojson"
)
MTL_AGGLO_URL = (
    "https://donnees.montreal.ca/dataset/9797a946-9da8-41ec-8815-f6b276dec7e9"
    "/resource/e18bfd07-edc8-4ce8-8a5a-3b617662a794/download/limites-administratives-agglomeration.geojson"
)

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) MontrealPulse3D/1.0"

LINE_META = {
    "1": {
        "key": "green",
        "color": "#00A859",
        "nameFr": "Ligne 1 — Verte",
        "nameEn": "Line 1 — Green",
    },
    "2": {
        "key": "orange",
        "color": "#F08122",
        "nameFr": "Ligne 2 — Orange",
        "nameEn": "Line 2 — Orange",
    },
    "4": {
        "key": "yellow",
        "color": "#FFD400",
        "nameFr": "Ligne 4 — Jaune",
        "nameEn": "Line 4 — Yellow",
    },
    "5": {
        "key": "blue",
        "color": "#0095E6",
        "nameFr": "Ligne 5 — Bleue",
        "nameEn": "Line 5 — Blue",
    },
}

# Exact 4 off-island ARTM Zone B metro stations (Laval + Longueuil)
ZONE_B_KEYWORDS = (
    "MONTMORENCY",
    "DE LA CONCORDE",
    "CARTIER",
    "LONGUEUIL",
)

# Proper Montreal French capitalization overrides for STM station names
STATION_NAME_OVERRIDES = {
    "BERRI-UQAM": "Berri-UQAM",
    "MCGILL": "McGill",
    "LUCIEN-L'ALLIER": "Lucien-L'Allier",
    "PLACE-D'ARMES": "Place-d'Armes",
    "PLACE-DES-ARTS": "Place-des-Arts",
    "PLACE-SAINT-HENRI": "Place-Saint-Henri",
    "CHAMPS-DE-MARS": "Champ-de-Mars",
    "CHAMP-DE-MARS": "Champ-de-Mars",
    "LONGUEUIL-UNIVERSITÉ-DE-SHERBROOKE": "Longueuil–Université-de-Sherbrooke",
    "LONGUEUIL–UNIVERSITÉ-DE-SHERBROOKE": "Longueuil–Université-de-Sherbrooke",
    "LONGUEUIL- U. DE SHERBROOKE": "Longueuil–Université-de-Sherbrooke",
    "LONGUEUIL - U. DE SHERBROOKE": "Longueuil–Université-de-Sherbrooke",
    "UNIVERSITÉ-DE-MONTRÉAL": "Université-de-Montréal",
    "ÉDOUARD-MONTPETIT": "Édouard-Montpetit",
    "CÔTE-DES-NEIGES": "Côte-des-Neiges",
    "CÔTE-SAINTE-CATHERINE": "Côte-Sainte-Catherine",
    "CÔTE-VERTU": "Côte-Vertu",
    "DU COLLÈGE": "Du Collège",
    "DE LA SAVANE": "De la Savane",
    "DE LA CONCORDE": "De la Concorde",
    "DE L'ÉGLISE": "De l'Église",
    "SQUARE-VICTORIA-OACI": "Square-Victoria–OACI",
    "SQUARE-VICTORIA–OACI": "Square-Victoria–OACI",
    "GEORGES-VANIER": "Georges-Vanier",
    "LIONEL-GROULX": "Lionel-Groulx",
    "JEAN-DRAPEAU": "Jean-Drapeau",
    "JEAN-TALON": "Jean-Talon",
    "HENRI-BOURASSA": "Henri-Bourassa",
    "HONORÉ-BEAUGRAND": "Honoré-Beaugrand",
    "SAINT-LAURENT": "Saint-Laurent",
    "SAINT-MICHEL": "Saint-Michel",
    "SAUVÉ": "Sauvé",
    "CRÉMAZIE": "Crémazie",
    "VENDÔME": "Vendôme",
    "PRÉFONTAINE": "Préfontaine",
    "ANGIGNON": "Angrignon",
    "ROSEMONT": "Rosemont",
    "MONT-ROYAL": "Mont-Royal",
    "GUY-CONCORDIA": "Guy-Concordia",
    "D'IBERVILLE": "D'Iberville",
    "VILLA-MARIA": "Villa-Maria",
    "CHARLEVOIX": "Charlevoix",
    "ASSOMPTION": "Assomption",
    "CADILLAC": "Cadillac",
    "LANGELIER": "Langelier",
    "RADISSON": "Radisson",
    "PARC": "Parc",
    "ACADIE": "Acadie",
    "OUTREMONT": "Outremont",
    "FABRE": "Fabre",
    "DE CASTELNAU": "De Castelnau",
    "JOLIETTE": "Joliette",
    "PIE-IX": "Pie-IX",
    "VIAU": "Viau",
    "LASALLE": "LaSalle",
    "MONK": "Monk",
    "JOLICOEUR": "Jolicoeur",
    "VERDUN": "Verdun",
    "ATWATER": "Atwater",
    "PEEL": "Peel",
    "BEAUDRY": "Beaudry",
    "PAPINEAU": "Papineau",
    "FRONTENAC": "Frontenac",
    "BONAVENTURE": "Bonaventure",
    "SHERBROOKE": "Sherbrooke",
    "LAURIER": "Laurier",
    "BEAUBIEN": "Beaubien",
    "JARRY": "Jarry",
    "PLAMONDON": "Plamondon",
    "NAMUR": "Namur",
    "SNOWDON": "Snowdon",
    "CARTIER": "Cartier",
    "MONTMORENCY": "Montmorency",
}


def download_if_needed(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 1024:
        print(f"[cache] {dest.name} ({dest.stat().st_size / 1e6:.2f} MB)")
        return dest
    print(f"[fetch] {url} -> {dest}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    dest.write_bytes(data)
    print(f"[saved] {dest.name} ({len(data) / 1e6:.2f} MB)")
    return dest


def format_station_name(raw: str) -> str:
    cleaned = re.sub(r"^STATION\s+", "", raw.strip(), flags=re.IGNORECASE).strip()
    upper = cleaned.upper()
    if upper in STATION_NAME_OVERRIDES:
        return STATION_NAME_OVERRIDES[upper]
    # Fallback smart French title case
    parts = re.split(r"([\s\-–'])", cleaned.lower())
    small = {"de", "des", "du", "la", "le", "les", "l", "d"}
    out = []
    for i, part in enumerate(parts):
        if i > 0 and part in small:
            out.append(part)
        elif part and part[0].isalpha():
            out.append(part[0].upper() + part[1:])
        else:
            out.append(part)
    return "".join(out)


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def parse_gtfs_time(t: str) -> int:
    h, m, s = t.strip().split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def catmull_rom_chain(
    points: list[tuple[float, float]], target_step_m: float = 70.0
) -> tuple[list[list[float]], list[float]]:
    """
    Generate a smooth Catmull-Rom spline passing exactly through every station coordinate.
    Returns (polyline [[lon, lat, cum_dist_m], ...], station_offsets_m).
    """
    n = len(points)
    if n < 2:
        return [[round(points[0][0], 6), round(points[0][1], 6), 0.0]], [0.0]

    poly: list[list[float]] = []
    station_offsets: list[float] = []
    cum_dist = 0.0

    for i in range(n - 1):
        p0 = points[max(0, i - 1)]
        p1 = points[i]
        p2 = points[i + 1]
        p3 = points[min(n - 1, i + 2)]

        seg_len = haversine_m(p1[0], p1[1], p2[0], p2[1])
        steps = max(4, min(28, int(round(seg_len / target_step_m))))

        if i == 0:
            poly.append([round(p1[0], 6), round(p1[1], 6), 0.0])
            station_offsets.append(0.0)

        prev_lon, prev_lat = p1
        for s in range(1, steps + 1):
            t = s / steps
            t2 = t * t
            t3 = t2 * t
            # Centripetal-ish gentle tension (0.45) to avoid overshoot on tight turns
            lon = 0.5 * (
                (2 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            lat = 0.5 * (
                (2 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            if s == steps:
                lon, lat = p2
            cum_dist += haversine_m(prev_lon, prev_lat, lon, lat)
            poly.append([round(lon, 6), round(lat, 6), round(cum_dist, 1)])
            prev_lon, prev_lat = lon, lat

        station_offsets.append(round(cum_dist, 1))

    return poly, station_offsets


def build_stm_metro(gtfs_path: Path, out_path: Path) -> None:
    print("[stm] Parsing STM GTFS archive...")
    with zipfile.ZipFile(gtfs_path) as zf:
        cal = {
            r["service_id"]: r
            for r in csv.DictReader(
                io.TextIOWrapper(zf.open("calendar.txt"), encoding="utf-8-sig")
            )
        }
        stops_raw = {
            r["stop_id"]: r
            for r in csv.DictReader(
                io.TextIOWrapper(zf.open("stops.txt"), encoding="utf-8-sig")
            )
        }
        trips_all = list(
            csv.DictReader(io.TextIOWrapper(zf.open("trips.txt"), encoding="utf-8-sig"))
        )

        # Pick representative weekday, saturday, sunday service_ids with the most metro trips
        metro_trips = [t for t in trips_all if t["route_id"] in LINE_META]
        svc_counts: dict[str, int] = defaultdict(int)
        for t in metro_trips:
            svc_counts[t["service_id"]] += 1

        def pick_service(day_type: str) -> str:
            candidates = []
            for sid, cnt in svc_counts.items():
                c = cal.get(sid)
                if not c:
                    continue
                is_regular = 1 if ("GLOBAUX" in sid.upper() and "-F" not in sid.upper()) else 0
                if day_type == "weekday" and c["monday"] == "1" and c["wednesday"] == "1":
                    candidates.append((is_regular, cnt, sid))
                elif day_type == "saturday" and c["saturday"] == "1" and c["monday"] == "0":
                    candidates.append((is_regular, cnt, sid))
                elif day_type == "sunday" and c["sunday"] == "1" and c["saturday"] == "0":
                    candidates.append((is_regular, cnt, sid))
            candidates.sort(reverse=True)
            return candidates[0][2]

        rep_services = {
            "weekday": pick_service("weekday"),
            "saturday": pick_service("saturday"),
            "sunday": pick_service("sunday"),
        }
        print(f"[stm] Representative services: {rep_services}")

        wanted_sids = set(rep_services.values())
        wanted_trips = {
            t["trip_id"]: t for t in metro_trips if t["service_id"] in wanted_sids
        }

        # Read stop_times only for those representative metro trips
        trip_stops: dict[str, list[tuple[int, str, int]]] = defaultdict(list)
        for row in csv.DictReader(
            io.TextIOWrapper(zf.open("stop_times.txt"), encoding="utf-8-sig")
        ):
            tid = row["trip_id"]
            if tid in wanted_trips:
                seq = int(row["stop_sequence"])
                dep = parse_gtfs_time(row["departure_time"])
                sid = row["stop_id"]
                parent = stops_raw[sid].get("parent_station") or sid
                trip_stops[tid].append((seq, parent, dep))

    for tid in trip_stops:
        trip_stops[tid].sort(key=lambda x: x[0])

    # Build canonical full-length station sequence (direction 0) for each line
    stations_map: dict[str, dict] = {}
    lines_out: dict[str, dict] = {}

    for route_id, meta in LINE_META.items():
        key = meta["key"]
        dir0_trips = [
            tid
            for tid, t in wanted_trips.items()
            if t["route_id"] == route_id and t["direction_id"] == "0" and tid in trip_stops
        ]
        # Canonical sequence = longest trip on direction 0
        longest_tid = max(dir0_trips, key=lambda tid: len(trip_stops[tid]))
        canonical_ids = [parent for _, parent, _ in trip_stops[longest_tid]]

        # Register stations
        coords: list[tuple[float, float]] = []
        for pid in canonical_ids:
            st = stops_raw[pid]
            lat = float(st["stop_lat"])
            lon = float(st["stop_lon"])
            coords.append((lon, lat))
            raw_name = st["stop_name"]
            is_zone_b = any(kw in raw_name.upper() for kw in ZONE_B_KEYWORDS)
            if pid not in stations_map:
                stations_map[pid] = {
                    "id": pid,
                    "name": format_station_name(raw_name),
                    "lat": round(lat, 6),
                    "lon": round(lon, 6),
                    "lines": [],
                    "zone": "B" if is_zone_b else "A",
                    "isTransfer": False,
                    "wheelchair": st.get("wheelchair_boarding") == "1",
                    "trackOffsets": {},
                }
            if key not in stations_map[pid]["lines"]:
                stations_map[pid]["lines"].append(key)

        polyline, offsets = catmull_rom_chain(coords, target_step_m=70.0)
        station_offsets_map: dict[str, float] = {}
        for pid, off in zip(canonical_ids, offsets):
            station_offsets_map[pid] = off
            stations_map[pid]["trackOffsets"][key] = off

        # Compute real median inter-station travel duration (seconds) across all weekday trips
        seg_samples: dict[tuple[str, str], list[int]] = defaultdict(list)
        for tid, t in wanted_trips.items():
            if t["route_id"] != route_id or tid not in trip_stops:
                continue
            seq_list = trip_stops[tid]
            for a, b in zip(seq_list, seq_list[1:]):
                dt = b[2] - a[2]
                if 20 <= dt <= 600:
                    seg_samples[(a[1], b[1])].append(dt)

        segment_durations_sec: list[int] = []
        for a, b in zip(canonical_ids, canonical_ids[1:]):
            samples = seg_samples.get((a, b)) or seg_samples.get((b, a)) or [95]
            segment_durations_sec.append(int(round(statistics.median(samples))))

        # Collect departures by day_type and direction: [startSec, startIdx, endIdx]
        idx_of = {pid: i for i, pid in enumerate(canonical_ids)}
        schedules: dict[str, dict[str, list[list[int]]]] = {
            "weekday": {"0": [], "1": []},
            "saturday": {"0": [], "1": []},
            "sunday": {"0": [], "1": []},
        }
        sid_to_day = {v: k for k, v in rep_services.items()}
        for tid, t in wanted_trips.items():
            if t["route_id"] != route_id or tid not in trip_stops:
                continue
            day_type = sid_to_day.get(t["service_id"])
            if not day_type:
                continue
            d = t["direction_id"]
            if d not in ("0", "1"):
                continue
            seq_list = trip_stops[tid]
            if len(seq_list) < 2:
                continue
            start_pid = seq_list[0][1]
            end_pid = seq_list[-1][1]
            if start_pid not in idx_of or end_pid not in idx_of:
                continue
            schedules[day_type][d].append(
                [seq_list[0][2], idx_of[start_pid], idx_of[end_pid]]
            )

        for day_type in schedules:
            for d in ("0", "1"):
                schedules[day_type][d].sort(key=lambda x: x[0])

        zone_a_ids = [pid for pid in canonical_ids if stations_map[pid]["zone"] == "A"]
        lines_out[key] = {
            "key": key,
            "routeId": route_id,
            "color": meta["color"],
            "nameFr": meta["nameFr"],
            "nameEn": meta["nameEn"],
            "stationIds": canonical_ids,
            "zoneAStationIds": zone_a_ids,
            "headsigns": {
                "0": stations_map[canonical_ids[-1]]["name"],
                "1": stations_map[canonical_ids[0]]["name"],
            },
            "polyline": polyline,
            "totalLengthMeters": round(offsets[-1], 1),
            "stationOffsets": station_offsets_map,
            "segmentDurationsSec": segment_durations_sec,
            "schedules": schedules,
        }

    # Mark transfer hubs
    for st in stations_map.values():
        st["isTransfer"] = len(st["lines"]) > 1

    stations_list = sorted(stations_map.values(), key=lambda s: s["name"])
    zone_a_count = sum(1 for s in stations_list if s["zone"] == "A")
    zone_b_count = sum(1 for s in stations_list if s["zone"] == "B")
    print(
        f"[stm] Extracted {len(stations_list)} stations ({zone_a_count} Zone A, {zone_b_count} Zone B)"
    )

    payload = {
        "generatedFrom": "STM GTFS (gtfs_stm.zip)",
        "stations": stations_list,
        "lines": lines_out,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print(f"[stm] Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")


def rdp_simplify(coords: list[list[float]], eps: float) -> list[list[float]]:
    if len(coords) <= 2:
        return coords
    # Iterative Ramer-Douglas-Peucker to avoid recursion limits
    keep = [False] * len(coords)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(coords) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a <= 1:
            continue
        ax, ay = coords[a][0], coords[a][1]
        bx, by = coords[b][0], coords[b][1]
        dx, dy = bx - ax, by - ay
        denom = dx * dx + dy * dy
        max_d = -1.0
        idx = a
        for i in range(a + 1, b):
            px, py = coords[i][0], coords[i][1]
            if denom == 0.0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > max_d:
                max_d = d
                idx = i
        if max_d > eps:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [[round(c[0], 5), round(c[1], 5)] for c, k in zip(coords, keep) if k]


def stitch_segments(
    segments: list[list[list[float]]], snap_deg: float = 0.00035
) -> list[list[list[float]]]:
    """Greedily stitch nearby bikeway line segments into continuous rideable corridors."""
    remaining = [seg for seg in segments if len(seg) >= 2]
    chains: list[list[list[float]]] = []

    def pt_dist(a: list[float], b: list[float]) -> float:
        return math.hypot(a[0] - b[0], a[1] - b[1])

    while remaining:
        chain = list(remaining.pop(0))
        extended = True
        while extended:
            extended = False
            best_i = -1
            best_mode = ""
            best_d = snap_deg
            head, tail = chain[0], chain[-1]
            for i, seg in enumerate(remaining):
                sh, st = seg[0], seg[-1]
                for mode, d in (
                    ("tail-head", pt_dist(tail, sh)),
                    ("tail-tail", pt_dist(tail, st)),
                    ("head-tail", pt_dist(head, st)),
                    ("head-head", pt_dist(head, sh)),
                ):
                    if d < best_d:
                        best_d = d
                        best_i = i
                        best_mode = mode
            if best_i >= 0:
                seg = remaining.pop(best_i)
                if best_mode == "tail-head":
                    chain.extend(seg[1:])
                elif best_mode == "tail-tail":
                    chain.extend(list(reversed(seg))[1:])
                elif best_mode == "head-tail":
                    chain = seg[:-1] + chain
                elif best_mode == "head-head":
                    chain = list(reversed(seg))[:-1] + chain
                extended = True
        chains.append(chain)
    return chains


def chain_length_m(coords: list[list[float]]) -> float:
    return sum(
        haversine_m(a[0], a[1], b[0], b[1]) for a, b in zip(coords, coords[1:])
    )


def build_bike_network(
    raw_bike_path: Path, out_geojson: Path, out_corridors: Path
) -> None:
    print("[bike] Parsing Ville de Montréal Réseau cyclable...")
    raw = json.loads(raw_bike_path.read_text(encoding="utf-8"))
    features_out = []
    rev_raw_segments: list[list[list[float]]] = []
    winter_protected_central: list[list[list[float]]] = []

    for feat in raw["features"]:
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        if not geom:
            continue

        rev_code = props.get("REV_AVANCEMENT_CODE")
        is_rev = rev_code in ("PE", "EV", "TR", "TM")
        type_code = str(props.get("TYPE_VOIE_CODE") or "")
        is_protected = type_code in ("4", "5", "6", "7")
        is_winter = props.get("SAISONS4") == "Oui"
        is_prot_4s = props.get("PROTEGE_4S") == "Oui"

        category = "rev" if is_rev else ("protected" if is_protected else "lane")

        lines_coords: list[list[list[float]]] = []
        if geom["type"] == "LineString":
            lines_coords = [geom["coordinates"]]
        elif geom["type"] == "MultiLineString":
            lines_coords = geom["coordinates"]

        for line in lines_coords:
            simp = rdp_simplify(line, eps=0.00007)
            if len(simp) < 2:
                continue
            features_out.append(
                {
                    "type": "Feature",
                    "properties": {
                        "c": category,
                        "w": 1 if is_winter else 0,
                        "p4": 1 if is_prot_4s else 0,
                    },
                    "geometry": {"type": "LineString", "coordinates": simp},
                }
            )
            # Collect REV + major central protected winter paths for animated BIXI riders
            mid = simp[len(simp) // 2]
            in_core = (-73.66 <= mid[0] <= -73.50) and (45.45 <= mid[1] <= 45.58)
            if is_rev and in_core:
                rev_raw_segments.append(simp)
            elif is_prot_4s and in_core:
                winter_protected_central.append(simp)

    fc = {"type": "FeatureCollection", "features": features_out}
    out_geojson.parent.mkdir(parents=True, exist_ok=True)
    out_geojson.write_text(json.dumps(fc, separators=(",", ":")))
    print(
        f"[bike] Wrote {out_geojson} ({len(features_out)} segments, {out_geojson.stat().st_size / 1024:.1f} KB)"
    )

    # Stitch continuous REV & central protected corridors for animated BIXI gliders
    stitched_rev = stitch_segments(rev_raw_segments, snap_deg=0.00045)
    stitched_prot = stitch_segments(winter_protected_central, snap_deg=0.00045)

    corridors = []
    for kind, pool in (("rev", stitched_rev), ("protected", stitched_prot)):
        ranked = sorted(
            ((chain_length_m(c), c) for c in pool), key=lambda x: x[0], reverse=True
        )
        for length_m, coords in ranked:
            if length_m < 1400:
                continue
            if len(corridors) >= 28:
                break
            # Compute cumulative meter distances for fast animation lookup
            cum = 0.0
            pts = [[coords[0][0], coords[0][1], 0.0]]
            for a, b in zip(coords, coords[1:]):
                cum += haversine_m(a[0], a[1], b[0], b[1])
                pts.append([b[0], b[1], round(cum, 1)])
            corridors.append(
                {
                    "id": f"corr_{len(corridors) + 1}",
                    "kind": kind,
                    "lengthMeters": round(cum, 1),
                    "points": pts,
                }
            )

    out_corridors.write_text(json.dumps({"corridors": corridors}, separators=(",", ":")))
    print(
        f"[bike] Wrote {out_corridors} ({len(corridors)} stitched corridors, {out_corridors.stat().st_size / 1024:.1f} KB)"
    )


def ring_area(ring: list[list[float]]) -> float:
    s = 0.0
    for i in range(len(ring) - 1):
        s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    return 0.5 * s


def build_zone_a_boundary(raw_agglo_path: Path, out_path: Path) -> None:
    print("[zone_a] Parsing Agglomération de Montréal boundary...")
    raw = json.loads(raw_agglo_path.read_text(encoding="utf-8"))

    # Dissolve interior shared borough borders by cancelling opposing directed edges
    # on a snapped micro-grid (~1e-5 deg ≈ 1 m), then trace clean outer island rings!
    def snap(pt: list[float]) -> tuple[int, int]:
        return (int(round(pt[0] * 100000)), int(round(pt[1] * 100000)))

    directed_edges: dict[tuple[tuple[int, int], tuple[int, int]], int] = defaultdict(int)
    borough_features = []

    for feat in raw["features"]:
        geom = feat.get("geometry")
        name = (feat.get("properties") or {}).get("NOM", "")
        if not geom:
            continue
        polys = (
            [geom["coordinates"]]
            if geom["type"] == "Polygon"
            else geom["coordinates"]
        )
        simp_polys = []
        for poly in polys:
            outer = poly[0]
            # Normalize outer ring to CCW (positive area) for consistent edge cancellation
            if ring_area(outer) < 0:
                outer = list(reversed(outer))
            snapped = [snap(p) for p in outer]
            for a, b in zip(snapped, snapped[1:]):
                if a == b:
                    continue
                if directed_edges.get((b, a), 0) > 0:
                    directed_edges[(b, a)] -= 1
                    if directed_edges[(b, a)] == 0:
                        del directed_edges[(b, a)]
                else:
                    directed_edges[(a, b)] += 1

            simp = rdp_simplify(outer, eps=0.00025)
            if len(simp) >= 4:
                if simp[0] != simp[-1]:
                    simp.append(simp[0])
                simp_polys.append([simp])

        if simp_polys:
            borough_features.append(
                {
                    "type": "Feature",
                    "properties": {"name": name},
                    "geometry": {"type": "MultiPolygon", "coordinates": simp_polys},
                }
            )

    # Trace remaining boundary edges into closed outer rings
    adj: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)
    for (a, b), count in directed_edges.items():
        for _ in range(count):
            adj[a].append(b)

    island_rings: list[list[list[float]]] = []
    while True:
        start = next((k for k, v in adj.items() if v), None)
        if start is None:
            break
        ring_pts = [start]
        curr = adj[start].pop()
        steps = 0
        while curr != start and steps < 200000:
            ring_pts.append(curr)
            nxt_list = adj.get(curr)
            if not nxt_list:
                break
            curr = nxt_list.pop()
            steps += 1
        ring_pts.append(start)
        if len(ring_pts) >= 6:
            coords = [[p[0] / 100000.0, p[1] / 100000.0] for p in ring_pts]
            area = abs(ring_area(coords))
            # Keep Montreal Island, Île Bizard, Île Sainte-Hélène, Île Notre-Dame, Île des Sœurs
            if area > 0.00008:
                simp = rdp_simplify(coords, eps=0.00022)
                if len(simp) >= 4:
                    if simp[0] != simp[-1]:
                        simp.append(simp[0])
                    # Make CW for GeoJSON holes inside CCW world box
                    if ring_area(simp) > 0:
                        simp = list(reversed(simp))
                    island_rings.append(simp)

    print(f"[zone_a] Dissolved {len(borough_features)} boroughs into {len(island_rings)} clean island rings")

    # Build inverted world mask (outer CCW world box + CW island holes) + island outlines
    world_outer = [[-75.5, 44.5], [-71.5, 44.5], [-71.5, 46.5], [-75.5, 46.5], [-75.5, 44.5]]
    mask_feature = {
        "type": "Feature",
        "properties": {"kind": "mask"},
        "geometry": {
            "type": "Polygon",
            "coordinates": [world_outer] + island_rings,
        },
    }
    outline_feature = {
        "type": "Feature",
        "properties": {"kind": "island"},
        "geometry": {
            "type": "MultiPolygon",
            "coordinates": [[list(reversed(r))] for r in island_rings],
        },
    }

    payload = {
        "mask": {"type": "FeatureCollection", "features": [mask_feature]},
        "island": {"type": "FeatureCollection", "features": [outline_feature]},
        "boroughs": {"type": "FeatureCollection", "features": borough_features},
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print(f"[zone_a] Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare Montréal Pulse 3D static open data.")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path("/Users/ninad/.gemini/antigravity/brain/ecc324db-1022-4834-a609-ac774c09aee6/scratch/raw_data"),
        help="Directory to cache downloaded raw open-data files.",
    )
    args = parser.parse_args()

    project_root = Path(__file__).resolve().parent.parent
    out_dir = project_root / "public" / "data"
    out_dir.mkdir(parents=True, exist_ok=True)

    gtfs_path = download_if_needed(STM_GTFS_URL, args.cache_dir / "gtfs_stm.zip")
    bike_path = download_if_needed(MTL_BIKE_URL, args.cache_dir / "reseau_cyclable.geojson")
    agglo_path = download_if_needed(MTL_AGGLO_URL, args.cache_dir / "agglo.geojson")

    build_stm_metro(gtfs_path, out_dir / "stm_metro.json")
    build_bike_network(
        bike_path, out_dir / "bike_network.geojson", out_dir / "rev_corridors.json"
    )
    build_zone_a_boundary(agglo_path, out_dir / "zone_a.json")
    print("[done] All Montreal Zone A datasets prepared successfully.")


if __name__ == "__main__":
    main()
