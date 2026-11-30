"""Trip module: long-distance driving directions anywhere (province to province), via the public OSRM demo server (OpenStreetMap data).

Why a separate module: nav.directions runs on the small road graph loaded into the model (<= 0.05 deg box, ~5 km). A trip of hundreds of
km cannot be loaded as a graph, so routing is delegated to an OSRM server. Output has the same shape as nav.directions (path with
cumulative distance/time, steps with maneuvers) so the web navigation screen works unchanged.

HONEST LIMITS: the two coordinates ARE sent to router.project-osrm.org. Duration comes from OSM speed limits/road class, NOT live traffic.
The demo server is for light use; results cached 10 min. Incident-aware / simulation features still need a loaded local network.
Stdlib only.
"""
from __future__ import annotations

import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

from ..schema import ModelError
from .maps import haversine_m
from .nav import MANEUVER_TH
from .osm import USER_AGENT

ENDPOINT = "https://router.project-osrm.org/route/v1/driving/"
ATTRIBUTION = "Routing: OSRM demo server · © OpenStreetMap contributors, ODbL 1.0"
CACHE_SECONDS = 600
MAX_PATH_POINTS = 4000
MAX_SNAP_M = 2000
_cache: dict = {}

_MOD = {"straight": "straight", "slight right": "slight_right", "right": "right", "sharp right": "sharp_right",
        "uturn": "uturn", "sharp left": "sharp_left", "left": "left", "slight left": "slight_left"}


def _pt(p, name):
    try:
        lat, lon = float(p["lat"]), float(p["lon"])
    except (KeyError, TypeError, ValueError):
        raise ModelError("SCENARIO_INVALID", f"{name} must be {{lat, lon}} numbers")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ModelError("SCENARIO_INVALID", f"{name} out of range")
    return lat, lon


def _maneuver(step):
    m = step.get("maneuver") or {}
    t, mod = m.get("type", ""), m.get("modifier", "straight")
    if t == "depart":
        return "depart"
    if t == "arrive":
        return "arrive"
    return _MOD.get(mod, "straight")


def _text(step, man):
    name = (step.get("name") or "").strip() or (step.get("ref") or "").strip() or "ถนนไม่มีชื่อ"
    t = (step.get("maneuver") or {}).get("type", "")
    if man == "arrive":
        return "ถึงจุดหมาย"
    if t in ("roundabout", "rotary", "roundabout turn"):
        n = (step.get("maneuver") or {}).get("exit")
        return f"เข้าวงเวียนแล้วออกทางที่ {n} เข้า {name}" if n else f"เข้าวงเวียน เข้า {name}"
    if t in ("on ramp", "off ramp", "fork", "merge"):
        verb = {"on ramp": "ขึ้นทางลาด", "off ramp": "ลงทางลาด", "fork": "แยก", "merge": "รวมเข้า"}[t]
        side = "" if man == "straight" else MANEUVER_TH.get(man, "")
        return f"{side}{verb} {name}".strip()
    if man in ("depart", "straight"):
        return f"ตรงไปบน {name}"
    return f"{MANEUVER_TH[man]}เข้า {name}"


def _shape_keep(coords, max_points, eps0=0.6):
    """Indices of `coords` ([lon, lat, ...]) to keep: Douglas-Peucker on a local metre grid, tolerance eps0 metres (bends and roundabouts keep their
    shape), widened step by step only when that would still exceed `max_points` (very long routes). Always keeps the first and last point."""
    n = len(coords)
    if n <= 2:
        return list(range(n))
    lat0 = sum(c[1] for c in coords) / n
    kx, ky = 111320.0 * math.cos(math.radians(lat0)), 110574.0
    xy = [(c[0] * kx, c[1] * ky) for c in coords]

    def run(eps):
        keep = [False] * n
        keep[0] = keep[-1] = True
        stack = [(0, n - 1)]
        while stack:
            a, b = stack.pop()
            if b - a < 2:
                continue
            (x1, y1), (x2, y2) = xy[a], xy[b]
            dx, dy = x2 - x1, y2 - y1
            L = math.hypot(dx, dy)
            far, dmax = -1, eps
            for i in range(a + 1, b):
                x, y = xy[i]
                d = abs(dy * (x - x1) - dx * (y - y1)) / L if L > 1e-9 else math.hypot(x - x1, y - y1)
                if d > dmax:
                    far, dmax = i, d
            if far >= 0:
                keep[far] = True
                stack.append((a, far)); stack.append((far, b))
        return [i for i in range(n) if keep[i]]

    eps = eps0
    kept = run(eps)
    while len(kept) > max_points and eps < 500:
        eps *= 1.6
        kept = run(eps)
    return kept


def parse(osrm: dict) -> dict:
    """OSRM /route JSON -> {routes, notes} in nav.directions shape."""
    if not isinstance(osrm, dict) or osrm.get("code") != "Ok" or not osrm.get("routes"):
        code = osrm.get("code") if isinstance(osrm, dict) else "?"
        raise ModelError("SCENARIO_INVALID" if code in ("NoRoute", "NoSegment") else "UPSTREAM_ERROR",
                         "หาเส้นทางขับรถไปจุดหมายนี้ไม่ได้ (ไม่มีถนนเชื่อมถึงกัน หรือจุดอยู่ไกลถนนเกินไป)" if code in ("NoRoute", "NoSegment") else f"OSRM ตอบ {code}")
    far = [w for w in osrm.get("waypoints", []) if isinstance(w.get("distance"), (int, float)) and w["distance"] > MAX_SNAP_M]
    if far:
        raise ModelError("SCENARIO_INVALID", f"จุด A หรือ B อยู่ห่างถนนที่ขับรถได้ {far[0]['distance'] / 1000:.1f} กม. (เกิน {MAX_SNAP_M // 1000} กม.) — เลือกจุดใกล้ถนนมากขึ้น")
    out = []
    for i, r in enumerate(osrm["routes"][:3]):
        coords = r["geometry"]["coordinates"]
        total = r["distance"]
        cum = [0.0]
        for a, b in zip(coords, coords[1:]):
            cum.append(cum[-1] + haversine_m((a[0], a[1]), (b[0], b[1])))
        scale = total / cum[-1] if cum[-1] > 0 else 1.0
        keep = _shape_keep(coords, MAX_PATH_POINTS)       # follows the real road shape (a fixed >=25 m gap used to cut every bend and roundabout short)
        spd = r["duration"] / total if total > 0 else 0
        path = [[coords[k][0], coords[k][1], round(cum[k] * scale, 1), round(cum[k] * scale * spd, 1)] for k in keep]
        steps, start = [], 0.0
        for s in r["legs"][0]["steps"] if r.get("legs") else []:
            man = _maneuver(s)
            if man == "depart" and steps:
                man = "straight"
            loc = (s.get("maneuver") or {}).get("location") or coords[0]
            steps.append({"maneuver": man, "text_th": _text(s, man), "name": s.get("name", ""), "distanceM": round(s.get("distance", 0), 1),
                          "durationS": round(s.get("duration", 0), 1), "startDistM": round(start, 1), "at": [loc[0], loc[1]], "edgeIds": []})
            start += s.get("distance", 0)
        if not steps or steps[-1]["maneuver"] != "arrive":
            steps.append({"maneuver": "arrive", "text_th": "ถึงจุดหมาย", "name": "", "distanceM": 0, "durationS": 0, "startDistM": round(total, 1), "at": path[-1][:2], "edgeIds": []})
        out.append({"kind": "fastest" if i == 0 else "alternative", "label_th": "เส้นทางแนะนำ" if i == 0 else f"เส้นทางทางเลือก {i}",
                    "edges": [], "edgeSpans": [], "lengthM": round(total, 1), "durationS": round(r["duration"], 1), "path": path, "steps": steps,
                    "passesIncident": False})
    return {"routes": out, "notes": ["เวลาประมาณจากความเร็วจำกัด/ประเภทถนนของ OpenStreetMap ไม่รวมรถติดตามชั่วโมงเร่งด่วนและเวลาพัก",
                                     "พิกัดต้นทาง/ปลายทางถูกส่งไปที่ router.project-osrm.org (เซิร์ฟเวอร์สาธิตฟรี อาจช้าหรือจำกัดการใช้)",
                                     "โหมดเดินทางไกลยังไม่คิดเหตุการณ์/ผลจำลองรถติด — ใช้จำลองได้เฉพาะพื้นที่ที่โหลดถนนไว้"],
            "attribution": ATTRIBUTION}


def _fetch(a, b, timeout):
    q = urllib.parse.urlencode({"overview": "full", "geometries": "geojson", "steps": "true", "alternatives": "true"})
    url = f"{ENDPOINT}{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}?{q}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read(30_000_000))
    except urllib.error.HTTPError as e:
        if e.code == 400:                                     # OSRM answers 400 with a JSON body for NoRoute / NoSegment
            try:
                return json.loads(e.read(100_000))
            except (ValueError, OSError):
                pass
        raise ModelError("UPSTREAM_ERROR", f"เซิร์ฟเวอร์คำนวณเส้นทาง (OSRM) ตอบ HTTP {e.code} — ลองใหม่ในอีกสักครู่")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        raise ModelError("UPSTREAM_ERROR", f"เชื่อมต่อเซิร์ฟเวอร์คำนวณเส้นทาง (OSRM) ไม่ได้: {type(e).__name__} — ลองใหม่ในอีกสักครู่")


def directions(src: dict, dst: dict, timeout: float = 30, at: float | None = None) -> dict:
    """`at` = departure time (epoch s); default now. Used by the departure-time comparison: live factors, weather and the hour all follow it."""
    a, b = _pt(src, "from"), _pt(dst, "to")
    if haversine_m((a[1], a[0]), (b[1], b[0])) < 30:
        raise ModelError("SCENARIO_INVALID", "from/to are the same place")
    key = tuple(round(x, 4) for x in a + b)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        base = hit[1]
    else:
        base = parse(_fetch(a, b, timeout))
        _cache[key] = (time.time(), base)
    wx, problems = None, []
    try:
        from . import weather
        wx = weather.along(base["routes"], at) if at is not None else weather.along(base["routes"])
    except ModelError as ex:
        problems.append("พยากรณ์อากาศ: " + ex.message)
    items, p0 = _live_factors(at) if at is not None else _live_factors()
    out = apply_factors(base, (items, p0 + problems), wx)    # live factors change every minute, so they are never cached with the route
    try:
        from . import calibrate, plan
        h, dt = plan.bangkok_hour_and_daytype(at)
        calibrate.annotate(out["routes"], h, dt)
    except Exception:                                  # optional extra: never break routing
        pass
    return out


STRETCH_M = 1000.0        # ASSUMPTION: an incident slows this much road (its real extent is unknown)
NEAR_M = 150.0


def _live_factors(now: float | None = None):
    """Active iTIC incidents (whole Thailand feed) + crowd reports. Each source failing is reported, never silent."""
    from . import crowd, itic
    items, problems = [], []
    try:
        for e in itic.events(None, now)["events"]:
            try:
                age = max(0.0, (time.time() if now is None else now) - datetime.fromisoformat(e["startsAt"]).timestamp())
            except (KeyError, ValueError):
                age = None
            items.append({"source": "itic", "kind_th": e["kind_th"], "emoji": e["emoji"], "title": e["title"], "lat": e["lat"], "lon": e["lon"],
                          "simFactor": e["simFactor"], "verified": True, "id": e["id"], "icon": e.get("icon"), "ageS": round(age) if age is not None else None})
    except ModelError as ex:
        problems.append("เหตุสด iTIC: " + ex.message)
    try:
        for r in crowd.listing(None, now)["reports"]:
            items.append({"source": "crowd", "kind_th": r["label_th"], "emoji": "📣", "title": r["note"] or r["label_th"], "lat": r["lat"], "lon": r["lon"],
                          "simFactor": r["simFactor"], "verified": r["status"] == "confirmed", "id": r["id"]})
    except ModelError as ex:
        problems.append("รายงานผู้ใช้: " + ex.message)
    return items, problems


def _along(path, lat, lon):
    """(distance from the route in metres, distance along the route in metres) for the closest path segment."""
    k = math.cos(math.radians(lat))
    best_d, best_s = 1e12, 0.0
    for i in range(len(path) - 1):
        ax, ay = (path[i][0] - lon) * k * 111320, (path[i][1] - lat) * 110574
        bx, by = (path[i + 1][0] - lon) * k * 111320, (path[i + 1][1] - lat) * 110574
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        t = max(0.0, min(1.0, -(ax * dx + ay * dy) / L)) if L else 0.0
        d = math.hypot(ax + t * dx, ay + t * dy)
        if d < best_d:
            best_d, best_s = d, path[i][2] + t * (path[i + 1][2] - path[i][2])
    return best_d, best_s


def apply_factors(base: dict, live, wx: dict | None = None) -> dict:
    """Attach live factors to a copy of each route: what lies on it, the crude extra minutes, and re-rank by adjusted time."""
    import copy
    items, problems = live
    routes = copy.deepcopy(base["routes"])
    for ri, rt in enumerate(routes):
        P = rt["path"]
        lo, la = [p[0] for p in P], [p[1] for p in P]
        pad = 0.003
        box = (min(lo) - pad, min(la) - pad, max(lo) + pad, max(la) + pad)
        speed = rt["lengthM"] / rt["durationS"] if rt["durationS"] else 20.0
        facs, total = [], 0.0
        for it in items:
            if not (box[0] <= it["lon"] <= box[2] and box[1] <= it["lat"] <= box[3]):
                continue
            off, at = _along(P, it["lat"], it["lon"])
            if off > NEAR_M:
                continue
            f = max(0.05, min(1.0, it["simFactor"]))
            delay = (STRETCH_M / speed) * (1.0 / f - 1.0) if (f < 1.0 and it["verified"]) else 0.0
            total += delay
            facs.append({k: it[k] for k in ("source", "kind_th", "emoji", "title", "verified", "id", "lat", "lon")} | {"atM": round(at), "offRouteM": round(off), "simFactor": it["simFactor"], "delayS": round(delay)} | {k: it[k] for k in ("icon", "ageS") if it.get(k) is not None})
        rt["weather"] = []
        if wx:
            rows = wx["routes"][ri]
            for k, w in enumerate(rows):
                a = rows[k - 1]["atM"] + (w["atM"] - rows[k - 1]["atM"]) / 2 if k else 0.0         # this sample stands for the road around it
                b = w["atM"] + (rows[k + 1]["atM"] - w["atM"]) / 2 if k + 1 < len(rows) else rt["lengthM"]
                delay = (b - a) / speed * w["loss"] if w.get("known") else 0.0
                total += delay
                rt["weather"].append({"atM": w["atM"], "lat": w["lat"], "lon": w["lon"], "known": w.get("known", False), "label_th": w.get("label_th"),
                                      "emoji": w.get("emoji"), "lossPct": round(w.get("loss", 0) * 100), "delayS": round(delay), "etaTs": w.get("etaTs"),
                                      "precipMm": w.get("precipMm"), "visibilityM": w.get("visibilityM"), "gustKmh": w.get("gustKmh")})
                if w.get("known") and w["loss"] > 0:
                    facs.append({"source": "weather", "kind_th": w["label_th"], "emoji": w["emoji"],
                                 "title": f"ช้าลงประมาณ {round(w['loss'] * 100)}% ช่วง กม.{a / 1000:.0f}–{b / 1000:.0f}",
                                 "verified": True, "id": f"wx{k}", "lat": w["lat"], "lon": w["lon"], "atM": round(w["atM"]), "offRouteM": 0,
                                 "simFactor": 1 - w["loss"], "delayS": round(delay)})
        facs.sort(key=lambda x: x["atM"])
        rt["factors"] = facs
        rt["delayS"] = round(total)
        rt["passesIncident"] = any(x["delayS"] > 0 for x in facs)
        if total:
            rt["durationWithIncidentS"] = round(rt["durationS"] + total, 1)
    routes.sort(key=lambda r: r.get("durationWithIncidentS", r["durationS"]))
    for i, rt in enumerate(routes):
        rt["label_th"] = ("เส้นทางแนะนำ" if i == 0 else f"เส้นทางทางเลือก {i}") + (" (คิดเหตุสดแล้ว)" if any(r.get("delayS") for r in routes) else "")
        rt["kind"] = "fastest" if i == 0 else "alternative"
    notes = list(base["notes"][:2]) + [
        f"ปัจจัยที่นำมาคิด: เหตุสดจาก iTIC ทั่วประเทศ + รายงานผู้ใช้ ที่อยู่ห่างเส้นทางไม่เกิน {int(NEAR_M)} ม. · เวลาที่เพิ่มเป็นค่าประมาณหยาบ: สมมติถนนช่วงกระทบยาว {int(STRETCH_M)} ม. ช้าลง 1/ความจุที่เหลือ เท่า (ไม่ใช่ผลจำลองคิว) · รายงานผู้ใช้ที่ยังไม่มีคนยืนยันแสดงเตือนแต่ไม่บวกเวลา",
        "สภาพอากาศ: พยากรณ์ Open-Meteo ณ เวลาที่คาดว่าจะถึงแต่ละช่วง (พิกัดตัวอย่างบนเส้นทางถูกส่งไป api.open-meteo.com) · % ช้าลงที่ใช้เป็นสมมติฐานหยาบ ไม่ได้ปรับเทียบกับข้อมูลจริงของไทย",
        "ปัจจัยที่ยังไม่ได้คิด: รถติดตามชั่วโมงเร่งด่วน, ด่านตรวจ/ทางปิดที่ไม่มีในฟีด, เวลาพัก/เติมน้ำมัน"] + [f"ดึงข้อมูลไม่ได้ — {p}" for p in problems]
    return {"routes": routes, "notes": notes, "attribution": base["attribution"] + " · เหตุสด: iTIC Foundation / Longdo (CC-BY 4.0) · Weather: Open-Meteo.com (CC-BY 4.0)"}


WHATIF_FACTORS = {"minor": 0.7, "moderate": 0.4, "severe": 0.15}      # ASSUMPTION: remaining capacity per severity, same family as crowd report types


def whatif(routes: list, lat: float, lon: float, severity: str) -> dict:
    """'If an incident happened here': extra seconds per route (only routes passing within NEAR_M of the point) and whether the ranking would flip."""
    f = WHATIF_FACTORS.get(severity)
    if f is None:
        raise ModelError("SCENARIO_INVALID", f"severity must be one of {sorted(WHATIF_FACTORS)}")
    if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ModelError("SCENARIO_INVALID", "lat/lon required")
    if not isinstance(routes, list) or not 1 <= len(routes) <= 6:
        raise ModelError("SCENARIO_INVALID", "routes: 1-6 items")
    out = []
    for i, r in enumerate(routes):
        try:
            path, length, base = r["path"], float(r["lengthM"]), float(r.get("durationWithIncidentS") or r["durationS"])
        except (KeyError, TypeError, ValueError):
            raise ModelError("SCENARIO_INVALID", "each route needs path, lengthM, durationS")
        if not isinstance(path, list) or len(path) < 2:
            raise ModelError("SCENARIO_INVALID", "route path too short")
        off, at = _along(path, lat, lon)
        speed = length / float(r["durationS"]) if r.get("durationS") else 20.0
        on = off <= NEAR_M
        add = (STRETCH_M / speed) * (1.0 / f - 1.0) if on else 0.0
        out.append({"index": i, "onRoute": on, "addS": round(add), "atM": round(at) if on else None, "newS": round(base + add)})
    best_before = min(range(len(out)), key=lambda k: float(routes[k].get("durationWithIncidentS") or routes[k]["durationS"]))
    best_after = min(range(len(out)), key=lambda k: out[k]["newS"])
    return {"severity": severity, "factor": f, "routes": out, "bestBefore": best_before, "bestAfter": best_after, "flips": best_before != best_after,
            "note_th": f"ค่าประมาณหยาบ: สมมติถนนช่วงกระทบยาว {int(STRETCH_M)} ม. ช้าลงตามความจุที่เหลือ {int(f * 100)}% ไม่ได้ปรับเทียบกับเหตุจริง"}
