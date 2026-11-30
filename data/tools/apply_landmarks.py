"""Put the hand-built landmarks of tools/landmark_models.json into the existing tile JSON without rebuilding from Overpass (build_district.py does the same on a rebuild).
Idempotent: an entry with the same type + name is replaced. Run: python3 tools/apply_landmarks.py"""
import glob, json, math, os
ROOT = os.path.join(os.path.dirname(__file__), "..")
D = os.path.join(ROOT, "src", "traffic_nexus_model", "web", "landmarks")
items = [i for i in json.load(open(os.path.join(ROOT, "tools", "landmark_models.json")))["items"] if i["type"] in ("stadium", "truss_bridge", "girder_bridge", "erawan") or (i["type"] == "cable_bridge" and i["name"] != "สะพานพระราม 8")]    # types that were not in the tiles yet
for f in sorted(glob.glob(os.path.join(D, "g-*.json"))):
    d = json.load(open(f)); bw, bs, be, bn = d["bbox"]; o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1])); ch = False
    for it in items:
        if not (bw <= it["lon"] < be and bs <= it["lat"] < bn): continue
        x, y = (it["lon"] - o[0]) * kx, (it["lat"] - o[1]) * 110540
        d["landmarks"] = [l for l in d["landmarks"] if not (l["type"] == it["type"] and l.get("n") == it["name"])]
        gone = set(it.get("hide_ids", []))
        d["buildings"] = [b for b in d["buildings"] if b["id"] not in gone]
        oo = dict(it["o"])
        if it.get("path_ll"): oo["path"] = [[round((lo - o[0]) * kx, 1), round((la - o[1]) * 110540, 1)] for lo, la in it["path_ll"]]; x = y = 0.0
        if oo.get("path"):                                                                    # footways / cycleways running along the bridge deck would be drawn on top of the model: drop them (they are the bridge's own pavements)
            pth, lim = oo["path"], oo.get("w", 20) / 2 + 5
            def dseg(p):
                best = 1e9
                for k in range(len(pth) - 1):
                    ax, ay = pth[k]; bx, by = pth[k + 1]; dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy or 1
                    u = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)); best = min(best, math.hypot(p[0] - ax - dx * u, p[1] - ay - dy * u))
                return best
            gone_r = [r for r in d["roads"] if r["k"] in ("footway", "cycleway", "path", "pedestrian", "steps") and r["p"] and any(dseg(p) <= lim for p in r["p"])]
            if gone_r: d["roads"] = [r for r in d["roads"] if r not in gone_r]; print("   removed", len(gone_r), "pavement ways beside", it["name"])
        d["landmarks"].append({"type": it["type"], "x": round(x, 1), "y": round(y, 1), "rot": round(math.radians(it.get("rot_deg", 0)), 4), "n": it["name"], "o": oo, **({"z": it["z"]} if it.get("z") else {})}); ch = True; print(os.path.basename(f), it["name"], round(x), round(y))
    if ch: json.dump(d, open(f, "w"), ensure_ascii=False, separators=(",", ":"))
