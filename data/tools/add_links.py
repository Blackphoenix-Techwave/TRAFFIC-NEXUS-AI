"""Add highway=motorway_link / trunk_link / primary_link ways (ramps) to the existing tiles, without rebuilding buildings.

The tile builder only kept a link when it carried a bridge tag, so most interchange ramps are missing and expressway ramps stop in mid air.
This script reads the local OSM extract twice (ways, then only the nodes those ways use), converts each link to tile metres and appends it to every tile whose
box (+ margin) it touches, unless that tile already holds the same way id. `e` follows the builder rule (bridge/viaduct with layer >= 1); tools/fix_decks.py then
elevates ramps that touch a deck and builds their ground-to-deck profile.

    python3 tools/add_links.py /path/to/thailand.osm.pbf
"""
import glob, json, math, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_district as bd  # noqa: E402
import pbf_extract as px  # noqa: E402

LAND = os.path.join(os.path.dirname(HERE), "src", "traffic_nexus_model", "web", "landmarks")
LINKS = {"motorway_link", "trunk_link", "primary_link"}
BKK = (100.30, 13.45, 100.98, 14.00)
MARGIN = 0.002


def main(pbf):
    t0 = time.time()
    ways = {}
    for data in px.blobs(pbf):                                           # pass 1: link ways only (cheap: dense-node groups are skipped)
        st, groups, gran, lao, lno = px.block(data)
        for g in groups:
            for fn, _, v in px.fields(g):
                if fn != 3: continue
                wid, keys, vals, refs = 0, [], [], []
                for f2, _, x in px.fields(v):
                    if f2 == 1: wid = x
                    elif f2 == 2: keys = px.packed(x)
                    elif f2 == 3: vals = px.packed(x)
                    elif f2 == 8: refs = px.packed(x, True, True)
                tags = {st[a]: st[b] for a, b in zip(keys, vals)}
                if tags.get("highway") in LINKS and len(refs) >= 2: ways[wid] = (tags, refs)
    need = {r for _, refs in ways.values() for r in refs}
    print("pass 1: %d link ways, %d nodes needed (%.0fs)" % (len(ways), len(need), time.time() - t0), flush=True)
    coords = {}
    for data in px.blobs(pbf):                                           # pass 2: coordinates of those nodes
        st, groups, gran, lao, lno = px.block(data)
        for g in groups:
            for fn, _, v in px.fields(g):
                if fn != 2: continue
                ids_, lats, lons = [], [], []
                for f2, _, x in px.fields(v):
                    if f2 == 1: ids_ = px.packed(x, True, True)
                    elif f2 == 8: lats = px.packed(x, True, True)
                    elif f2 == 9: lons = px.packed(x, True, True)
                for j, nid in enumerate(ids_):
                    if nid in need: coords[nid] = (1e-9 * (lao + gran * lats[j]), 1e-9 * (lno + gran * lons[j]))
    print("pass 2: %d coordinates (%.0fs)" % (len(coords), time.time() - t0), flush=True)
    items = []
    for wid, (tags, refs) in ways.items():
        pts = [(coords[r][1], coords[r][0]) for r in refs if r in coords]                                   # (lon, lat)
        if len(pts) < 2: continue
        if not any(BKK[0] <= lo <= BKK[2] and BKK[1] <= la <= BKK[3] for lo, la in pts): continue
        hw = tags["highway"]; layer = bd.num(tags.get("layer"))
        bridge = tags.get("bridge") in ("yes", "viaduct", "covered")
        items.append({"id": wid, "k": hw, "e": 1 if bridge and int(layer or 1) >= 1 else 0, "w": 12 if hw.startswith("motorway") else 7, "n": tags.get("name:th") or tags.get("name") or "", "ll": pts})
    print("links in Bangkok:", len(items), flush=True)
    added = touched = 0
    for f in sorted(glob.glob(os.path.join(LAND, "*.json"))):
        if os.path.basename(f) in ("index.json", "places.json"): continue
        d = json.load(open(f, encoding="utf-8")); o = d["origin"]; w, s, e_, n = d["bbox"]
        kx = 111320.0 * math.cos(math.radians(o[1])); have = {r["id"] for r in d["roads"]}; new = []
        for it in items:
            if it["id"] in have: continue
            if not any(w - MARGIN <= lo <= e_ + MARGIN and s - MARGIN <= la <= n + MARGIN for lo, la in it["ll"]): continue
            p = [((lo - o[0]) * kx, (la - o[1]) * 110574.0) for lo, la in it["ll"]]
            new.append({"id": it["id"], "k": it["k"], "e": it["e"], "w": it["w"], "n": it["n"], "p": bd.r1(bd.dp(p, 0.8))})
        if new:
            d["roads"].extend(new); added += len(new); touched += 1
            with open(f, "w", encoding="utf-8") as fh: json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
    print("added %d road entries to %d tiles (%.0fs)" % (added, touched, time.time() - t0), flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 2: raise SystemExit(__doc__)
    main(sys.argv[1])
