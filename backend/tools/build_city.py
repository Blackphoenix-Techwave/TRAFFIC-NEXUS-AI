"""สร้างกราฟถนนกรุงเทพฯ จาก data/city/download/thailand-latest.osm.pbf -> data/city/graph/
รัน: uv run python tools/build_city.py  (ใช้ RAM หลาย GB)
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import osmium  # noqa: E402

from tn.city.geo import SERVICE_BBOX, in_service_area  # noqa: E402
from tn.city.graph import HIGHWAY, CityGraph, build_graph  # noqa: E402
from tn.modules.maps import haversine_m  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PBF = ROOT / "data/city/download/thailand-latest.osm.pbf"
OUT = ROOT / "data/city/graph"

_KEYS = ("highway", "name", "place", "railway", "aeroway", "amenity", "shop", "tourism", "leisure", "public_transport")
_PLACE_KIND = {"city_district": "district", "suburb": "subdistrict", "quarter": "area", "neighbourhood": "area"}
_AMENITY = {"hospital", "university", "college", "townhall", "bus_station"}
_TOURISM = {"attraction", "museum", "zoo"}
_LEISURE = {"park", "stadium"}


def place_kind(tags):
    """ชนิดของจุดที่ค้นหาได้ หรือ None"""
    if tags.get("aeroway") in ("aerodrome", "terminal"):
        return "airport"
    if tags.get("railway") in ("station", "halt") or tags.get("public_transport") == "station" or tags.get("amenity") == "bus_station":
        return "station"
    if tags.get("place") in _PLACE_KIND:
        return _PLACE_KIND[tags["place"]]
    if tags.get("amenity") in _AMENITY or tags.get("shop") in ("mall", "department_store") \
            or tags.get("tourism") in _TOURISM or tags.get("leisure") in _LEISURE:
        return "poi"
    return None


def place_record(prefix, oid, tags, lonlat, kind):
    name = (tags.get("name:th") or tags.get("name") or "").strip()
    en = (tags.get("name:en") or "").strip()
    if not name:
        return None
    aliases = []
    for k in ("name", "alt_name", "old_name", "short_name", "official_name", "name:th"):
        for v in str(tags.get(k, "")).split(";"):
            v = v.strip()
            if v and v != name and v != en and v not in aliases:
                aliases.append(v)
    return {"id": f"{prefix}{oid}", "name": name, "nameEn": en or None, "aliases": aliases,
            "kind": kind, "lonlat": [round(lonlat[0], 6), round(lonlat[1], 6)]}


def read_pbf(path):
    """คืน (ways ถนนที่รถวิ่งได้, จุดสถานที่)"""
    ways, pois = [], []
    fp = (osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
          .with_locations()
          .with_filter(osmium.filter.KeyFilter(*_KEYS)))
    for o in fp:
        tags = o.tags
        if o.is_node():
            if not o.location.valid():
                continue
            kind = place_kind(tags)
            if kind and in_service_area(o.location.lon, o.location.lat):
                r = place_record("n", o.id, tags, (o.location.lon, o.location.lat), kind)
                if r:
                    pois.append(r)
            continue
        if tags.get("highway") in HIGHWAY:
            ids, xy = [], []
            for n in o.nodes:
                if n.location.valid():
                    ids.append(n.ref)
                    xy.append((n.location.lon, n.location.lat))
            if len(ids) > 1:
                ways.append({"id": o.id, "nodes": ids, "coords": xy, "tags": {k: tags.get(k) for k in (
                    "highway", "name", "oneway", "junction", "maxspeed", "access", "motor_vehicle", "motorcar",
                    "vehicle", "area") if tags.get(k) is not None}})
            continue
        kind = place_kind(tags)
        if kind:  # พื้นที่ ใช้จุดกึ่งกลางของโหนด
            pts = [(n.location.lon, n.location.lat) for n in o.nodes if n.location.valid()]
            if pts:
                c = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
                if in_service_area(*c):
                    r = place_record("w", o.id, tags, c, kind)
                    if r:
                        pois.append(r)
    return ways, pois


# ชุดข้อมูลปกครองที่เพิ่มทีละภาค (ภาคตามราชบัณฑิตยสภา) ค่าคือรหัส ISO 3166-2 ของจังหวัด
ADMIN_REGIONS = {
    # ภาคกลาง 22 จังหวัด: กรุงเทพฯ ... อุทัยธานี
    "central": ["TH-10", "TH-62", "TH-18", "TH-26", "TH-73", "TH-60", "TH-12", "TH-13", "TH-14", "TH-66", "TH-65",
                "TH-67", "TH-16", "TH-11", "TH-75", "TH-74", "TH-17", "TH-64", "TH-72", "TH-19", "TH-15", "TH-61"],
    # ภาคเหนือ 9 จังหวัด
    "north": ["TH-57", "TH-50", "TH-55", "TH-56", "TH-54", "TH-58", "TH-52", "TH-51", "TH-53"],
    # ภาคตะวันออก 7 จังหวัด
    "east": ["TH-22", "TH-24", "TH-20", "TH-23", "TH-25", "TH-21", "TH-27"],
    # ภาคตะวันออกเฉียงเหนือ 20 จังหวัด
    "northeast": ["TH-46", "TH-40", "TH-36", "TH-48", "TH-30", "TH-38", "TH-31", "TH-44", "TH-49", "TH-35",
                  "TH-45", "TH-42", "TH-47", "TH-32", "TH-33", "TH-43", "TH-39", "TH-41", "TH-34", "TH-37"],
    # ภาคตะวันตก 5 จังหวัด
    "west": ["TH-71", "TH-63", "TH-77", "TH-76", "TH-70"],
    # ภาคใต้ 14 จังหวัด
    "south": ["TH-81", "TH-86", "TH-92", "TH-80", "TH-96", "TH-94", "TH-82", "TH-93", "TH-83", "TH-85",
              "TH-90", "TH-91", "TH-84", "TH-95"],
}
ADMIN_DONE = ["central", "north", "east", "northeast", "west", "south"]  # เพิ่มภาคใหม่ที่นี่หลังคนอนุมัติเท่านั้น
_ADMIN_LEVELS = ("4", "6", "8", "9")


def read_admin_relations(path, isos):
    """อ่าน relation ขอบเขตปกครองระดับจังหวัด/อำเภอ/ตำบล
    คืน (rels, xy, geom): xy = พิกัดโหนดป้าย (label/admin_centre), geom = {wayId: [(lon, lat)]} ของเส้นขอบ outer
    เก็บเส้นขอบเฉพาะจังหวัดใน isos และอำเภอ/ตำบลที่ชื่อขึ้นต้นถูกต้อง (ประหยัด RAM)"""
    rels, want_nodes = {}, set()
    fp = osmium.FileProcessor(str(path), osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter("boundary"))
    for r in fp:
        t = r.tags
        if t.get("boundary") != "administrative" or t.get("admin_level") not in _ADMIN_LEVELS:
            continue
        centre = {m.role: m.ref for m in r.members if m.type == "n" and m.role in ("label", "admin_centre")}
        rels[r.id] = {"level": t.get("admin_level"), "name": (t.get("name:th") or t.get("name") or "").strip(),
                      "nameEn": (t.get("name:en") or "").strip(), "iso": t.get("ISO3166-2", ""),
                      "sub": [m.ref for m in r.members if m.type == "r" and m.role == "subarea"], "centre": centre,
                      "outer": [m.ref for m in r.members if m.type == "w" and m.role in ("outer", "")]}
        want_nodes.update(centre.values())
    want_ways = set()
    for r in rels.values():
        if _admin_kind(r["level"], r["name"]) and (r["level"] != "4" or r["iso"] in isos):
            want_ways.update(r["outer"])
    xy = {}
    fp = osmium.FileProcessor(str(path), osmium.osm.NODE).with_filter(osmium.filter.IdFilter(want_nodes))
    for n in fp:
        if n.location.valid():
            xy[n.id] = (n.location.lon, n.location.lat)
    geom = {}
    fp = (osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations()
          .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.IdFilter(want_ways)))
    for w in fp:
        pts = [(n.location.lon, n.location.lat) for n in w.nodes if n.location.valid()]
        if len(pts) > 1:
            geom[w.id] = pts
    return rels, xy, geom


def _admin_kind(level, name):
    if level == "4":
        return "province"
    if name.startswith(("อำเภอ", "เขต")):
        return "district"
    if level == "6" and any("\u0e00" <= ch <= "\u0e7f" for ch in name):
        return "district"  # อำเภอ/เขตที่ OSM ตั้งชื่อไม่มีคำนำหน้า (เช่น "วัฒนา") ใช้เป็นจุดอ้างอิงตอนจับคู่กับชุดข้อมูล
    if name.startswith(("ตำบล", "แขวง")):
        return "subdistrict"
    if level in ("8", "9") and any("\u0e00" <= ch <= "\u0e7f" for ch in name):
        return "subdistrict"  # ตำบลที่ OSM ตั้งชื่อไม่มีคำนำหน้า (admin_level 8 ของไทยคือตำบล)
    return None


def assemble_rings(ways):
    """ต่อเส้นขอบ (list ของ [(lon, lat)]) ที่ปลายตรงกันเป็นวงปิด วงที่ยังเปิดอยู่จะปิดด้วยเส้นตรง"""
    pool = [list(w) for w in ways if len(w) > 1]
    rings = []
    while pool:
        ring = pool.pop()
        grew = True
        while grew and ring[0] != ring[-1]:
            grew = False
            for i, w in enumerate(pool):
                if w[0] == ring[-1]:
                    ring += w[1:]
                elif w[-1] == ring[-1]:
                    ring += w[::-1][1:]
                elif w[-1] == ring[0]:
                    ring = w[:-1] + ring
                elif w[0] == ring[0]:
                    ring = w[::-1][:-1] + ring
                else:
                    continue
                pool.pop(i)
                grew = True
                break
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        if len(ring) >= 4:
            rings.append(ring)
    return rings


def _bbox(rings):
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def point_in_rings(pt, rings):
    """ray casting แบบ even-odd ข้ามหลายวง (ไม่รองรับรู ถือเป็นพื้นที่ทึบ)"""
    x, y = pt
    inside = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
    return inside


def interior_point(rings):
    """จุดที่อยู่ในพื้นที่แน่นอน: จุดกึ่งกลางกรอบตามแกนที่ค่าเฉลี่ยของ y ถ้าไม่ตกในพื้นที่ใช้กึ่งกลางช่วงกว้างสุดของเส้นตัดแนวนอน"""
    x0, y0, x1, y1 = _bbox(rings)
    for frac in (0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8):
        y = y0 + (y1 - y0) * frac
        xs = []
        for ring in rings:
            for (ax, ay), (bx, by) in zip(ring, ring[1:]):
                if (ay > y) != (by > y):
                    xs.append(ax + (y - ay) * (bx - ax) / (by - ay))
        xs.sort()
        spans = [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]
        if spans:
            a, b = max(spans, key=lambda s: s[1] - s[0])
            return ((a + b) / 2, y)
    return None


def admin_places(rels, xy, geom, isos):
    """จังหวัดใน isos และอำเภอ/เขต/ตำบล/แขวงในจังหวัดนั้น
    อยู่ในจังหวัดถ้าถูกโยงด้วย subarea หรือจุดแทนตำแหน่งตกในเส้นขอบของจังหวัด
    จุดแทน: โหนด label/admin_centre ก่อน ไม่มีใช้จุดในพื้นที่จากเส้นขอบ ไม่มีทั้งสองอย่างจะข้ามและนับ noPoint
    คืน (รายการ place, สถิติ)"""
    stats = {"province": 0, "district": 0, "subdistrict": 0, "noPoint": 0, "notInRegion": 0, "missingProvince": 0}
    roots = {i for i, r in rels.items() if r["level"] == "4" and r["iso"] in isos}
    stats["missingProvince"] = len(set(isos) - {rels[i]["iso"] for i in roots})

    def rings_of(r):
        return assemble_rings([geom[w] for w in r["outer"] if w in geom])

    prov = {}
    for i in sorted(roots):
        rg = rings_of(rels[i])
        if rg:
            prov[i] = (_bbox(rg), rg)

    linked, stack = set(), sorted(roots)
    while stack:  # ตามลิงก์ subarea
        i = stack.pop()
        if i in linked or i not in rels:
            continue
        linked.add(i)
        stack.extend(rels[i]["sub"])

    def point(r):
        ref = r["centre"].get("label") or r["centre"].get("admin_centre")
        if ref in xy:
            return xy[ref]
        rg = rings_of(r)
        return interior_point(rg) if rg else None

    def in_region(pt):
        for (bx0, by0, bx1, by1), rg in prov.values():
            if bx0 <= pt[0] <= bx1 and by0 <= pt[1] <= by1 and point_in_rings(pt, rg):
                return True
        return False

    out = []
    for rid in sorted(rels):
        r = rels[rid]
        kind = _admin_kind(r["level"], r["name"])
        if not kind or not r["name"]:
            continue
        if kind == "province" and rid not in roots:
            continue
        pt = point(r)
        if pt is None:
            if rid in linked:
                stats["noPoint"] += 1
            continue
        if rid not in linked and not in_region(pt):
            stats["notInRegion"] += 1
            continue
        out.append({"id": f"r{rid}", "name": r["name"], "nameEn": r["nameEn"] or None, "aliases": [],
                    "kind": kind, "lonlat": [round(pt[0], 6), round(pt[1], 6)]})
        stats[kind] += 1
    return out, stats


def _bare(name):
    for pre in ("อำเภอ", "เขต", "ตำบล", "แขวง", "จังหวัด"):
        if name.startswith(pre):
            return name[len(pre):].strip()
    return name


THAI_ADMIN_DIR = ROOT / "data/city/download/thai-province-data"  # kongvut/thai-province-data (MIT)
_LIMIT_M = {"province": float("inf"), "district": 150_000, "subdistrict": 40_000}


def read_thai_admin(directory):
    """อ่าน province.json, district.json, sub_district.json (ชุดข้อมูลจังหวัด/อำเภอ/ตำบล)"""
    d = Path(directory)
    return tuple(json.loads((d / f"{n}.json").read_text(encoding="utf-8")) for n in ("province", "district", "sub_district"))


def _mean(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)) if pts else None


def thai_admin_places(provinces, districts, subdistricts, osm_admin):
    """รายการจังหวัด/อำเภอ/ตำบลครบจากชุดข้อมูล พิกัดมาจาก
    1) จุดของ relation OSM ที่ชื่อเดียวกันและอยู่ใกล้จุดอ้างอิง 2) lat/long ของตำบลในชุดข้อมูล
    3) ค่าเฉลี่ยพิกัดตำบลของอำเภอ/จังหวัดนั้น  ไม่มีพิกัดจากทางใดเลย: ข้ามและนับ noPoint (ไม่เดา)
    คืน (รายการ place, สถิติ) ใช้รหัส th-p/th-d/th-s ตามรหัสของชุดข้อมูล"""
    stats = {"province": 0, "district": 0, "subdistrict": 0, "fromOsm": 0, "fromDataset": 0, "fromMean": 0,
             "noPoint": 0, "osmUnmatched": 0}
    sub_by_d = {}
    for t in subdistricts:
        sub_by_d.setdefault(t["district_id"], []).append(t)
    dist_by_p = {}
    for x in districts:
        dist_by_p.setdefault(x["province_id"], []).append(x)

    def own(t):
        return (float(t["long"]), float(t["lat"])) if t.get("lat") not in (None, "") and t.get("long") not in (None, "") else None

    d_mean = {x["id"]: _mean([c for c in map(own, sub_by_d.get(x["id"], [])) if c]) for x in districts}
    p_mean = {}
    for pr in provinces:
        pts = [c for x in dist_by_p.get(pr["id"], []) for t in sub_by_d.get(x["id"], []) if (c := own(t))]
        p_mean[pr["id"]] = _mean(pts)

    index = {}
    for a in osm_admin:
        index.setdefault((a["kind"], _bare(a["name"])), []).append(a)
    used = set()

    def match(kind, name, ref):
        best = None
        for a in index.get((kind, name), ()):
            if a["id"] in used:
                continue
            dist = 0.0 if ref is None else haversine_m(ref, a["lonlat"])
            if dist <= _LIMIT_M[kind] and (best is None or dist < best[0]):
                best = (dist, a)
        if best:
            used.add(best[1]["id"])
            return best[1]
        return None

    def record(pid, name, name_en, bare, kind, lonlat):
        return {"id": pid, "name": name, "nameEn": name_en or None, "aliases": [bare] if bare != name else [],
                "kind": kind, "lonlat": [round(lonlat[0], 6), round(lonlat[1], 6)]}

    def en(prefix, name):
        return f"{(prefix or {}).get('en', '')} {name['en']}".strip() if name.get("en") else None

    out = []

    def add(pid, name, name_en, bare, kind, osm, ds, mean):
        if osm:
            pt = osm["lonlat"]
            stats["fromOsm"] += 1
        elif ds:
            pt = ds
            stats["fromDataset"] += 1
        elif mean:
            pt = mean
            stats["fromMean"] += 1
        else:
            stats["noPoint"] += 1
            return
        out.append(record(pid, name, name_en, bare, kind, pt))
        stats[kind] += 1

    for pr in provinces:
        bare = pr["name"]["th"]
        name = bare if bare == "กรุงเทพมหานคร" else "จังหวัด" + bare
        add(f"th-p{pr['id']}", name, pr["name"].get("en"), bare, "province", match("province", bare, None), None, p_mean[pr["id"]])
    # ตำบลที่มีพิกัดในชุดข้อมูลจับคู่ก่อน ที่ไม่มีค่อยจับคู่โดยใช้จุดของอำเภอเป็นข้อมูลอ้างอิง
    pref_of_d = {x["id"]: x["province_id"] for x in districts}
    for x in districts:
        ref = d_mean[x["id"]] or p_mean.get(pref_of_d[x["id"]])
        bare = x["name"]["th"]
        add(f"th-d{x['id']}", x["prefix"]["th"] + bare, en(x["prefix"], x["name"]), bare, "district",
            match("district", bare, ref), None, d_mean[x["id"]])
    todo = []
    for x in districts:
        for t in sub_by_d.get(x["id"], []):
            todo.append((own(t) is None, t, x))
    for _, t, x in sorted(todo, key=lambda r: r[0]):
        ds = own(t)
        ref = ds or d_mean[x["id"]]
        bare = t["name"]["th"]
        add(f"th-s{t['id']}", t["prefix"]["th"] + bare, en(t["prefix"], t["name"]), bare, "subdistrict",
            match("subdistrict", bare, ref), ds, None)
    stats["osmUnmatched"] = len(osm_admin) - len(used)
    return sorted(out, key=lambda r: r["id"]), stats


def merge_admin(places, admin):
    """ใส่รายการปกครองจาก relation และตัดจุด place=* ชนิดเดียวกันที่ชื่อเหมือนกัน ห่างไม่เกิน 5 กม. (ถือว่าซ้ำ)"""
    key = {}
    for a in admin:
        key.setdefault((a["kind"], _bare(a["name"])), []).append(a["lonlat"])
    kept = []
    for p in places:
        near = key.get((p["kind"], _bare(p["name"])), ())
        if any(haversine_m(p["lonlat"], q) <= 5000 for q in near):
            continue
        kept.append(p)
    return kept + admin


def road_places(graph: CityGraph):
    """ถนนที่มีชื่อ 1 รายการต่อชื่อ ใช้จุดกลางของช่วงที่ยาวสุด"""
    best = {}
    first_way = {}
    a = graph.a
    for i in range(graph.segment_count):
        ni = int(a["name"][i])
        if ni < 0 or not a["fwd"][i] and a["reverse"][i] >= 0:
            continue
        L = float(a["length"][i])
        w = int(a["way"][i])
        first_way[ni] = min(first_way.get(ni, w), w)
        if ni not in best or L > best[ni][0]:
            best[ni] = (L, i)
    out = []
    for ni, (_, i) in sorted(best.items()):
        o, e = int(a["geo_off"][i]), int(a["geo_off"][i + 1])
        p = a["geo_xy"][o + (e - o) // 2]
        out.append({"id": f"road-w{first_way[ni]}", "name": graph.names[ni], "nameEn": None, "aliases": [],
                    "kind": "road", "lonlat": [round(float(p[0]), 6), round(float(p[1]), 6)]})
    return out


def build_places(graph, pois):
    seen, out = set(), []
    for r in road_places(graph) + sorted(pois, key=lambda r: r["id"]):
        if r["id"] not in seen:
            seen.add(r["id"])
            out.append(r)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--admin", default=",".join(ADMIN_DONE), help="ภาคที่เพิ่มจังหวัด/อำเภอ/ตำบล คั่นด้วยจุลภาค หรือ none")
    args = ap.parse_args(argv)
    regions = [x for x in args.admin.split(",") if x and x != "none"]
    unknown = [x for x in regions if x not in ADMIN_REGIONS]
    if unknown:
        print(f"ไม่รู้จักภาค: {unknown} มี {list(ADMIN_REGIONS)}", file=sys.stderr)
        return 2
    t0 = time.time()
    if not PBF.is_file():
        print(f"ไม่พบ {PBF}", file=sys.stderr)
        return 1
    print("อ่าน pbf ...", flush=True)
    ways, pois = read_pbf(PBF)
    t1 = time.time()
    print(f"  ทาง {len(ways)} สถานที่ {len(pois)} ({t1 - t0:.0f} วินาที)", flush=True)
    graph = build_graph(ways, SERVICE_BBOX)
    del ways
    t2 = time.time()
    graph.save(OUT)
    places = build_places(graph, pois)
    if regions:
        isos = [i for r in regions for i in ADMIN_REGIONS[r]]
        rels, xy, geom = read_admin_relations(PBF, isos)
        admin, st = admin_places(rels, xy, geom, isos)
        print(f"ปกครองจาก OSM {regions}: {st}")
        if THAI_ADMIN_DIR.is_dir():
            admin, st2 = thai_admin_places(*read_thai_admin(THAI_ADMIN_DIR), admin)
            print(f"ปกครองจากชุดข้อมูลจังหวัด/อำเภอ/ตำบล: {st2}")
        else:
            print(f"ไม่พบ {THAI_ADMIN_DIR} ใช้เฉพาะข้อมูลจาก OSM")
        places = merge_admin(places, admin)
    (OUT / "places.json").write_text(json.dumps(places, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kinds = defaultdict(int)
    for p in places:
        kinds[p["kind"]] += 1
    print(f"กราฟ: ช่วงถนน {graph.segment_count} โหนด {graph.node_count} (สร้าง {t2 - t1:.0f} วินาที)")
    print(f"สถานที่ {len(places)}: {dict(kinds)}")
    print(f"รวม {time.time() - t0:.0f} วินาที -> {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
