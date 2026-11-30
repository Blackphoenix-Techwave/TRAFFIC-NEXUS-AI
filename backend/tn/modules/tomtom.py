"""TomTom module: LIVE traffic reference (Flow Segment Data + Incident Details v5). Stdlib only. Needs the USER's own API key.

Key: environment variable TN_TOMTOM_KEY, read at request time. It is never written to disk, logged, returned to the browser or put in an error message.

Licence rules this module is built around (TomTom Portal T&C, https://docs.tomtom.com/legal/terms-and-conditions, read 2026-11):
  * 11.4  Results may not be cached or stored except in a client, only while the response's Cache-Control allows it. Flow Segment Data answers
          `max-age=0`, so NOTHING is cached here: every call goes to TomTom and results live only in the HTTP response to the caller.
  * 11.6.1 no derived database / derivative product -> results are shown beside our own numbers, never merged into scenarios, calibration,
          reports or downloads (the web UI keeps them out of the report on purpose).
  * 20.2.3 do not combine with open-source/other data so that it becomes subject to a copyleft licence (OSM is ODbL): TomTom values are NOT joined to
          OSM edges or stored with them; callers get a separate list keyed by the coordinates they asked about.
  * 17.3  logos/marks only with TomTom's approval -> text attribution only.
The free allowance is 2,500 non-tile requests/day shared by all TomTom services (pricing page). A local counter stops at DAILY_CAP (below that) so one
click cannot burn the quota; it resets on restart or at 00:00 UTC, and TomTom's own HTTP 429 is reported as-is.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from ..schema import ModelError
from .osm import USER_AGENT

BASE = "https://api.tomtom.com"
ENV = "TN_TOMTOM_KEY"
ATTRIBUTION = "Traffic data © TomTom (ข้อมูลสดอ้างอิง ไม่ได้ถูกเก็บถาวรหรือรวมเข้าโมเดล)"
DAILY_CAP = 2000
MAX_POINTS = 12
MAX_BBOX_DEG = 0.5
ZOOM = 12
CATEGORY_TH = {0: "ไม่ทราบ", 1: "อุบัติเหตุ", 2: "หมอก", 3: "สภาพอันตราย", 4: "ฝนตก", 5: "น้ำแข็ง", 6: "รถติด", 7: "ปิดเลน", 8: "ปิดถนน", 9: "ซ่อมถนน",
               10: "ลมแรง", 11: "น้ำท่วม", 14: "รถเสีย"}
MAGNITUDE_TH = {0: "ไม่ทราบ", 1: "เล็กน้อย", 2: "ปานกลาง", 3: "มาก", 4: "ไม่กำหนด (เช่น ปิดถนน)"}
_lock = threading.Lock()
_quota = {"day": None, "used": 0}


def _key() -> str:
    k = (os.environ.get(ENV) or "").strip().strip("'\"").strip()          # tolerate a key exported with its quotes still attached
    if not k:
        raise ModelError("NOT_CONFIGURED", f"ยังไม่ได้ตั้งค่า TomTom API key — เปิดเซิร์ฟเวอร์ด้วยตัวแปร {ENV} (ดู README หัวข้อ TomTom)")
    return k


def status() -> dict:
    with _lock:
        _roll()
        used = _quota["used"]
    return {"configured": bool(os.environ.get(ENV, "").strip()), "usedToday": used, "tilesToday": _tile_quota["used"], "dailyCap": DAILY_CAP, "attribution": ATTRIBUTION,
            "note": "ตัวนับอยู่ในหน่วยความจำของเซิร์ฟเวอร์นี้ (รีเซ็ตเมื่อรีสตาร์ตหรือเที่ยงคืน UTC) — โควตาจริงของ TomTom คือ 2,500 คำขอ/วัน รวมทุกบริการ"}


def _roll():
    day = time.strftime("%Y-%m-%d", time.gmtime())
    if _quota["day"] != day:
        _quota["day"], _quota["used"] = day, 0


def _spend(n: int):
    with _lock:
        _roll()
        if _quota["used"] + n > DAILY_CAP:
            raise ModelError("RATE_LIMITED", f"ใช้โควตา TomTom วันนี้ไปแล้ว {_quota['used']} จากเพดานที่ตั้งไว้ {DAILY_CAP} คำขอ (โควตาฟรีจริง 2,500/วัน) — รอพรุ่งนี้ (UTC)")
        _quota["used"] += n


def _clean(msg: str, key: str) -> str:
    return str(msg).replace(key, "***")


def _get(path: str, params: dict, key: str, timeout=15):
    q = urllib.parse.urlencode(dict(params, key=key), safe=",{}[]:")
    req = urllib.request.Request(f"{BASE}{path}?{q}", headers={"User-Agent": USER_AGENT, "Accept": "application/json", "Accept-Encoding": "identity"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read(2_000_000))


def _http_error(ex: urllib.error.HTTPError, key: str) -> ModelError:
    if ex.code == 429:
        return ModelError("RATE_LIMITED", "TomTom ตอบ 429 (ส่งคำขอมากเกินไปหรือโควตาหมด)")
    if ex.code in (401, 403):
        return ModelError("UPSTREAM_ERROR", f"TomTom ปฏิเสธ key (HTTP {ex.code}) — ตรวจว่า key ถูกต้อง เปิดใช้ Traffic API และไม่ถูกจำกัดโดเมน/IP ผิดที่")
    return ModelError("UPSTREAM_ERROR", f"TomTom ตอบ HTTP {ex.code}")


# ---------------- flow ----------------
def parse_flow(d: dict) -> dict:
    f = d.get("flowSegmentData") if isinstance(d, dict) else None
    if not isinstance(f, dict):
        raise ValueError("no flowSegmentData")
    cur, free = f.get("currentSpeed"), f.get("freeFlowSpeed")
    ratio = round(cur / free, 3) if isinstance(cur, (int, float)) and isinstance(free, (int, float)) and free > 0 else None
    return {"frc": f.get("frc"), "currentSpeedKmh": cur, "freeFlowSpeedKmh": free, "currentTravelTimeS": f.get("currentTravelTime"),
            "freeFlowTravelTimeS": f.get("freeFlowTravelTime"), "confidence": f.get("confidence"), "roadClosure": bool(f.get("roadClosure")), "speedRatio": ratio}


def flow(points) -> dict:
    """Current vs free-flow speed of the road segment nearest to each point. One request per point, nothing cached or stored."""
    if not isinstance(points, list) or not 1 <= len(points) <= MAX_POINTS:
        raise ModelError("SCENARIO_INVALID", f"points must be a list of 1..{MAX_POINTS} {{lat, lon}}")
    pts = []
    for p in points:
        try:
            la, lo = float(p["lat"]), float(p["lon"])
        except (TypeError, ValueError, KeyError):
            raise ModelError("SCENARIO_INVALID", "each point needs numeric lat and lon")
        if not (-90 <= la <= 90 and -180 <= lo <= 180):
            raise ModelError("SCENARIO_INVALID", "point out of range")
        pts.append((la, lo))
    key = _key()
    _spend(len(pts))

    def one(p):
        try:
            d = _get(f"/traffic/services/4/flowSegmentData/absolute/{ZOOM}/json", {"point": f"{p[0]:.6f},{p[1]:.6f}", "unit": "KMPH"}, key)
            return dict(parse_flow(d), lat=p[0], lon=p[1])
        except urllib.error.HTTPError as ex:
            if ex.code == 400:
                return {"lat": p[0], "lon": p[1], "error": "ไม่พบถนนที่ TomTom มีข้อมูลใกล้จุดนี้"}
            if ex.code in (429, 401, 403):
                raise _http_error(ex, key)
            return {"lat": p[0], "lon": p[1], "error": f"HTTP {ex.code}"}
        except (urllib.error.URLError, TimeoutError, ValueError, OSError, json.JSONDecodeError) as ex:
            return {"lat": p[0], "lon": p[1], "error": _clean(type(ex).__name__, key)}

    with ThreadPoolExecutor(max_workers=4) as ex:
        rows = list(ex.map(one, pts))
    return {"fetchedAt": time.time(), "source": "TomTom Traffic Flow Segment Data v4", "points": rows, "attribution": ATTRIBUTION}


MIN_RATIO = 0.15       # a single reading never implies more than ~6.7x slower
ALONG_POINTS = 10


def along(path, length_m, duration_s, n: int = ALONG_POINTS) -> dict:
    """Live check of ONE route: n evenly spaced sample points -> TomTom current/free-flow speed -> rough live travel-time estimate.

    estimate = sum over n equal stretches of stretch / (route free-flow speed x speed ratio at that sample). A sample TomTom cannot answer counts as
    free-flow and is reported in `unknownPoints`. Rough by construction (n samples, nearest road may be a parallel street). Display-only: the caller
    must not feed it into rankings, calibration, reports or stored data (licence 11.4 / 11.6.1).
    """
    try:
        pts = [(float(q[0]), float(q[1]), float(q[2])) for q in path]
        length_m, duration_s = float(length_m), float(duration_s)
    except (TypeError, ValueError, IndexError):
        raise ModelError("SCENARIO_INVALID", "path must be [[lon, lat, cumDistM, ...], ...] and lengthM / durationS numbers")
    if len(pts) < 2 or length_m <= 0 or duration_s <= 0 or not isinstance(n, int) or not 3 <= n <= MAX_POINTS:
        raise ModelError("SCENARIO_INVALID", f"need >=2 path points, positive lengthM/durationS and 3 <= n <= {MAX_POINTS}")
    samples, k = [], 0
    for i in range(n):
        tgt = length_m * (i + 0.5) / n
        while k < len(pts) - 1 and pts[k][2] < tgt:
            k += 1
        samples.append({"lat": pts[k][1], "lon": pts[k][0]})
    res = flow(samples)
    vfree, seg, t, unknown, ratios = length_m / duration_s, length_m / n, 0.0, 0, []
    for p in res["points"]:
        r = p.get("speedRatio") if "error" not in p else None
        if r is None or r <= 0:
            unknown += 1
            r = 1.0
        ratios.append(round(r, 2))
        t += seg / (vfree * max(r, MIN_RATIO))
    return {"fetchedAt": res["fetchedAt"], "source": res["source"], "points": res["points"], "ratios": ratios, "unknownPoints": unknown, "samples": n,
            "freeFlowS": round(duration_s), "estimateS": round(t), "attribution": ATTRIBUTION}


# ---------------- incidents ----------------
FIELDS = "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,iconCategory},startTime,endTime,from,to,length,delay,roadNumbers}}}"


def _first_coord(g):
    c = (g or {}).get("coordinates")
    while isinstance(c, list) and c and isinstance(c[0], list):
        c = c[len(c) // 2] if isinstance(c[0][0], list) else c[0]
    return c if isinstance(c, list) and len(c) >= 2 and all(isinstance(v, (int, float)) for v in c[:2]) else None


def parse_incidents(d: dict) -> list:
    out = []
    for it in (d.get("incidents") if isinstance(d, dict) else None) or []:
        pr, pos = it.get("properties") or {}, _first_coord(it.get("geometry"))
        if not pos:
            continue
        cat = pr.get("iconCategory") if isinstance(pr.get("iconCategory"), int) else 0
        mag = pr.get("magnitudeOfDelay") if isinstance(pr.get("magnitudeOfDelay"), int) else 0
        ev = [e.get("description") for e in (pr.get("events") or []) if isinstance(e, dict) and e.get("description")]
        out.append({"id": pr.get("id"), "lon": pos[0], "lat": pos[1], "category": cat, "category_th": CATEGORY_TH.get(cat, "อื่น ๆ"),
                    "magnitude": mag, "magnitude_th": MAGNITUDE_TH.get(mag, "ไม่ทราบ"), "delayS": pr.get("delay"), "lengthM": pr.get("length"),
                    "from": pr.get("from"), "to": pr.get("to"), "roads": pr.get("roadNumbers") or [], "description": "; ".join(ev)[:300],
                    "startTime": pr.get("startTime"), "endTime": pr.get("endTime")})
    return out


def incidents(bbox) -> dict:
    """Current incidents in bbox [south, west, north, east] (<= 0.5 deg per side). One request, nothing cached or stored."""
    try:
        s, w, n, e = (float(x) for x in bbox)
    except (TypeError, ValueError):
        raise ModelError("SCENARIO_INVALID", "bbox must be [south, west, north, east] numbers")
    if not (-90 <= s < n <= 90 and -180 <= w < e <= 180) or n - s > MAX_BBOX_DEG or e - w > MAX_BBOX_DEG:
        raise ModelError("SCENARIO_INVALID", f"bbox out of range or larger than {MAX_BBOX_DEG} deg per side (zoom in)")
    key = _key()
    _spend(1)
    try:
        d = _get("/traffic/services/5/incidentDetails", {"bbox": f"{w:.6f},{s:.6f},{e:.6f},{n:.6f}", "fields": FIELDS, "language": "en-GB", "timeValidityFilter": "present"}, key)
    except urllib.error.HTTPError as ex:
        raise _http_error(ex, key)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as ex:
        raise ModelError("UPSTREAM_ERROR", "เชื่อมต่อ TomTom ไม่สำเร็จ: " + _clean(type(ex).__name__, key))
    rows = parse_incidents(d)
    return {"fetchedAt": time.time(), "source": "TomTom Traffic Incident Details v5", "incidents": rows[:300], "truncated": max(0, len(rows) - 300), "attribution": ATTRIBUTION}


# ---------------- flow tiles (map overlay, display only) ----------------
TILE_CAP = 20000          # tile requests per day counted here (TomTom's own free tile allowance is larger; this is a safety net)
_tile_quota = {"day": None, "used": 0}


def flow_tile(z, x, y) -> bytes:
    """One raster traffic-flow tile, passed straight through to the browser: never written to disk or memory (TomTom terms: no caching/storing)."""
    try:
        z, x, y = int(z), int(x), int(y)
    except (TypeError, ValueError):
        raise ModelError("SCENARIO_INVALID", "tile z/x/y must be integers")
    if not (6 <= z <= 18) or not (0 <= x < 2 ** z) or not (0 <= y < 2 ** z):
        raise ModelError("SCENARIO_INVALID", "tile out of range")
    key = _key()
    with _lock:
        day = time.strftime("%Y-%m-%d", time.gmtime())
        if _tile_quota["day"] != day:
            _tile_quota["day"], _tile_quota["used"] = day, 0
        if _tile_quota["used"] >= TILE_CAP:
            raise ModelError("RATE_LIMITED", f"ใช้โควตาแผนที่ความหนาแน่นวันนี้ครบ {TILE_CAP} ไทล์แล้ว")
        _tile_quota["used"] += 1
    req = urllib.request.Request(f"{BASE}/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key={urllib.parse.quote(key)}",
                                 headers={"User-Agent": USER_AGENT, "Accept": "image/png", "Accept-Encoding": "identity"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read(1_000_000)
    except urllib.error.HTTPError as ex:
        raise _http_error(ex, key)
    except (urllib.error.URLError, TimeoutError, OSError) as ex:
        raise ModelError("UPSTREAM_ERROR", _clean(f"TomTom tile: {ex}", key))
    if not body.startswith(b"\x89PNG"):
        raise ModelError("UPSTREAM_ERROR", "TomTom tile: not a PNG")
    return body
