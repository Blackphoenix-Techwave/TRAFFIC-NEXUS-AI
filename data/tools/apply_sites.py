"""Stamp tools/sites.json onto the landmark tiles: b["hd"]=1 inside each site's radius plus per-building overrides. Idempotent. Run: python3 tools/apply_sites.py"""
import collections, glob, json, math, os
ROOT = os.path.join(os.path.dirname(__file__), "..")
D = os.path.join(ROOT, "src", "traffic_nexus_model", "web", "landmarks")
sites = json.load(open(os.path.join(ROOT, "tools", "sites.json")))["sites"]
M, K = 111320 * math.cos(math.radians(13.75)), 110540.0
for s in sites: s["gx"], s["gy"], s["n"], s["named"] = s["lon"] * M, s["lat"] * K, 0, 0
ov = {int(k): v for s in sites for k, v in s.get("buildings", {}).items()}
for f in sorted(glob.glob(os.path.join(D, "*.json"))):
    if os.path.basename(f) in ("index.json", "places.json"): continue
    d = json.load(open(f)); o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1])); ch = False
    for b in d.get("buildings", []):
        if not b["p"]: continue
        gx = o[0] * M + sum(q[0] for q in b["p"]) / len(b["p"]) * M / kx; gy = o[1] * K + sum(q[1] for q in b["p"]) / len(b["p"])
        for s in sites:
            if math.hypot(gx - s["gx"], gy - s["gy"]) <= s["r"]:
                s["n"] += 1; s["named"] += bool(b.get("n"))
                if not b.get("hd"): b["hd"] = 1; ch = True
        if b["id"] in ov and any(b.get(k) != v for k, v in ov[b["id"]].items()): b.update(ov[b["id"]]); ch = True
    if ch: json.dump(d, open(f, "w"), ensure_ascii=False, separators=(",", ":"))
for s in sites: print("%5d bldgs %4d named  %s%s" % (s["n"], s["named"], s["name"], "   <-- CHECK position" if s["n"] < 3 else ""))
