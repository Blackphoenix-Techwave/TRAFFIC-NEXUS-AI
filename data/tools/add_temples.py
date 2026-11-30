#!/usr/bin/env python3
"""Mark temple buildings (chedi / prang / mondop / ubosot / sala) in the tile files that are already built, by name -- same rule as build_district.mark_temples, no OSM re-read."""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_district as bd  # noqa: E402

LAND = os.path.join(os.path.dirname(HERE), "src", "traffic_nexus_model", "web", "landmarks")
tot = tiles = 0
for f in sorted(os.listdir(LAND)):
    if not f.endswith(".json") or f in ("index.json", "places.json"):
        continue
    p = os.path.join(LAND, f)
    with open(p, encoding="utf-8") as fh:
        d = json.load(fh)
    n = bd.mark_temples(d["buildings"])
    if n:
        with open(p, "w", encoding="utf-8") as fh:
            json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
        tot += n
        tiles += 1
print("temples marked:", tot, "in", tiles, "tiles")
