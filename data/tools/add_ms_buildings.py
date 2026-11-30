"""Add building footprints from Microsoft Global ML Building Footprints (ODbL) where OpenStreetMap has none.

OSM has almost no buildings in many outer districts, so the 3D tiles there are empty. The Microsoft dataset (satellite-derived outlines, ODbL 1.0) fills the gaps.
Source files: global-buildings.geojsonl quadkey partitions (*.csv.gz, one GeoJSON Feature per line) downloaded into a directory of its own.

    python3 -I tools/add_ms_buildings.py scan  DIR              # per grid cell: footprints, tile exists?, writes DIR/cells_to_build.txt (cells with >= 25 footprints and no tile)
    python3 -I tools/add_ms_buildings.py merge DIR [--dry-run]  # append footprints to every grid tile (hand-built districts are left alone)

A footprint is skipped when it overlaps / sits next to an OSM building of the tile, lies on an expressway or ramp (the model often reads viaducts as buildings), or is tiny.
Added buildings carry src "ms"; heights are a guess (the dataset's height is used when present).
"""
import collections, glob, gzip, hashlib, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_district as bd  # noqa: E402

LAND = os.path.join(os.path.dirname(HERE), "src", "traffic_nexus_model", "web", "landmarks")
BKK = (100.30, 13.45, 100.98, 14.00)
G = bd.GRID
COLORS = ["#d9d2c3", "#e7dfcf", "#cfc8b8", "#e9e1d0", "#c9c3b5", "#ddd5c4"]
MIN_AREA, MAX_AREA = 18.0, 12000.0


def features(dirpath):
    for f in sorted(glob.glob(os.path.join(dirpath, "*.csv.gz"))):
        with gzip.open(f, "rt", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line: continue
                try:
                    ft = json.loads(line)
                    g = ft["geometry"]
                    if g["type"] != "Polygon": continue
                    ring = g["coordinates"][0]
                except Exception:
                    continue
                lo = [p[0] for p in ring]; la = [p[1] for p in ring]
                if not (BKK[0] <= sum(lo) / len(lo) <= BKK[2] and BKK[1] <= sum(la) / len(la) <= BKK[3]): continue
                h = ((ft.get("properties") or {}).get("height"))
                yield ring, h if isinstance(h, (int, float)) and h > 0 else None


def cell_of(lon, lat):
    return int((lon - G["lon0"]) // G["dlon"]), int((lat - G["lat0"]) // G["dlat"])


def poly_area(p):
    return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2


def scan(dirpath):
    cnt = collections.Counter()
    for ring, _ in features(dirpath):
        cnt[cell_of(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))] += 1
    todo = []
    for (c, r), n in sorted(cnt.items()):
        if n >= 25 and not os.path.isfile(os.path.join(LAND, "g-%d-%d.json" % (c, r))): todo.append("g-%d-%d" % (c, r))
    with open(os.path.join(dirpath, "cells_to_build.txt"), "w") as fh: fh.write("\n".join(todo))
    have = sum(1 for (c, r) in cnt if os.path.isfile(os.path.join(LAND, "g-%d-%d.json" % (c, r))))
    print("footprints:", sum(cnt.values()), "cells:", len(cnt), "with tile:", have, "need a tile (>=25 footprints):", len(todo))


def merge(dirpath, dry, ratio=0.5):
    by_cell = collections.defaultdict(list)
    for ring, h in features(dirpath):
        by_cell[cell_of(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))].append((ring, h))
    added = skipped = 0; touched = 0
    for (c, r), items in sorted(by_cell.items()):
        fp = os.path.join(LAND, "g-%d-%d.json" % (c, r))
        if not os.path.isfile(fp): continue
        d = json.load(open(fp, encoding="utf-8"))
        if not d.get("grid"): continue
        o = d["origin"]; kx = 111320.0 * math.cos(math.radians(o[1]))
        osm = [b for b in d["buildings"] if b.get("src") != "ms"]
        had_ms = len(osm) != len(d["buildings"]); d["buildings"] = osm                          # re-runs start from the OSM buildings only (idempotent)
        if len(osm) >= ratio * len(items): continue                                          # OSM already draws this tile (it holds at least `ratio` as many buildings as the satellite outlines): leave it alone
        cellsz = 25.0; grid = collections.defaultdict(list)
        for b in osm:
            xs = [v[0] for v in b["p"]]; ys = [v[1] for v in b["p"]]; bb = (min(xs) - 6, min(ys) - 6, max(xs) + 6, max(ys) + 6)
            for gx in range(int(bb[0] // cellsz), int(bb[2] // cellsz) + 1):
                for gy in range(int(bb[1] // cellsz), int(bb[3] // cellsz) + 1): grid[(gx, gy)].append(bb)
        gnd = collections.defaultdict(list)                                                    # ground carriageways (any class): a footprint whose centre lies on one is not a building
        for rd in d["roads"]:
            if rd.get("e") or rd["k"] == "footway" or rd["k"].startswith("rail"): continue
            hw = (rd.get("w") or 7) / 2
            for i in range(len(rd["p"]) - 1):
                (x1, y1), (x2, y2) = rd["p"][i], rd["p"][i + 1]; L = math.hypot(x2 - x1, y2 - y1); n = max(1, int(L // 5))
                for k in range(n + 1): gnd[(int((x1 + (x2 - x1) * k / n) // 10), int((y1 + (y2 - y1) * k / n) // 10))].append((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n, hw))
        road = collections.defaultdict(list)                                                   # expressway / ramp / flyover centrelines sampled every 6 m
        for rd in d["roads"]:
            if rd["k"] in ("motorway", "motorway_link", "trunk", "trunk_link", "primary_link") or (rd["k"] == "primary" and rd.get("e")):
                hw = (rd.get("w") or 9) / 2 + 3
                for i in range(len(rd["p"]) - 1):
                    (x1, y1), (x2, y2) = rd["p"][i], rd["p"][i + 1]; L = math.hypot(x2 - x1, y2 - y1); n = max(1, int(L // 6))
                    for k in range(n + 1): road[(int((x1 + (x2 - x1) * k / n) // 12), int((y1 + (y2 - y1) * k / n) // 12))].append((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n, hw))
        lms = [(l["x"], l["y"]) for l in d.get("landmarks", []) if l.get("type") != "cable_bridge"]               # hand-built landmark models: no satellite footprints within 55 m
        new = []
        for ring, h in items:
            p = [((lo - o[0]) * kx, (la - o[1]) * 110574.0) for lo, la in ring[:-1]] if ring[0] == ring[-1] else [((lo - o[0]) * kx, (la - o[1]) * 110574.0) for lo, la in ring]
            if len(p) < 3: continue
            a = poly_area(p)
            if a < MIN_AREA or a > MAX_AREA: skipped += 1; continue
            cx = sum(v[0] for v in p) / len(p); cy = sum(v[1] for v in p) / len(p)
            xs = [v[0] for v in p]; ys = [v[1] for v in p]
            if any(math.hypot(cx - lx, cy - ly) < 55 for lx, ly in lms): skipped += 1; continue
            if any(math.hypot(rx - cx, ry - cy) <= hw for gx in (-1, 0, 1) for gy in (-1, 0, 1) for rx, ry, hw in gnd.get((int(cx // 10) + gx, int(cy // 10) + gy), ())): skipped += 1; continue
            if any(bb[0] <= cx <= bb[2] and bb[1] <= cy <= bb[3] for bb in grid.get((int(cx // cellsz), int(cy // cellsz)), ())): skipped += 1; continue      # sits on / right beside an OSM building
            if any(math.hypot(rx - cx, ry - cy) <= hw for gx in (-1, 0, 1) for gy in (-1, 0, 1) for rx, ry, hw in road.get((int(cx // 12) + gx, int(cy // 12) + gy), ())): skipped += 1; continue   # on a deck / ramp
            wid = 7_000_000_000 + (c * 1000 + r) * 100000 + len(new)
            jit = int(hashlib.md5(str(wid).encode()).hexdigest()[:4], 16) / 65535.0
            hh = round(h, 1) if h else round((5.0 + 2.5 * jit) if a < 220 else (7.0 + 5 * jit) if a < 800 else (9.0 + 8 * jit), 1)
            pp = bd.r1(bd.dp(p, 0.6))
            if len(pp) < 3: continue
            new.append({"id": wid, "n": "", "p": pp, "h": hh, "src": "ms", "c": COLORS[int(jit * 997) % len(COLORS)], "k": "house" if a < 260 else "plain"})
        if new or had_ms:
            added += len(new); touched += 1
            if not dry:
                d["buildings"].extend(new); d["built_from"] = "OpenStreetMap contributors (ODbL); some outlines: Microsoft Global ML Building Footprints (ODbL)"
                with open(fp, "w", encoding="utf-8") as fh: json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
    print("added %d footprints to %d tiles, skipped %d%s" % (added, touched, skipped, " (dry run)" if dry else ""))


if __name__ == "__main__":
    if len(sys.argv) < 3: raise SystemExit(__doc__)
    if sys.argv[1] == "scan": scan(sys.argv[2])
    elif sys.argv[1] == "merge": merge(sys.argv[2], "--dry-run" in sys.argv, float(next((a.split("=")[1] for a in sys.argv if a.startswith("--ratio=")), 0.5)))
    else: raise SystemExit(__doc__)
