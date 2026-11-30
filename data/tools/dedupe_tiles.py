"""Remove buildings drawn twice because the same OSM way sits in two tile files (grid tile + hand-built district, district + district, grid + grid).

Same id + same centroid (5 decimals of lon/lat) + same base/height = the same building. One copy is kept: a hand-built district wins over a grid tile,
districts rank in alphabetical order, between two grid tiles the one whose cell contains the centroid wins. Rewrites only the files that change and updates
`nb` in index.json. Run:  python3 tools/dedupe_tiles.py [--dry-run] [--backup DIR]
"""
import argparse, collections, glob, json, math, os, shutil

D = os.path.join(os.path.dirname(__file__), "..", "src", "traffic_nexus_model", "web", "landmarks")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--backup")
    a = ap.parse_args()
    files = sorted(f for f in glob.glob(os.path.join(D, "*.json")) if os.path.basename(f) not in ("index.json", "places.json"))
    docs, occ = {}, collections.defaultdict(list)
    for f in files:
        d = json.load(open(f)); docs[f] = d; o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1])); bb = d["bbox"]
        for i, b in enumerate(d["buildings"]):
            p = b["p"]; lon = o[0] + sum(v[0] for v in p) / len(p) / kx; lat = o[1] + sum(v[1] for v in p) / len(p) / 110540
            inside = bb[0] <= lon < bb[2] and bb[1] <= lat < bb[3]
            occ[(b["id"], round(lon, 5), round(lat, 5), round(b.get("b", 0)), round(b["h"]))].append((f, i, bool(d.get("grid")), inside))
    drop = collections.defaultdict(set)
    for v in occ.values():
        if len({x[0] for x in v}) < 2: continue
        # rank: hand-built first, then centroid-inside, then file name
        best = sorted(v, key=lambda x: (x[2], not x[3], os.path.basename(x[0])))[0]
        for x in v:
            if x is not best and x[0] != best[0]: drop[x[0]].add(x[1])
    total = sum(len(s) for s in drop.values())
    print(f"{total} duplicate buildings in {len(drop)} files")
    if a.dry_run: return
    idx_path = os.path.join(D, "index.json"); idx = json.load(open(idx_path)); byid = {x["id"]: x for x in idx["districts"]}
    for f, s in drop.items():
        if a.backup: os.makedirs(a.backup, exist_ok=True); shutil.copy2(f, a.backup)
        d = docs[f]; d["buildings"] = [b for i, b in enumerate(d["buildings"]) if i not in s]
        with open(f, "w") as fh: json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
        if d["id"] in byid: byid[d["id"]]["nb"] = len(d["buildings"])
    with open(idx_path, "w") as fh: json.dump(idx, fh, ensure_ascii=False, separators=(",", ":"))
    print("done")


if __name__ == "__main__": main()
