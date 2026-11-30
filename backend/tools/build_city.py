"""สร้างกราฟถนนกรุงเทพฯ จาก data/city/download/thailand-latest.osm.pbf -> data/city/graph/
รัน: uv run python tools/build_city.py  (ใช้ RAM หลาย GB)
"""
from __future__ import annotations

import json
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import osmium  # noqa: E402

from tn.city.geo import SERVICE_BBOX, in_service_area  # noqa: E402
from tn.city.graph import HIGHWAY, CityGraph, build_graph  # noqa: E402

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


def main():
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
