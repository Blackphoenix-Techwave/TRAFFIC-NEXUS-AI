"""OSM module: real OpenStreetMap roads (Overpass API) -> GeoJSON for the maps module. Stdlib only.

Data (c) OpenStreetMap contributors, ODbL 1.0 -- https://www.openstreetmap.org/copyright. Keep the attribution with any output.
OSM has geometry and some tags, NOT capacity. Missing speed/capacity is an error unless the caller opts in to
`assume.generic=True`, in which case a per-road-class table is applied and every use is listed in `assumptions`
as "GENERIC ASSUMPTION" (planning placeholders, not calibrated for the location).
Fetching is explicit (never automatic): bbox capped, identifying User-Agent, results cached in memory.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from ..schema import ModelError

ATTRIBUTION = "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)"
ENDPOINT = "https://overpass-api.de/api/interpreter"
USER_AGENT = "traffic-nexus-model/1.0 (research prototype; explicit user-triggered queries)"
MAX_SIDE_DEG = 0.05
DRIVABLE = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
            "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link")
# highway -> (speed km/h, capacity veh/h/lane). Placeholders, not measurements.
GENERIC = {"motorway": (80, 1800), "trunk": (60, 1800), "primary": (50, 1600), "secondary": (40, 1400), "tertiary": (40, 1200),
           "unclassified": (30, 900), "residential": (30, 800), "living_street": (20, 500),
           "motorway_link": (50, 1500), "trunk_link": (40, 1400), "primary_link": (40, 1300), "secondary_link": (30, 1200), "tertiary_link": (30, 1000)}
_cache: dict[tuple, tuple[float, dict]] = {}
CACHE_SECONDS = 3600


def _bbox(b):
    try:
        s, w, n, e = (float(x) for x in b)
    except (TypeError, ValueError):
        raise ModelError("SCENARIO_INVALID", "bbox must be [south, west, north, east] numbers")
    if not (-90 <= s < n <= 90 and -180 <= w < e <= 180):
        raise ModelError("SCENARIO_INVALID", "bbox out of range or south>=north / west>=east")
    if n - s > MAX_SIDE_DEG or e - w > MAX_SIDE_DEG:
        raise ModelError("SCENARIO_INVALID", f"bbox too large: each side must be <= {MAX_SIDE_DEG} deg (~5 km)")
    return s, w, n, e


ENDPOINTS = (ENDPOINT, "https://lz4.overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter")
CACHE_DIR = os.environ.get("TN_OSM_CACHE") or os.path.join(os.path.dirname(__file__), "..", "..", "..", "data", "osm-cache")
FRESH_SECONDS = 24 * 3600
BUNDLED = {(13.754, 100.521, 13.77, 100.54): os.path.join(os.path.dirname(__file__), "..", "web", "samples", "overpass-rama6.json")}
BUDGET_S = 120


def configure_cache(path: str):
    global CACHE_DIR
    CACHE_DIR = path
    _cache.clear()


def _cache_file(key):
    return os.path.join(os.path.abspath(CACHE_DIR), "_".join(f"{x:.5f}" for x in key) + ".json")


def _disk_read(key):
    try:
        with open(_cache_file(key), encoding="utf8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return None


def _disk_write(key, data):
    try:
        os.makedirs(os.path.abspath(CACHE_DIR), exist_ok=True)
        tmp = _cache_file(key) + ".tmp"
        with open(tmp, "w", encoding="utf8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, _cache_file(key))
    except OSError:
        pass                                   # a cache that cannot be written must never break a request


def _request(endpoint, q, timeout):
    req = urllib.request.Request(endpoint, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read(20_000_000))


def _tag(data, source, fetched_at, endpoint=None):
    data["_tn"] = {"source": source, "fetchedAt": fetched_at, "endpoint": endpoint}
    return data


OSM_API = "https://api.openstreetmap.org/api/0.6/map"
PARALLEL_BUDGET_S = 25


def _osm_api_xml(s, w, n, e, timeout=60):
    """Raw XML from the main OpenStreetMap API (a different service from Overpass). Allowed for small, user-triggered boxes only."""
    req = urllib.request.Request(f"{OSM_API}?bbox={w},{s},{e},{n}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(60_000_000)


def _is_road(tags):
    return tags.get("highway") in DRIVABLE


def _is_building(tags):
    return "building" in tags


def _xml_to_overpass(xml: bytes, want=None) -> dict:
    """OSM API XML -> the same shape as Overpass `out geom` (ways with tags + geometry). Default filter: drivable highways only."""
    want = want or _is_road
    import xml.etree.ElementTree as ET
    head = xml[:2000].lower()
    if b"<!doctype" in head or b"<!entity" in xml[:20000].lower():
        raise ValueError("DTD/entities are not accepted")
    root = ET.fromstring(xml)
    nodes = {nd.get("id"): (float(nd.get("lat")), float(nd.get("lon"))) for nd in root.iter("node") if nd.get("lat") and nd.get("lon")}
    els = []
    for way in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
        if not want(tags):
            continue
        geom = [({"lat": nodes[r.get("ref")][0], "lon": nodes[r.get("ref")][1]} if r.get("ref") in nodes else None) for r in way.findall("nd")]
        if sum(1 for g in geom if g) >= 2:
            els.append({"type": "way", "id": int(way.get("id")), "tags": tags, "geometry": geom})
    return {"elements": els}


def _from_osm_api(key, want=None):
    """Fallback when every Overpass mirror fails. A 400 means >50 000 nodes: split into quadrants and merge."""
    s, w, n, e = key
    try:
        return _xml_to_overpass(_osm_api_xml(s, w, n, e), want)
    except urllib.error.HTTPError as ex:
        if ex.code != 400 or n - s < 0.004:
            raise
    ms, mw = (s + n) / 2, (w + e) / 2
    seen, els = set(), []
    for q in ((s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)):
        for el in _xml_to_overpass(_osm_api_xml(*q), want)["elements"]:
            if el["id"] not in seen:
                seen.add(el["id"]); els.append(el)
    return {"elements": els}


def fetch(bbox, timeout=45) -> dict:
    """Drivable ways in bbox. Order: memory -> fresh disk cache -> Overpass mirrors (all asked at once, first good answer wins) ->
    the main OSM API -> stale disk cache -> bundled sample (default area only). Never silent: `_tn.source` says where the data came from.
    """
    from concurrent.futures import ThreadPoolExecutor, as_completed
    key = tuple(round(x, 5) for x in _bbox(bbox))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    disk = _disk_read(key)
    if disk and time.time() - disk.get("_tn", {}).get("fetchedAt", 0) < FRESH_SECONDS:
        _cache[key] = (time.time(), disk)
        return disk
    s, w, n, e = key
    q = f'[out:json][timeout:30];way["highway"~"^({"|".join(DRIVABLE)})$"]({s},{w},{n},{e});out geom({s},{w},{n},{e});'
    failures = []

    def one(ep):
        host = urllib.parse.urlparse(ep).hostname
        try:
            data = _request(ep, q, timeout)
            if not isinstance(data, dict) or "elements" not in data:
                raise ValueError("unexpected response")
            return host, data, None
        except urllib.error.HTTPError as ex:
            return host, None, f"{host}: HTTP {ex.code}"
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError, OSError) as ex:
            return host, None, f"{host}: {type(ex).__name__}"

    ex = ThreadPoolExecutor(max_workers=len(ENDPOINTS))
    futs = [ex.submit(one, ep) for ep in ENDPOINTS]
    try:
        for f in as_completed(futs, timeout=PARALLEL_BUDGET_S):
            host, data, err = f.result()
            if data is not None:
                data = _tag(data, "network", time.time(), host)
                _cache[key] = (time.time(), data); _disk_write(key, data)
                return data
            failures.append(err)
    except Exception:                                             # as_completed timed out: remaining mirrors are too slow to wait for
        failures.append("remaining mirrors: timed out")
    finally:
        ex.shutdown(wait=False, cancel_futures=True)
    try:
        data = _tag(_from_osm_api(key), "osm-api", time.time(), "api.openstreetmap.org")
        _cache[key] = (time.time(), data); _disk_write(key, data)
        return data
    except urllib.error.HTTPError as ex2:
        failures.append(f"api.openstreetmap.org: HTTP {ex2.code}")
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as ex2:
        failures.append(f"api.openstreetmap.org: {type(ex2).__name__}")
    except Exception as ex2:                                      # malformed XML etc.
        failures.append(f"api.openstreetmap.org: {type(ex2).__name__}")
    if disk:                                                     # stale copy of exactly this area
        _cache[key] = (time.time(), disk)
        return _tag(disk, "stale-cache", disk.get("_tn", {}).get("fetchedAt", 0), "disk")
    if key in BUNDLED and os.path.exists(BUNDLED[key]):
        with open(BUNDLED[key], encoding="utf8") as f:
            return _tag(json.load(f), "bundled-sample", 0, "package")
    raise ModelError("UPSTREAM_ERROR", "ดึงข้อมูลถนนจาก OpenStreetMap ไม่สำเร็จทุกช่องทาง: " + "; ".join(failures) + " — บริการฟรีนี้มักช้า/ถูกจำกัดช่วงที่คนใช้เยอะ ลองใหม่ในอีกสักครู่ หรือลดขนาดพื้นที่")


def _speed(tag):
    if not tag:
        return None
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(mph|km/h)?\s*", str(tag))
    if not m:
        return None
    v = float(m.group(1))
    return v * 1.609344 if m.group(2) == "mph" else v


def to_geojson(overpass: dict, assume: dict | None = None) -> dict:
    """Overpass JSON -> {"geojson", "assumptions", "attribution", "stats"}. `assume`: {"generic": bool, "softAvoid": [highway,...]}."""
    assume = assume or {}
    generic = bool(assume.get("generic"))
    soft = set(assume.get("softAvoid") or [])
    feats, used, skipped = [], {}, 0
    for el in overpass.get("elements", []):
        tags = el.get("tags") or {}
        geom = el.get("geometry") or []
        hw = tags.get("highway")
        if el.get("type") != "way" or hw not in DRIVABLE or len(geom) < 2:
            skipped += 1; continue
        # `out geom(bbox)` returns null for nodes outside the box: keep only runs of consecutive in-box points
        runs, cur = [], []
        for pt in geom:
            if pt:
                cur.append([pt["lon"], pt["lat"]])
            else:
                runs.append(cur); cur = []
        runs.append(cur)
        runs = [r for r in runs if len(r) >= 2]
        if not runs:
            skipped += 1; continue
        if tags.get("access") in ("no", "private") and tags.get("motor_vehicle") not in ("yes", "designated", "permissive"):
            skipped += 1; continue
        ow = str(tags.get("oneway", "")).lower()
        oneway = ow in ("yes", "true", "1", "-1") or tags.get("junction") == "roundabout" or hw in ("motorway", "motorway_link") and ow != "no"
        props = {"id": f"w{el['id']}", "osmWayId": el["id"], "highway": hw, "oneway": oneway}
        if tags.get("name"):
            props["name"] = tags["name"]
        lanes = None
        if str(tags.get("lanes", "")).isdigit() and int(tags["lanes"]) >= 1:
            lanes = int(tags["lanes"])
            if oneway is False and lanes >= 2:
                lanes = max(1, lanes // 2)          # OSM counts both directions on two-way roads
        sp = _speed(tags.get("maxspeed"))
        if sp:
            props["speedKmh"] = sp
        if hw in soft:
            props["restriction"] = "soft_avoid"
        if generic:
            gsp, gcap = GENERIC[hw]
            if not sp:
                props["speedKmh"] = gsp; used[f"speed {hw}={gsp} km/h"] = used.get(f"speed {hw}={gsp} km/h", 0) + 1
            if not lanes:
                lanes = 1; used["lanes missing=1"] = used.get("lanes missing=1", 0) + 1
            props["capacityVehiclesPerHour"] = lanes * gcap
            used[f"capacity {hw}={gcap} veh/h/lane"] = used.get(f"capacity {hw}={gcap} veh/h/lane", 0) + 1
        if lanes:
            props["lanes"] = lanes
        for k, coords in enumerate(runs):
            if ow == "-1":
                coords = coords[::-1]
            pk = dict(props, id=props["id"] if len(runs) == 1 else f"{props['id']}.{k + 1}")
            feats.append({"type": "Feature", "properties": pk, "geometry": {"type": "LineString", "coordinates": coords}})
    if not feats:
        raise ModelError("SCENARIO_INVALID", "no drivable ways in this area")
    notes = [f"GENERIC ASSUMPTION (not calibrated, not measured): {k} -- used on {n} way(s)" for k, n in sorted(used.items())]
    if soft:
        notes.append(f"soft_avoid (neighbourhood) assigned by highway tag: {sorted(soft)} -- a modelling choice, not an OSM fact")
    tn = overpass.get("_tn") or {}
    if tn.get("source") == "osm-api":
        notes.insert(0, "ข้อมูลถนนดึงจาก API หลักของ OpenStreetMap เพราะเซิร์ฟเวอร์ Overpass ใช้งานไม่ได้ในขณะนี้ (ข้อมูลชุดเดียวกัน)")
    if tn.get("source") in ("stale-cache", "bundled-sample"):
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(tn["fetchedAt"])) if tn.get("fetchedAt") else "ไม่ทราบวันที่"
        notes.insert(0, f"ข้อมูลถนนมาจาก{'แคชเก่า' if tn['source'] == 'stale-cache' else 'ตัวอย่างที่แถมมากับโปรแกรม'} (ดึงเมื่อ {when}) เพราะ Overpass ใช้งานไม่ได้ในขณะนี้ — ถนนอาจไม่ตรงปัจจุบัน")
    return {"source": tn.get("source", "unknown"), "geojson": {"type": "FeatureCollection", "features": feats}, "assumptions": notes, "attribution": ATTRIBUTION,
            "stats": {"ways": len(feats), "skipped": skipped, "withMaxspeed": sum(1 for f in feats if "speedKmh" in f["properties"] and not generic)}}


# ---------------- buildings (for the 3D view) ----------------
MAX_BUILDINGS = 4000
LEVEL_M = 3.2
DEFAULT_LEVELS = 3        # ASSUMPTION used when OSM has neither `height` nor `building:levels` (very common in Thailand)


def _height_m(tags):
    """(metres, source) from OSM tags. source: 'height' | 'levels' | 'assumed'. Never silently invented."""
    h = (tags.get("height") or "").replace("m", "").replace(",", ".").strip()
    try:
        v = float(h)
        if 1 <= v <= 500:
            return v, "height"
    except ValueError:
        pass
    try:
        lv = float(tags.get("building:levels") or "")
        if 1 <= lv <= 150:
            return lv * LEVEL_M, "levels"
    except ValueError:
        pass
    return DEFAULT_LEVELS * LEVEL_M, "assumed"


def parse_buildings(overpass: dict) -> dict:
    """Overpass `out geom` ways tagged building=* -> compact footprints. Open or tiny rings are skipped and counted."""
    out, skipped, src = [], 0, {"height": 0, "levels": 0, "assumed": 0}
    for el in overpass.get("elements", []):
        tags = el.get("tags") or {}
        if el.get("type") != "way" or "building" not in tags or tags.get("building") == "no":
            continue
        ring = [[round(g["lon"], 6), round(g["lat"], 6)] for g in (el.get("geometry") or []) if g]
        if len(ring) >= 4 and ring[0] == ring[-1]:
            ring.pop()
        if len(ring) < 3:
            skipped += 1
            continue
        h, how = _height_m(tags)
        src[how] += 1
        out.append({"id": el.get("id"), "ring": ring, "h": round(h, 1), "hSrc": how, **({"name": tags["name"]} if tags.get("name") else {})})
    truncated = max(0, len(out) - MAX_BUILDINGS)
    return {"buildings": out[:MAX_BUILDINGS], "truncated": truncated, "skipped": skipped, "heightSources": src}


def buildings(bbox, timeout=45) -> dict:
    """Building footprints in bbox (Overpass mirrors only; cached in memory and on disk). Heights come from OSM tags where present;
    otherwise an assumed 3 storeys is used and reported in `heightSources`. Errors are explicit; no sample fallback."""
    from concurrent.futures import ThreadPoolExecutor, as_completed
    key = tuple(round(x, 5) for x in _bbox(bbox))
    ckey = ("b",) + key
    hit = _cache.get(ckey)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    dkey = key + (9.0,)                                           # separate disk file from the roads of the same box
    disk = _disk_read(dkey)
    if disk and time.time() - disk.get("fetchedAt", 0) < FRESH_SECONDS:
        _cache[ckey] = (time.time(), disk)
        return disk
    s, w, n, e = key
    q = f'[out:json][timeout:30];way["building"]({s},{w},{n},{e});out geom({s},{w},{n},{e});'
    failures = []

    def one(ep):
        host = urllib.parse.urlparse(ep).hostname
        try:
            data = _request(ep, q, timeout)
            if not isinstance(data, dict) or "elements" not in data:
                raise ValueError("unexpected response")
            return host, data, None
        except urllib.error.HTTPError as ex:
            return host, None, f"{host}: HTTP {ex.code}"
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError, OSError) as ex:
            return host, None, f"{host}: {type(ex).__name__}"

    ex = ThreadPoolExecutor(max_workers=len(ENDPOINTS))
    futs = [ex.submit(one, ep) for ep in ENDPOINTS]
    try:
        for f in as_completed(futs, timeout=PARALLEL_BUDGET_S):
            host, data, err = f.result()
            if data is not None:
                res = parse_buildings(data)
                res.update({"source": "network", "endpoint": host, "fetchedAt": time.time(), "attribution": ATTRIBUTION})
                _cache[ckey] = (time.time(), res); _disk_write(dkey, res)
                return res
            failures.append(err)
    except Exception:
        failures.append("remaining mirrors: timed out")
    finally:
        ex.shutdown(wait=False, cancel_futures=True)
    try:                                                          # same data from the main OSM API (a different service from Overpass)
        res = parse_buildings(_from_osm_api(key, _is_building))
        res.update({"source": "osm-api", "endpoint": "api.openstreetmap.org", "fetchedAt": time.time(), "attribution": ATTRIBUTION})
        _cache[ckey] = (time.time(), res); _disk_write(dkey, res)
        return res
    except urllib.error.HTTPError as ex2:
        failures.append(f"api.openstreetmap.org: HTTP {ex2.code}")
    except Exception as ex2:
        failures.append(f"api.openstreetmap.org: {type(ex2).__name__}")
    if disk:
        _cache[ckey] = (time.time(), disk)
        return dict(disk, source="stale-cache")
    raise ModelError("UPSTREAM_ERROR", "ดึงข้อมูลอาคารจาก OpenStreetMap ไม่สำเร็จ: " + "; ".join(failures) + " — ลองใหม่ในอีกสักครู่")
