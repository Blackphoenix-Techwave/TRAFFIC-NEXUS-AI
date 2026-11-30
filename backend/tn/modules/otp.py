"""OTP module: real CCTV-derived traffic statistics (Thailand Office of Transport and Traffic Policy and Planning,
dataset otp_66_05, "Open Data Common", 5-11 Sep 2022, hourly per camera) -> camera snapping, hourly profile, calibration inputs.

What the data is: hourly aggregates (volume in PCU/h, density, speed, capacity, v/c) per camera -- statistics, not video, no identities.
What it is NOT: queue or incident evidence, per-lane or per-direction data. Direction/lane coverage of each camera is not stated in the CSV
(the data dictionary was not downloaded), so values are applied to the edge you choose as-is and every use is listed in `notes`.
Some speeds look implausible (e.g. > 120 km/h on urban roads): they are passed through unchanged and flagged, never "fixed".
Stdlib only. Source: https://datagov.mot.go.th/en/dataset/otp_66_05
"""
from __future__ import annotations

import csv
import io
import math
import os
from collections import defaultdict

from ..schema import ModelError

SOURCE = "OTP otp_66_05 CCTV traffic analysis, Open Data Common (https://datagov.mot.go.th/en/dataset/otp_66_05)"
DEFAULT_CSV = os.environ.get("TN_OTP_CSV") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "otp_66_05", "otp_66_05.csv")
_cache: dict = {}


def _f(x):
    try:
        return float(str(x).replace(",", "").strip())
    except ValueError:
        return None


def parse_csv(text: str) -> dict:
    """-> {"rows": [...], "skipped": [{"line","reason"}]}. Strict: a malformed row is skipped and reported, never repaired."""
    rows, skipped = [], []
    variants: dict = {}      # (org, id) -> [(name, lat, lon), ...]  the CSV's `id` is NOT unique: one id can be several cameras
    rd = csv.DictReader(io.StringIO(text.lstrip("﻿")))
    need = {"id", "name", "latitude", "longitude", "organization", "date", "date_type", "time_start", "speed", "density", "volume", "capacity"}
    if not need <= set(rd.fieldnames or []):
        raise ModelError("SCENARIO_INVALID", f"CSV missing columns: {sorted(need - set(rd.fieldnames or []))}")
    for i, r in enumerate(rd, start=2):
        lat, lon, vol, cap = _f(r["latitude"]), _f(r["longitude"]), _f(r["volume"]), _f(r["capacity"])
        try:
            hour = int(r["time_start"].split(":")[0])
        except (ValueError, AttributeError):
            hour = None
        if None in (lat, lon, vol, cap, hour) or not (-90 <= lat <= 90 and -180 <= lon <= 180) or vol < 0 or cap <= 0 or not 0 <= hour <= 23:
            skipped.append({"line": i, "reason": "unparseable or out-of-range numeric field"}); continue
        sp, dn = _f(r["speed"]), _f(r["density"])
        vs = variants.setdefault((r["organization"], r["id"]), [])
        key = (r["name"], r["latitude"], r["longitude"])
        if key not in vs:
            vs.append(key)
        rows.append({"cameraId": f"{r['organization']}-{r['id']}.{vs.index(key) + 1}", "name": r["name"], "lat": lat, "lon": lon, "org": r["organization"], "date": r["date"], "dateType": r["date_type"],
                     "hour": hour, "speedKmh": sp, "density": dn, "volumePcuPerHour": vol, "capacityPerHour": cap})
    return {"rows": rows, "skipped": skipped}


def load(path: str | None = None) -> dict:
    p = os.path.abspath(path or DEFAULT_CSV)
    if p in _cache:
        return _cache[p]
    if not os.path.exists(p):
        raise ModelError("NOT_FOUND", "OTP CSV not found; download otp_66_05.csv into data/otp_66_05/ (or set TN_OTP_CSV)")
    with open(p, encoding="utf-8", newline="") as f:
        _cache[p] = parse_csv(f.read())
    return _cache[p]


def cameras(rows: list) -> list:
    seen = {}
    for r in rows:
        seen.setdefault(r["cameraId"], {"cameraId": r["cameraId"], "name": r["name"], "lat": r["lat"], "lon": r["lon"], "org": r["org"]})
    return list(seen.values())


def _proj(lat0):
    k = math.cos(math.radians(lat0))
    return lambda lon, lat: (lon * k * 111320.0, lat * 110574.0)


def snap(network: dict, lat: float, lon: float):
    """Nearest edge to a point: (edge_id, distance_m). Uses edge geometry when present, else the straight node-to-node line."""
    nodes = {n["id"]: n for n in network["nodes"]}
    P = _proj(lat)
    px, py = P(lon, lat)
    best = (None, float("inf"))
    for e in network["edges"]:
        pts = e.get("geometry") or [[nodes[e["from"]]["x"], nodes[e["from"]]["y"]], [nodes[e["to"]]["x"], nodes[e["to"]]["y"]]]
        for a, b in zip(pts, pts[1:]):
            ax, ay = P(*a); bx, by = P(*b)
            dx, dy = bx - ax, by - ay
            L = dx * dx + dy * dy
            t = 0.0 if L == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L))
            d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d < best[1]:
                best = (e["id"], d)
    return best


def cameras_near(rows: list, network: dict, max_m: float = 100.0) -> list:
    if not 0 < max_m <= 1000:
        raise ModelError("SCENARIO_INVALID", "maxM must be within (0, 1000]")
    out = []
    for c in cameras(rows):
        eid, d = snap(network, c["lat"], c["lon"])
        if eid is not None and d <= max_m:
            fwd = eid[:-2] if eid.endswith("~r") else eid
            out.append(dict(c, edgeId=fwd, distanceM=round(d, 1)))
    return sorted(out, key=lambda c: c["distanceM"])


def profile(rows: list, camera_id: str, date_type: str | None = None) -> dict:
    """Mean hourly series over the days of the chosen type, with the number of days behind each mean."""
    sel = [r for r in rows if r["cameraId"] == camera_id and (date_type is None or r["dateType"] == date_type)]
    if not sel:
        raise ModelError("NOT_FOUND", f"no rows for camera {camera_id} ({date_type or 'any day type'})")
    by = defaultdict(list)
    for r in sel:
        by[r["hour"]].append(r)
    hours = []
    for h in sorted(by):
        g = by[h]
        m = lambda k: (sum(x[k] for x in g if x[k] is not None) / n) if (n := sum(1 for x in g if x[k] is not None)) else None
        hours.append({"hour": h, "days": len({x["date"] for x in g}), "volumePcuPerHour": round(m("volumePcuPerHour"), 1),
                      "speedKmh": None if m("speedKmh") is None else round(m("speedKmh"), 1), "capacityPerHour": g[0]["capacityPerHour"]})
    flags = [f"hour {h['hour']}: mean speed {h['speedKmh']} km/h looks implausible for an urban road (passed through unchanged)" for h in hours if h["speedKmh"] and h["speedKmh"] > 120]
    return {"cameraId": camera_id, "name": sel[0]["name"], "org": sel[0]["org"], "lat": sel[0]["lat"], "lon": sel[0]["lon"], "dateType": date_type,
            "hours": hours, "flags": flags, "source": SOURCE}


def calibrate(rows: list, network: dict, camera_id: str, edge_id: str, hour: int, date_type: str, src: str, dst: str, window_s: float = 600.0) -> dict:
    """Use one camera-hour to (a) set that edge's capacity from the dataset and (b) set the src->dst flow to the observed volume.

    Requires the edge to lie on the free-flow route src->dst. Simplification (disclosed): all observed flow on the camera's link is assumed
    to be src->dst traffic, PCU is treated as vehicles, and the camera direction/lanes are assumed to match the chosen directed edge.
    """
    from .maps import route
    prof = profile(rows, camera_id, date_type)
    h = next((x for x in prof["hours"] if x["hour"] == hour), None)
    if h is None:
        raise ModelError("NOT_FOUND", f"camera {camera_id} has no {date_type} data for hour {hour}")
    r = route(network, src, dst)
    base = edge_id[:-2] if edge_id.endswith("~r") else edge_id
    on_route = [x for x in (base, base + "~r") if x in r["edges"]]
    if not on_route:
        raise ModelError("SCENARIO_INVALID", f"edge {edge_id} is not on the shortest route {src}->{dst}; pick the route first, then an edge on it")
    edge_id = on_route[0]                       # the direction the route actually travels
    net = {**network, "edges": [dict(e) for e in network["edges"]]}
    e = next(x for x in net["edges"] if x["id"] == edge_id)
    old = e["capacityVehiclesPerHour"]
    e["capacityVehiclesPerHour"] = h["capacityPerHour"]
    e["capacitySource"] = f"{SOURCE}; camera {camera_id}"
    notes = [f"capacity of {edge_id}: {old:g} -> {h['capacityPerHour']:g} veh/h from camera {camera_id} (dataset 'capacity'; its direction/lane coverage is not stated)",
             f"flow {src}->{dst} = {h['volumePcuPerHour']:g} PCU/h (mean of {h['days']} {date_type} day(s), hour {hour}:00); PCU treated as vehicles; "
             "all flow on the camera link assumed to be this OD pair"] + prof["flags"]
    row = {"fromNodeId": src, "toNodeId": dst, "vehiclesPerHour": h["volumePcuPerHour"], "startSeconds": 0, "endSeconds": window_s}
    return {"network": net, "demandRows": [row], "observed": h, "notes": notes, "source": SOURCE}
