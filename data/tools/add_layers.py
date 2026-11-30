"""Copy the OSM `layer` tag onto deck-class roads (motorway/trunk/primary and their links) in every tile (`lay`), so tools/fix_decks.py can stack crossing decks.

    python3 tools/add_layers.py /path/to/thailand.osm.pbf
"""
import glob, json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pbf_extract as px  # noqa: E402

LAND = os.path.join(os.path.dirname(HERE), "src", "traffic_nexus_model", "web", "landmarks")
KINDS = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link"}


def main(pbf):
    t0 = time.time(); lay = {}
    for data in px.blobs(pbf):
        st, groups, gran, lao, lno = px.block(data)
        for g in groups:
            for fn, _, v in px.fields(g):
                if fn != 3: continue
                wid, keys, vals = 0, [], []
                for f2, _, x in px.fields(v):
                    if f2 == 1: wid = x
                    elif f2 == 2: keys = px.packed(x)
                    elif f2 == 3: vals = px.packed(x)
                tags = {st[a]: st[b] for a, b in zip(keys, vals)}
                if tags.get("highway") in KINDS and "layer" in tags:
                    try: lay[wid] = int(float(tags["layer"].split(";")[0]))
                    except ValueError: pass
    print("ways with a layer tag:", len(lay), "(%.0fs)" % (time.time() - t0), flush=True)
    n = 0; files = 0
    for f in sorted(glob.glob(os.path.join(LAND, "*.json"))):
        if os.path.basename(f) in ("index.json", "places.json"): continue
        d = json.load(open(f, encoding="utf-8")); ch = False
        for r in d["roads"]:
            if r["k"] in KINDS and r["id"] in lay and r.get("lay") != lay[r["id"]]: r["lay"] = lay[r["id"]]; ch = True; n += 1
        if ch:
            files += 1
            with open(f, "w", encoding="utf-8") as fh: json.dump(d, fh, ensure_ascii=False, separators=(",", ":"))
    print("set lay on %d roads in %d tiles" % (n, files), flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 2: raise SystemExit(__doc__)
    main(sys.argv[1])
