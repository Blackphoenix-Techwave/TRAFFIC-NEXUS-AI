#!/usr/bin/env python3
"""Build the whole-Bangkok 3D tile set, resumable, nearest-the-centre first.

    python3 tools/build_grid.py --limit 20            # build up to 20 missing tiles
    python3 tools/build_grid.py --limit 20 --delay 4  # seconds between Overpass calls (be polite; default 5)
    python3 tools/build_grid.py --dry-run             # just count the tiles

Tiles are `g-<col>-<row>` (see GRID in build_district.py). Tiles overlapping a hand-built district (tools/districts/*.json that are not grid tiles) are skipped so the
two never draw over each other. Tiles with almost no buildings (river, farmland) are recorded in tools/cache/grid_empty.json and not retried.
After building, the tile index web/landmarks/index.json is regenerated (the map reads it to know which tiles exist).
"""
import argparse
import json
import math
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import build_district as bd  # noqa: E402

LAND = os.path.join(ROOT, "src", "traffic_nexus_model", "web", "landmarks")
EMPTY = os.path.join(HERE, "cache", "grid_empty.json")
BKK = (100.33, 13.49, 100.94, 13.96)          # w, s, e, n  (Bangkok Metropolitan Region core + the eastern/western outskirts)
CENTRE = (100.5383, 13.765)


def hand_boxes():
    out = []
    d = os.path.join(HERE, "districts")
    for f in os.listdir(d):
        if f.endswith(".json") and not f.startswith("g-"):
            with open(os.path.join(d, f), encoding="utf-8") as fh:
                out.append(json.load(fh)["bbox"])
    return out


def tiles():
    g = bd.GRID
    c0, c1 = int((BKK[0] - g["lon0"]) / g["dlon"]), int((BKK[2] - g["lon0"]) / g["dlon"])
    r0, r1 = int((BKK[1] - g["lat0"]) / g["dlat"]), int((BKK[3] - g["lat0"]) / g["dlat"])
    hb = hand_boxes()
    res = []
    for c in range(c0, c1 + 1):
        for r in range(r0, r1 + 1):
            w, s, e, n = g["lon0"] + c * g["dlon"], g["lat0"] + r * g["dlat"], g["lon0"] + (c + 1) * g["dlon"], g["lat0"] + (r + 1) * g["dlat"]
            area = (e - w) * (n - s)
            cover = sum(max(0, min(e, b[2]) - max(w, b[0])) * max(0, min(n, b[3]) - max(s, b[1])) for b in hb)
            if cover >= 0.9 * area:                       # fully inside hand-built districts: nothing to add (partial overlaps are built; build_district cuts the duplicate part out)
                continue
            d = math.hypot(((w + e) / 2 - CENTRE[0]) * 108000, ((s + n) / 2 - CENTRE[1]) * 110574)
            res.append((d, "g-%d-%d" % (c, r)))
    res.sort()
    return [t for _, t in res]


def write_index():
    items, places, seen = [], [], set()
    for f in sorted(os.listdir(LAND)):
        if not f.endswith(".json") or f in ("index.json", "places.json"):
            continue
        with open(os.path.join(LAND, f), encoding="utf-8") as fh:
            d = json.load(fh)
        items.append({"id": d["id"], "n": d["name"], "c": d["origin"], "bb": d["bbox"], "nb": len(d["buildings"]), "kb": round(os.path.getsize(os.path.join(LAND, f)) / 1024)})
        lon0, lat0 = d["origin"]
        kx = 111320.0 * math.cos(math.radians(lat0))
        for b in d["buildings"]:
            nm = (b.get("n") or "").strip()
            if not nm or b.get("cov") and False:
                continue
            xs = [p[0] for p in b["p"]]
            ys = [p[1] for p in b["p"]]
            lon, lat = round(lon0 + (sum(xs) / len(xs)) / kx, 5), round(lat0 + (sum(ys) / len(ys)) / 110574.0, 5)
            key = (nm, round(lon, 3), round(lat, 3))                       # parts of one building share a name: keep one per ~100 m
            if key in seen:
                continue
            seen.add(key)
            places.append([nm, lon, lat, round(b["h"]), b["k"]])
    with open(os.path.join(LAND, "index.json"), "w", encoding="utf-8") as fh:
        json.dump({"districts": items}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(LAND, "places.json"), "w", encoding="utf-8") as fh:                  # named buildings of every tile: the search box matches against this in the browser
        json.dump({"places": places}, fh, ensure_ascii=False, separators=(",", ":"))
    return len(items)


def has_deck(path):
    try:
        d = json.load(open(path, encoding="utf-8"))
    except Exception:
        return False
    return any(r.get("e") and r.get("k") in ("motorway", "motorway_link", "trunk", "primary") for r in d.get("roads", []))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=10)
    ap.add_argument("--delay", type=float, default=5.0)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--pbf", help="build from a local OSM .pbf (Geofabrik thailand) instead of Overpass: no rate limit, one pass per --chunk tiles")
    ap.add_argument("--chunk", type=int, default=120)
    ap.add_argument("--keep-all", action="store_true", help="keep every built tile even with < 25 OSM buildings (cells filled later from another footprint source)")
    ap.add_argument("--tiles", help="comma-separated tile ids (or @file with one per line) to build even if they were recorded empty: used for cells that only carry an expressway")
    a = ap.parse_args()
    empty = set(json.load(open(EMPTY)) if os.path.isfile(EMPTY) else [])
    todo = [t for t in tiles() if t not in empty and not os.path.isfile(os.path.join(LAND, t + ".json"))]
    if a.tiles:
        want = open(a.tiles[1:]).read().split() if a.tiles.startswith("@") else a.tiles.split(",")
        known = set(tiles())
        todo = [t for t in want if t in known and not os.path.isfile(os.path.join(LAND, t + ".json"))]
    allt = tiles()
    print("tiles total=%d built=%d empty=%d todo=%d" % (len(allt), sum(os.path.isfile(os.path.join(LAND, t + ".json")) for t in allt), len(empty), len(todo)))
    if a.dry_run:
        return
    if a.pbf:
        import pbf_extract
        batch = todo[:a.limit]
        for k in range(0, len(batch), a.chunk):
            part = batch[k:k + a.chunk]
            pbf_extract.extract(a.pbf, part, keep=False)                       # writes tools/cache/<id>.osm.v6.json for this chunk only
            for t in part:
                cache = os.path.join(HERE, "cache", t + ".osm.v6.json")
                r = subprocess.run([sys.executable, os.path.join(HERE, "build_district.py"), t], capture_output=True, text=True)
                out = os.path.join(LAND, t + ".json")
                if os.path.isfile(cache):
                    os.remove(cache)                                                 # cache is only needed to build; the 3D file is the product
                ok = r.returncode == 0 and os.path.isfile(out)
                nb = len(json.load(open(out, encoding="utf-8"))["buildings"]) if ok else 0
                if ok and nb < 25 and (a.keep_all or has_deck(out)):                                   # no buildings but an expressway / flyover crosses the cell: keep it so the deck is not cut
                    empty.discard(t)
                    json.dump(sorted(empty), open(EMPTY, "w"))
                    print(t, "kept: %d buildings + elevated roads" % nb, flush=True)
                    continue
                if ok and nb < 25:
                    os.remove(out)
                    empty.add(t)
                    json.dump(sorted(empty), open(EMPTY, "w"))
                print(t, "ok %d buildings" % nb if ok and nb >= 25 else "empty/failed", flush=True)
            print("index:", write_index(), "districts", flush=True)
        return
    done = 0
    for t in todo[:a.limit]:
        r = subprocess.run([sys.executable, os.path.join(HERE, "build_district.py"), t], capture_output=True, text=True)
        out = os.path.join(LAND, t + ".json")
        if r.returncode != 0 or not os.path.isfile(out):
            print(t, "FAILED:", (r.stderr or r.stdout)[-200:].strip())
            continue
        with open(out, encoding="utf-8") as fh:
            nb = len(json.load(fh)["buildings"])
        if nb < 25:
            os.remove(out)
            empty.add(t)
            os.makedirs(os.path.dirname(EMPTY), exist_ok=True)
            json.dump(sorted(empty), open(EMPTY, "w"))
            print(t, "empty (%d buildings), skipped" % nb)
        else:
            done += 1
            print(t, "ok", nb, "buildings")
        time.sleep(a.delay)
    print("index:", write_index(), "districts")


if __name__ == "__main__":
    main()
