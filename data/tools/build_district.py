#!/usr/bin/env python3
"""Build a compact 3D district file for the map's landmark layer from OpenStreetMap.

    python3 tools/build_district.py victory-monument

Reads  tools/districts/<id>.json            (origin, bbox, thai name, optional curated overrides)
Fetches/caches OSM (Overpass, identifying User-Agent) in tools/cache/<id>.osm.json
Writes src/traffic_nexus_model/web/landmarks/<id>.json

Output coordinates are metres east/north of the district origin (small area -> equirectangular is exact enough).
Heights come from, in order: curated override -> OSM `height` -> OSM `building:levels` * 3.2 -> an area/type heuristic.
Every building records where its height came from ("src": "curated" | "osm" | "levels" | "est") so the UI can show how sure we are.
Stdlib only, like the rest of the project.
"""
import hashlib
import json
import math
import os
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = "traffic-nexus-model/1.0 (local landmark builder)"
ENDPOINTS = ("https://overpass-api.de/api/interpreter", "https://lz4.overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter")
LEVEL_H = 3.2
MAX_H = 400.0                          # tallest building in Thailand is ~318 m
MAX_LEVELS = 120
PALETTE = ["#d9d4c7", "#cfc8b8", "#e2ddd0", "#c9c3b4", "#bfb9ad", "#d6cfc2", "#b9b4aa", "#e8e3d8"]
USE_COLOR = {"commercial": "#b8c4d0", "retail": "#c9b8a6", "office": "#a9b8c8", "hotel": "#c8bcae", "apartments": "#d8d0c4", "residential": "#e0d6c6",
             "hospital": "#d9e0e6", "university": "#d7cdb8", "school": "#e3d9b8", "parking": "#a9a9a9", "garage": "#a9a9a9", "industrial": "#b0b0b0"}


GRID = {"lon0": 100.33, "lat0": 13.49, "dlon": 0.012, "dlat": 0.0084}      # whole-Bangkok tiling, ~1.3 km x 0.93 km per tile; id "g-<col>-<row>" (row 0 = south)


def grid_spec(did):
    """Synthesised spec for an auto tile (no hand-written json, no curated heights / Street View checks)."""
    _, col, row = did.split("-")
    col, row = int(col), int(row)
    w, s_, e, n = GRID["lon0"] + col * GRID["dlon"], GRID["lat0"] + row * GRID["dlat"], GRID["lon0"] + (col + 1) * GRID["dlon"], GRID["lat0"] + (row + 1) * GRID["dlat"]
    return {"name": "กทม. ช่อง %d-%d" % (col, row), "origin": [round((w + e) / 2, 5), round((s_ + n) / 2, 5)], "bbox": [round(w, 5), round(s_, 5), round(e, 5), round(n, 5)],
            "landmarks": [], "overrides": {}, "skip": [], "grid": True}


def load_spec(did):
    if did.startswith("g-"):
        return grid_spec(did)
    with open(os.path.join(ROOT, "tools", "districts", did + ".json"), encoding="utf-8") as f:
        return json.load(f)


def fetch(spec, did):
    cache = os.path.join(ROOT, "tools", "cache", did + ".osm.v6.json")
    if os.path.isfile(cache):
        with open(cache, encoding="utf-8") as f:
            return json.load(f)
    s, w, n, e = spec["bbox"][1], spec["bbox"][0], spec["bbox"][3], spec["bbox"][2]
    bb = f"({s},{w},{n},{e})"
    q = (f'[out:json][timeout:90];(way["building"]{bb};way["building:part"]{bb};way["highway"]["bridge"]{bb};way["railway"]["bridge"]{bb};'
         f'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|service)$"]{bb};way["natural"="water"]{bb};'
         f'relation["building"]{bb};node["railway"="station"]{bb};node["public_transport"="station"]{bb};way["highway"="footway"]["bridge"]{bb};node["natural"="tree"]{bb};node["highway"="traffic_signals"]{bb};node["highway"="bus_stop"]{bb};node["shop"]{bb};node["amenity"~"^(cafe|restaurant|fast_food|bank|pharmacy|atm|bar|food_court|bakery|ice_cream)$"]{bb};way["natural"="tree_row"]{bb};node["memorial"]{bb};node["tourism"="attraction"]{bb};);out body geom;')
    last = None
    for ep in ENDPOINTS:
        try:
            req = urllib.request.Request(ep, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = json.loads(r.read().decode("utf-8"))
            os.makedirs(os.path.dirname(cache), exist_ok=True)
            with open(cache, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
            return data
        except Exception as ex:  # try next mirror
            last = ex
    raise SystemExit(f"overpass failed: {last}")


def make_xy(lon0, lat0):
    kx = 111320.0 * math.cos(math.radians(lat0))
    ky = 110574.0
    return lambda lon, lat: ((lon - lon0) * kx, (lat - lat0) * ky)


def area(p):
    return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2


def area_signed(p):
    return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2


def dp(pts, eps):
    if len(pts) < 4:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    L = math.hypot(dx, dy) or 1e-9
    idx, dmax = 0, 0.0
    for i in range(1, len(pts) - 1):
        d = abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L
        if d > dmax:
            idx, dmax = i, d
    if dmax > eps:
        return dp(pts[:idx + 1], eps)[:-1] + dp(pts[idx:], eps)
    return [pts[0], pts[-1]]


def simplify_ring(ring, eps=0.6):
    r = ring[:-1] if ring[0] == ring[-1] else ring
    if len(r) < 4:
        return r
    s = dp(r + [r[0]], eps)[:-1]
    return s if len(s) >= 3 else r


def join_rings(segs):
    """Join member-way point lists (each a list of (x, y)) into closed rings by matching end points."""
    segs = [list(s) for s in segs if len(s) >= 2]
    rings = []
    while segs:
        cur = segs.pop(0)
        grew = True
        while grew and cur[0] != cur[-1]:
            grew = False
            for i, sgm in enumerate(segs):
                if sgm[0] == cur[-1]:
                    cur += sgm[1:]
                elif sgm[-1] == cur[-1]:
                    cur += sgm[::-1][1:]
                elif sgm[-1] == cur[0]:
                    cur = sgm[:-1] + cur
                elif sgm[0] == cur[0]:
                    cur = sgm[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                grew = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
    return rings


def inside(pt, ring):
    x, y, c = pt[0], pt[1], False
    for i in range(len(ring)):
        x1, y1, x2, y2 = ring[i][0], ring[i][1], ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            c = not c
    return c


def num(v):
    try:
        return float(str(v).lower().replace("m", "").replace(",", ".").split(";")[0].strip())
    except Exception:
        return None


def estimate(tags, a, wid):
    """(height_m, source). Heuristic only: used when OSM has neither height nor levels."""
    h = num(tags.get("height"))
    if h and 1.0 <= h <= MAX_H:                                  # typos in OSM (a tag of 3.9e16 m was found: one tower the height of the solar system) fall through to the next source
        return h, "osm"
    lv = num(tags.get("building:levels"))
    if lv and 1 <= lv <= MAX_LEVELS and not ("building:part" not in tags and lv * LEVEL_H + 1.0 > 60 and a < 100):   # a 30-storey "house" of 24 m2 is a mistagged level count, not a needle: fall through to the estimate
        return lv * LEVEL_H + 1.0, "levels"
    kind = tags.get("building", "yes")
    jit = int(hashlib.md5(str(wid).encode()).hexdigest()[:4], 16) / 65535.0   # deterministic 0..1 so repeated builds do not shuffle
    if kind in ("house", "detached", "shed", "hut", "roof", "kiosk", "service"):
        base = 5.5
    elif kind in ("apartments", "dormitory"):
        base = 16
    elif kind in ("commercial", "retail", "office", "hotel", "hospital", "university"):
        base = 18 if a > 900 else 12
    elif kind in ("parking", "garage", "garages"):
        base = 14
    elif a < 60:
        base = 5.5
    elif a < 250:
        base = 9
    elif a < 900:
        base = 13
    else:
        base = 19
    return round(base * (0.8 + 0.5 * jit), 1), "est"


KW = {
    "mall": ("มอลล์", "พลาซ่า", "พารากอน", "เซ็นเตอร์", "เซนเตอร์", "เวิลด์", "ห้าง", "ดิสคัฟเวอรี", "สแควร์", "mall", "plaza", "center", "centre", "complex", "market", "paragon", "central"),
    "hotel": ("โรงแรม", "hotel", "suites", "resort", "เคมปินสกี้", "อนันตรา"),
    "res": ("คอนโด", "condo", "residence", "mansion", "แมนชั่น", "apartment", "ideo", "เรสซิเดนซ์", "อพาร์ท", "หอพัก"),
    "civic": ("อาคาร", "คณะ", "ตึก", "โรงเรียน", "โรงพยาบาล", "มหาวิทยาลัย", "สถาบัน", "ศูนย์", "school", "hospital", "university", "faculty", "bank", "ธนาคาร"),
    "office": ("tower", "ทาวเวอร์", "office", "สำนักงาน", "ออฟฟิศ"),
}


def kind_of(tags, name, h, a):
    text = (name + " " + tags.get("name:en", "") + " " + tags.get("name", "")).lower()
    b = tags.get("building", "yes")
    if b in ("house", "detached", "shed", "hut", "roof", "kiosk", "service", "garage", "garages"):
        return "house"
    if b in ("retail", "supermarket", "mall"):
        return "mall"
    if b == "hotel" or tags.get("tourism") == "hotel":
        return "hotel"
    if b in ("apartments", "residential", "dormitory"):
        return "res"
    if b in ("university", "school", "hospital", "civic", "government", "public", "college", "kindergarten", "church", "temple", "religious"):
        return "civic"
    if b in ("office", "commercial") and h >= 24:
        return "office"
    for k in ("mall", "hotel", "res", "office", "civic"):
        if any(w in text for w in KW[k]):
            return k
    if a < 150:
        return "house" if h < 8 else "plain"
    return "office" if h >= 45 else ("res" if h >= 28 else "plain")


def color_for(tags, wid):
    for k in ("building", "amenity", "tourism"):
        if tags.get(k) in USE_COLOR:
            return USE_COLOR[tags[k]]
    return PALETTE[int(hashlib.md5(str(wid).encode()).hexdigest()[4:6], 16) % len(PALETTE)]


def r1(pts):
    return [[round(x, 1), round(y, 1)] for x, y in pts]


def centroid(p):
    return sum(x for x, _ in p) / len(p), sum(y for _, y in p) / len(p)


def seg_nearest(pt, roads):
    """(distance, direction angle in radians) of the nearest elevated rail segment to pt, or None."""
    best = None
    for r in roads:
        if not r["k"].startswith("rail:") or not r["e"]:
            continue
        P = r["p"]
        for i in range(len(P) - 1):
            (x1, y1), (x2, y2) = P[i], P[i + 1]
            dx, dy = x2 - x1, y2 - y1
            L2 = dx * dx + dy * dy or 1e-9
            t = max(0.0, min(1.0, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / L2))
            d = math.hypot(pt[0] - (x1 + t * dx), pt[1] - (y1 + t * dy))
            if best is None or d < best[0]:
                best = (d, math.atan2(dy, dx))
    return best


def make_building(el, t, wid, ring, holes, over, rel):
    lay = int(num(t.get("layer")) or 0)
    if lay < 0 or t.get("location") == "underground":                      # underground / sunken structures are not drawn above the street
        return None
    a = area(ring)
    h, src = estimate(t, a, wid)
    o = over.get(wid, {})
    if "h" in o:
        h, src = float(o["h"]), "curated"
    name = o.get("n") or t.get("name:th") or t.get("name") or ""
    b = {"id": el["id"], "n": name, "p": r1(ring), "h": round(h, 1), "src": src, "c": o.get("c") or color_for(t, wid), "k": o.get("k") or kind_of(t, name, h, a)}
    if rel:
        b["rel"] = 1
    if holes:
        b["holes"] = [r1(hh) for hh in holes]
    min_h = num(t.get("min_height")) or (num(t.get("building:min_level")) or 0) * LEVEL_H
    if min_h and not (0 < min_h < min(h, MAX_H)):
        min_h = 0                                                 # nonsense base (above the roof / absurd): ignore
    if min_h:
        b["b"] = round(min_h, 1)
    if "building:part" in t:
        b["part"] = 1
    if lay >= 1:
        b["lay"] = lay
    for k in ("roof", "model"):
        if k in o:
            b[k] = o[k]
    return b


TEMPLE_WORDS = (("chedi", ("เจดีย์", "สถูป", "พระธาตุ", "chedi", "stupa", "pagoda")), ("prang", ("ปรางค์", "prang")),
                ("mondop", ("มณฑป", "ปราสาท", "พระที่นั่ง", "หอพระ", "หอไตร", "หอระฆัง", "mondop")), ("ubosot", ("อุโบสถ", "วิหาร", "โบสถ์", "ubosot", "viharn", "vihara")),
                ("sala", ("ศาลาการเปรียญ", "ศาลาราย", "ศาลา")))


def temple_info(name, poly):
    """Thai temple building type from its name (OSM tags are not kept in the tile files), with the oriented bounding rectangle of its footprint: {tp, ang, L, W, cx, cy}.
    Used to draw wat buildings as what they are (spired chedi, tiered-roof ubosot ...) instead of a plain box."""
    n = (name or "").lower()
    if not n or any(w in n for w in ("คริสต์", "church", "mosque", "มัสยิด", "หอพัก", "ร้าน", "คลินิก", "ธนาคาร")):
        return None
    tp = next((k for k, ws in TEMPLE_WORDS if any(w in n for w in ws)), None)
    if not tp or len(poly) < 3:
        return None
    best = max(range(len(poly)), key=lambda i: math.hypot(poly[(i + 1) % len(poly)][0] - poly[i][0], poly[(i + 1) % len(poly)][1] - poly[i][1]))
    ang = math.atan2(poly[(best + 1) % len(poly)][1] - poly[best][1], poly[(best + 1) % len(poly)][0] - poly[best][0])
    c, s_ = math.cos(ang), math.sin(ang)
    us = [p[0] * c + p[1] * s_ for p in poly]
    vs = [-p[0] * s_ + p[1] * c for p in poly]
    u0, u1, v0, v1 = min(us), max(us), min(vs), max(vs)
    uc, vc = (u0 + u1) / 2, (v0 + v1) / 2
    return {"tp": tp, "ang": round(ang, 3), "L": round(u1 - u0, 1), "W": round(v1 - v0, 1), "cx": round(uc * c - vc * s_, 1), "cy": round(uc * s_ + vc * c, 1)}


def mark_temples(blds):
    n = 0
    for b in blds:
        if b.get("part") or b.get("cov") or b.get("tp"):
            continue
        ti = temple_info(b.get("n"), b["p"])
        if ti and ti["L"] >= 3 and ti["W"] >= 3 and ti["L"] <= 90:
            b.update(ti)
            b["k"] = "temple"
            n += 1
    return n


def _resolve_overlaps(blds):
    """Nested footprints make coplanar faces that z-fight (flicker / mixed textures): a tall tower on a podium shares the podium's walls, and a lower or equal-height
    piece inside a bigger one shares its roof. Fix at build time: (1) piece fully inside a building that is at least as tall -> dropped (invisible anyway);
    (2) taller piece whose footprint lies inside a lower building -> its walls start at the lower roof (the part below is inside the podium)."""
    def bbox(p):
        xs = [q[0] for q in p]; ys = [q[1] for q in p]
        return min(xs), min(ys), max(xs), max(ys)

    def top(b):
        return b["h"] if b.get("part") else b.get("b", 0) + b["h"]

    def within(a, p):
        near = lambda q: any(abs(q[0] - r[0]) < 0.4 and abs(q[1] - r[1]) < 0.4 for r in p)
        # every vertex AND every edge midpoint must be inside or on the podium: a tower that overhangs it would be left floating with no wall below
        mids = [((a[i][0] + a[(i + 1) % len(a)][0]) / 2, (a[i][1] + a[(i + 1) % len(a)][1]) / 2) for i in range(len(a))]
        return all(inside(q, p) or near(q) for q in a) and all(inside(m, p) or near(m) for m in mids)

    live = [b for b in blds if not b.get("cov") and len(b["p"]) > 2]
    boxes = {b["id"]: bbox(b["p"]) for b in live}
    drop, lifted = set(), 0
    for t in live:
        tb = boxes[t["id"]]; base = t.get("b", 0) if t.get("part") else t.get("b", 0)
        best = None
        for o in live:
            if o is t or o["id"] in drop or o.get("b", 0) > 0.5:
                continue
            ob = boxes[o["id"]]
            if tb[0] < ob[0] - 0.4 or tb[1] < ob[1] - 0.4 or tb[2] > ob[2] + 0.4 or tb[3] > ob[3] + 0.4 or area(t["p"]) > area(o["p"]) * 1.02:
                continue
            if not within(t["p"], o["p"]):
                continue
            if top(t) <= top(o) + 0.5:
                best = ("drop", o); break
            if o["h"] > base + 3 and (best is None or top(o) > top(best[1])):
                best = ("lift", o)
        if not best:
            continue
        if best[0] == "drop":
            drop.add(t["id"])
        else:
            newb, tp = round(top(best[1]), 1), top(t)
            t["b"] = newb
            if not t.get("part"):
                t["h"] = round(tp - newb, 1)
            lifted += 1
    print("  overlaps: dropped=%d lifted=%d" % (len(drop), lifted))
    return [b for b in blds if b["id"] not in drop]


def _hand_boxes():
    """bboxes (w, s, e, n) of the hand-built districts: an auto tile that only partly overlaps one is still built, minus what the hand-built district already draws."""
    d = os.path.join(ROOT, "tools", "districts")
    out = []
    for f in os.listdir(d):
        if f.endswith(".json") and not f.startswith("g-"):
            with open(os.path.join(d, f), encoding="utf-8") as fh:
                out.append(json.load(fh)["bbox"])
    return out


def _junction_checks():
    p = os.path.join(ROOT, "tools", "junction_checks.json")
    if not os.path.isfile(p):
        return []
    with open(p, encoding="utf-8") as f:
        return json.load(f).get("checks", [])


def main():
    did = sys.argv[1] if len(sys.argv) > 1 else "victory-monument"
    spec = load_spec(did)
    osm = fetch(spec, did)
    lon0, lat0 = spec["origin"]
    xy = make_xy(lon0, lat0)
    over = {str(k): v for k, v in (spec.get("overrides") or {}).items()}
    cp = os.path.join(ROOT, "tools", "curated_buildings.json")                 # facts that hold for any tile (a landmark OSM has without a height)
    if os.path.isfile(cp):
        with open(cp, encoding="utf-8") as f:
            for it in json.load(f).get("items", []):
                over.setdefault(str(it["id"]), {k: it[k] for k in ("h", "k", "c", "roof") if k in it})
    skip = set(str(x) for x in spec.get("skip", []))
    blds, roads, memorials, stations, trees = [], [], [], [], []
    busraw, shopraw, sigraw = [], [], []
    for el in osm["elements"]:
        t, wid = el.get("tags", {}), str(el["id"])
        if el["type"] == "node":
            x, y = xy(el["lon"], el["lat"])
            if t.get("highway") == "traffic_signals":
                sigraw.append((x, y, t))
                continue
            if t.get("highway") == "bus_stop":
                busraw.append((x, y, t))
                continue
            if t.get("shop") or t.get("amenity") in ("cafe", "restaurant", "fast_food", "bank", "pharmacy", "atm", "bar", "food_court", "bakery", "ice_cream"):
                shopraw.append((x, y, t))
                continue
            if t.get("natural") == "tree":
                trees.append([round(x, 1), round(y, 1), round(num(t.get("height")) or 0, 1)])
                continue
            if t.get("railway") == "station" or t.get("public_transport") == "station":
                if t.get("station") in ("subway", "light_rail") or t.get("network") in ("BTS", "รถไฟฟ้าบีทีเอส") or "BTS" in (t.get("operator", "") + t.get("name:en", "")):
                    stations.append({"id": el["id"], "n": t.get("name:th") or t.get("name") or "", "en": t.get("name:en") or "", "x": round(x, 1), "y": round(y, 1)})
            elif t.get("memorial") or t.get("tourism") == "attraction":
                memorials.append({"id": el["id"], "n": t.get("name:th") or t.get("name") or "", "x": round(x, 1), "y": round(y, 1)})
            continue
        if el["type"] == "relation":
            if "building" not in t or wid in skip:
                continue
            ms = el.get("members", [])
            outers = join_rings([[xy(g["lon"], g["lat"]) for g in m["geometry"]] for m in ms if m.get("type") == "way" and m.get("role") in ("outer", "") and m.get("geometry")])
            inners = join_rings([[xy(g["lon"], g["lat"]) for g in m["geometry"]] for m in ms if m.get("type") == "way" and m.get("role") == "inner" and m.get("geometry")])
            for ring in outers:
                ring_s = simplify_ring(ring)
                if area(ring_s) < 18:
                    continue
                holes = [simplify_ring(h) for h in inners if inside(h[0], ring)]
                holes = [h for h in holes if len(h) >= 3 and area(h) >= 6]
                mb = make_building(el, t, wid, ring_s, holes, over, True)
                if mb:
                    blds.append(mb)
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue
        pts = [xy(g["lon"], g["lat"]) for g in geom]
        if t.get("natural") == "tree_row":
            acc = 0.0
            for i in range(len(pts) - 1):
                (x1, y1), (x2, y2) = pts[i], pts[i + 1]
                L = math.hypot(x2 - x1, y2 - y1)
                d = (7.0 - acc) if acc else 0.0
                while d <= L:
                    trees.append([round(x1 + (x2 - x1) * d / (L or 1), 1), round(y1 + (y2 - y1) * d / (L or 1), 1), 0])
                    d += 7.0
                acc = (L - (d - 7.0)) % 7.0
            continue
        if "building" in t or "building:part" in t:
            if wid in skip or len(pts) < 4:
                continue
            ring = simplify_ring(pts)
            if area(ring) < 18:
                continue
            mb = make_building(el, t, wid, ring, [], over, False)
            if mb:
                blds.append(mb)
        elif t.get("highway") or t.get("railway"):
            hw = t.get("highway") or ("rail:" + t["railway"])
            if hw in ("steps", "path", "service", "construction"):
                continue
            bridge = t.get("bridge") in ("yes", "viaduct", "covered")
            if hw == "footway" and not (bridge and int(num(t.get("layer")) or 1) >= 1):
                continue
            elevated = bridge and int(num(t.get("layer")) or 1) >= 1 and hw in ("motorway", "motorway_link", "trunk", "primary", "footway", "rail:light_rail", "rail:rail", "rail:subway")
            roads.append({"id": el["id"], "k": hw, "e": 1 if elevated else 0, "w": 12 if hw.startswith("motorway") else 9 if hw in ("trunk", "primary") else 4.5 if hw == "footway" else 7,
                          "n": t.get("name:th") or t.get("name") or "", "p": r1(dp(pts, 0.8))})
    # a building whose area is mostly covered by building:part pieces is drawn from its parts only (OSM 3D convention), not as one box over them
    parts = [b for b in blds if b.get("part")]
    for b in blds:
        if b.get("part"):
            continue
        cov = sum(area(q["p"]) for q in parts if inside(centroid(q["p"]), b["p"]))
        if cov >= 0.45 * area(b["p"]):
            b["cov"] = 1
    # bus stops: orientation + side relative to the nearest ground road; shops: awning on the nearest building facade
    ground = [r for r in roads if not r["e"] and r["k"] not in ("footway",) and not r["k"].startswith("rail")]

    def nearest_road(pt):
        best = None
        for r in ground:
            P = r["p"]
            for i in range(len(P) - 1):
                (x1, y1), (x2, y2) = P[i], P[i + 1]
                dx, dy = x2 - x1, y2 - y1
                L2 = dx * dx + dy * dy or 1e-9
                t = max(0.0, min(1.0, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / L2))
                d = math.hypot(pt[0] - (x1 + t * dx), pt[1] - (y1 + t * dy))
                if best is None or d < best[0]:
                    best = (d, math.atan2(dy, dx), 1 if dx * (pt[1] - y1) - dy * (pt[0] - x1) >= 0 else -1, r["k"])
        return best

    bus = []
    for x, y, t in busraw:
        nr = nearest_road((x, y))
        if not nr or nr[0] > 25:
            continue
        bus.append({"x": round(x, 1), "y": round(y, 1), "a": round(nr[1], 4), "side": nr[2], "n": t.get("name:th") or t.get("name") or "",
                    "shelter": 1 if (t.get("shelter") in ("yes", "covered") or t.get("bench") == "yes" or t.get("covered") == "yes") else 0})
    shops, used = [], []
    big = [b for b in blds if not b.get("part") and area(b["p"]) > 2500]
    for x, y, t in shopraw:
        if any(inside((x, y), b["p"]) for b in big):                       # inside a mall: no street frontage
            continue
        best = None
        for b in blds:
            if b.get("part") or b.get("cov"):
                continue
            ring = b["p"] if area_signed(b["p"]) > 0 else b["p"][::-1]
            for i in range(len(ring)):
                (x1, y1), (x2, y2) = ring[i], ring[(i + 1) % len(ring)]
                dx, dy = x2 - x1, y2 - y1
                L = math.hypot(dx, dy)
                if L < 3.0:
                    continue
                tt = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (L * L)))
                px, py = x1 + tt * dx, y1 + tt * dy
                d = math.hypot(x - px, y - py)
                if best is None or d < best[0]:
                    best = (d, px, py, dy / L, -dx / L, L, b["h"])          # outward normal of a CCW ring = right of the direction
        if not best or best[0] > 10 or best[6] < 3.5:
            continue
        if any(math.hypot(best[1] - u, best[2] - v) < 3.5 for u, v in used):
            continue
        used.append((best[1], best[2]))
        kind = t.get("shop") or t.get("amenity")
        shops.append({"x": round(best[1], 1), "y": round(best[2], 1), "nx": round(best[3], 3), "ny": round(best[4], 3), "w": round(min(5.0, best[5] - 0.6), 1), "t": kind,
                      "n": t.get("name:th") or t.get("name") or ""})
    # traffic signals: approach directions from the ground roads passing within 9 m of each signal node; plus manual extras from the spec (checked on Street View)
    def approaches(px, py, rad=9.0):
        out = []
        for r in ground:
            P = r["p"]
            for i in range(len(P) - 1):
                (x1, y1), (x2, y2) = P[i], P[i + 1]
                dx, dy = x2 - x1, y2 - y1
                L2 = dx * dx + dy * dy or 1e-9
                t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / L2))
                if math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)) <= rad:
                    a = math.atan2(dy, dx)
                    # directions leaving the node along this segment: forward if the node is before the end, backward if after the start
                    if t < 0.98:
                        out.append(a)
                    if t > 0.02:
                        out.append(a + math.pi)
        merged = []
        for a in out:
            a = (a + math.pi) % (2 * math.pi) - math.pi
            if not any(abs(((a - m + math.pi) % (2 * math.pi)) - math.pi) < math.radians(28) for m in merged):
                merged.append(a)
        return [round(m, 3) for m in merged]

    signals = []
    for x, y, t in sigraw:
        ap = approaches(x, y)
        if len(ap) >= 2:
            signals.append({"x": round(x, 1), "y": round(y, 1), "a": ap, "src": "osm"})
    for ex in spec.get("signals_extra", []):
        sx, sy = xy(ex["lon"], ex["lat"])
        ap = ex.get("approaches") or approaches(sx, sy)
        signals.append({"x": round(sx, 1), "y": round(sy, 1), "a": [round(math.radians(90 - d), 3) for d in ap] if ex.get("approaches") else ap, "src": "streetview"})
    # candidate junctions without a signal in OSM (to be checked on Street View by hand): vertices where >=3 ground-road legs meet, one of them a main road
    cand, seen = [], []
    major = ("primary", "secondary", "trunk")
    verts = {}
    for r in ground:
        for (vx, vy) in r["p"]:
            verts.setdefault((round(vx / 6), round(vy / 6)), []).append((vx, vy, r["k"]))
    for k, v in verts.items():
        if len({(round(a, 0), round(b, 0)) for a, b, _ in v}) < 1 or len(v) < 3 or not any(kk in major for _, _, kk in v):
            continue
        cx, cy = sum(a for a, _, _ in v) / len(v), sum(b for _, b, _ in v) / len(v)
        if any(math.hypot(cx - sg["x"], cy - sg["y"]) < 35 for sg in signals) or any(math.hypot(cx - u, cy - w) < 35 for u, w in seen):
            continue
        ap = approaches(cx, cy, 12.0)
        if len(ap) >= 3:
            seen.append((cx, cy)); cand.append((round(cx, 1), round(cy, 1), len(ap), ap))
            # auto tiles have no Street View check: a crossing of two main roads with 4+ legs is assumed signalised (hand checks found these almost always are; soi mouths are not, so 3-leg / one-main-road junctions stay out)
            if spec.get("grid") and len(ap) >= 4 and sum(1 for _, _, kk in v if kk in major) >= 2:
                signals.append({"x": round(cx, 1), "y": round(cy, 1), "a": ap, "src": "assumed"})
    # junction checks made by eye on Street View (tools/junction_checks.json, shared by every tile): a "no" removes an assumed signal near it, a "yes" confirms it
    # (src -> streetview) or adds one that OSM does not have
    checks = _junction_checks()
    for ck in checks:
        cx, cy = xy(ck["lon"], ck["lat"])
        if abs(cx) > 3000 or abs(cy) > 3000:
            continue
        near = [sg for sg in signals if math.hypot(sg["x"] - cx, sg["y"] - cy) < 30 and sg["src"] in ("assumed", "streetview")]
        if ck["signal"]:
            if near:
                for sg in near:
                    sg["src"] = "streetview"
            elif not any(math.hypot(sg["x"] - cx, sg["y"] - cy) < 30 for sg in signals):
                ap = approaches(cx, cy, 12.0)
                if len(ap) >= 2:
                    signals.append({"x": round(cx, 1), "y": round(cy, 1), "a": ap, "src": "streetview"})
        else:
            signals[:] = [sg for sg in signals if sg not in near]
    # stations: orientation + distance to the nearest elevated rail segment (skip stations not on a viaduct)
    sts = []
    for st in stations:
        nr = seg_nearest((st["x"], st["y"]), roads)
        if nr and nr[0] < 40:
            st["a"] = round(nr[1], 4)
            sts.append(st)
    # elevated structures (OSM layer>=1, e.g. BTS station bodies, sky-walk buildings): near a station our procedural station model replaces them; others float above the street
    def _near_station(b):
        cx, cy = centroid(b["p"])
        return any(math.hypot(cx - st["x"], cy - st["y"]) < 90 for st in sts)
    blds = [b for b in blds if not (b.get("lay", 0) >= 1 and _near_station(b))]
    for b in blds:
        if b.get("lay", 0) >= 1:
            b["b"] = max(b.get("b", 0), 6.0)
            b["h"] = round(max(b["h"], b["b"] + 3.0), 1)
    if spec.get("grid"):                                    # a building crossing a tile edge is returned by both tiles: only the tile holding its centre keeps it (no doubled, z-fighting copies)
        bw, bs, be, bn = spec["bbox"]
        bx0, by0 = xy(bw, bs); bx1, by1 = xy(be, bn)
        blds = [b for b in blds if bx0 <= centroid(b["p"])[0] < bx1 and by0 <= centroid(b["p"])[1] < by1]
        hb = [tuple(xy(x, y)) for w_, s_, e_, n_ in _hand_boxes() if not (e_ <= bw or w_ >= be or n_ <= bs or s_ >= bn) for x, y in ((w_, s_), (e_, n_))]
        cuts = [(hb[i][0], hb[i][1], hb[i + 1][0], hb[i + 1][1]) for i in range(0, len(hb), 2)]            # metres, same frame as the data
        in_cut = lambda x, y: any(a <= x <= c and b <= y <= d for a, b, c, d in cuts)
        if cuts:
            blds = [b for b in blds if not in_cut(*centroid(b["p"]))]
            trees[:] = [t for t in trees if not in_cut(t[0], t[1])]
            roads[:] = [r for r in roads if not in_cut(*r["p"][len(r["p"]) // 2])]
            bus[:] = [b for b in bus if not in_cut(b["x"], b["y"])]
            shops[:] = [b for b in shops if not in_cut(b["x"], b["y"])]
            signals[:] = [g for g in signals if not in_cut(g["x"], g["y"])]
            sts[:] = [t for t in sts if not in_cut(t["x"], t["y"])]
    # hand-built landmark models (tools/landmark_models.json): replace the OSM buildings they stand for and add them to this tile's "landmarks"
    lms = list(spec.get("landmarks", []))
    mp = os.path.join(ROOT, "tools", "landmark_models.json")
    if os.path.isfile(mp):
        bw, bs, be, bn = spec["bbox"]
        by_id = {b["id"]: b for b in blds}
        with open(mp, encoding="utf-8") as f:
            for it in json.load(f).get("items", []):
                if not (bw <= it["lon"] < be and bs <= it["lat"] < bn):
                    continue
                lx, ly = xy(it["lon"], it["lat"])
                rot = math.radians(it.get("rot_deg", 0.0))
                ref = by_id.get(it.get("align_id"))
                if ref:                                                       # long edge of the OSM footprint -> the model's +x axis
                    P = ref["p"]
                    e = max(range(len(P)), key=lambda i: math.hypot(P[(i + 1) % len(P)][0] - P[i][0], P[(i + 1) % len(P)][1] - P[i][1]))
                    rot = math.atan2(P[(e + 1) % len(P)][1] - P[e][1], P[(e + 1) % len(P)][0] - P[e][0])
                    cx, cy = centroid(ref["p"])
                    lx, ly = cx, cy
                gone = set(it.get("hide_ids", []))
                if it.get("hide_r"):
                    for b in blds:
                        cx, cy = centroid(b["p"])
                        if math.hypot(cx - lx, cy - ly) <= it["hide_r"] and (not it.get("hide_name") or it["hide_name"].lower() in (b.get("n") or "").lower()):
                            gone.add(b["id"])
                blds = [b for b in blds if b["id"] not in gone]
                ent = {"type": it["type"], "x": round(lx, 1), "y": round(ly, 1), "rot": round(rot, 4), "n": it.get("name", "")}
                if it.get("o"):
                    ent["o"] = dict(it["o"])
                    if it.get("path_ll"):                                         # route given as lon/lat -> tile metres; the model is then drawn in tile coordinates (x=y=0, rot=0)
                        ent["o"]["path"] = [[round(v, 1) for v in xy(lo, la)] for lo, la in it["path_ll"]]
                        ent["x"] = ent["y"] = ent["rot"] = 0
                lms.append(ent)
    spec = dict(spec, landmarks=lms)
    mark_temples(blds)
    blds = _resolve_overlaps(blds)
    out = {"id": did, "grid": bool(spec.get("grid")), "name": spec["name"], "origin": spec["origin"], "bbox": spec["bbox"], "landmarks": spec.get("landmarks", []),
           "buildings": blds, "roads": roads, "memorials": memorials, "stations": sts, "trees": trees, "signals": signals, "bus": bus, "shops": shops, "models": spec.get("models", []), "hide": [int(x) for x in sorted(skip)],
           "note": "Heights marked src=est are heuristic guesses, not measurements. Edit tools/districts/%s.json overrides and rebuild." % did,
           "built_from": "OpenStreetMap contributors (ODbL)"}
    dst = os.path.join(ROOT, "src", "traffic_nexus_model", "web", "landmarks", did + ".json")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    by, kinds = {}, {}
    for b in blds:
        by[b["src"]] = by.get(b["src"], 0) + 1
        kinds[b["k"]] = kinds.get(b["k"], 0) + 1
    print(f"{did}: {len(blds)} buildings src={by} kinds={kinds} covered_by_parts={sum(1 for b in blds if b.get('cov'))}")
    if "--candidates" in sys.argv:
        _print_candidates(did, cand, spec["origin"])
    print(f"  roads={len(roads)} elevated={sum(r['e'] for r in roads)} (footway decks={sum(1 for r in roads if r['k'] == 'footway')}) trees={len(trees)} signals={len(signals)} candidates_without_signal={len(cand)} bus={len(bus)}(shelter={sum(b['shelter'] for b in bus)}) shops={len(shops)} stations={[(s['n'], s['en']) for s in sts]} -> {dst} ({os.path.getsize(dst) // 1024} KB)")


def _print_candidates(did, cand, origin):
    """For each junction: its position and a Street View viewpoint 28 m back along its first leg, heading towards the junction."""
    kx, ky = 111320.0 * math.cos(math.radians(origin[1])), 110574.0
    for x, y, n, ap in sorted(cand, key=lambda c: -c[2]):
        a = ap[0]
        vx, vy = x + 28 * math.cos(a), y + 28 * math.sin(a)
        head = (math.degrees(math.atan2(-math.cos(a), -math.sin(a))) + 360) % 360
        print(f"  candidate {n} legs: junction lat={origin[1] + y / ky:.5f} lon={origin[0] + x / kx:.5f}  streetview lat={origin[1] + vy / ky:.5f} lon={origin[0] + vx / kx:.5f} heading={head:.0f}")


if __name__ == "__main__":
    main()
