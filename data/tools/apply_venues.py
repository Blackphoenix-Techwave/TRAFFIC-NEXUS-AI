"""Stamp tools/venue_forms.json onto the landmark tile JSON (b["vt"]); idempotent. Run: python3 tools/apply_venues.py"""
import glob, json, os
ROOT = os.path.join(os.path.dirname(__file__), "..")
D = os.path.join(ROOT, "src", "traffic_nexus_model", "web", "landmarks")
items = {it["id"]: it for it in json.load(open(os.path.join(ROOT, "tools", "venue_forms.json")))["items"]}
for f in sorted(glob.glob(os.path.join(D, "*.json"))):
    if os.path.basename(f) in ("index.json", "places.json"): continue
    d = json.load(open(f)); hit = False
    for b in d.get("buildings", []):
        it = items.get(b["id"])
        if it and b["p"]:
            b["vt"] = it["vt"]; b["src"] = "curated"; hit = True; print(os.path.basename(f), b["id"], it["name"])
    if hit: json.dump(d, open(f, "w"), ensure_ascii=False, separators=(",", ":"))
