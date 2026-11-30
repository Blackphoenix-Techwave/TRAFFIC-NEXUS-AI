"""List grid cells that have no tile but lie beyond the free end of an elevated expressway/flyover (the deck stops at the missing cell).
Prints one tile id per line; feed to  build_grid.py --pbf ... --tiles @file.  Probes 120 / 500 / 1000 m beyond each free end."""
import collections, glob, json, math, os, sys
D = os.path.join(os.path.dirname(__file__), "..", "src", "traffic_nexus_model", "web", "landmarks")
M, K = 111320 * math.cos(math.radians(13.75)), 110540.0
ways = []
for f in glob.glob(os.path.join(D, "*.json")):
    n = os.path.basename(f)
    if n in ("index.json", "places.json"): continue
    d = json.load(open(f)); o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1]))
    for r in d["roads"]:
        if r["k"] in ("motorway", "motorway_link", "trunk", "primary") and r["e"]:
            ways.append((r["id"], r["k"], n, [(o[0] * M + x * M / kx, o[1] * K + y) for x, y in r["p"]]))
have = {os.path.basename(f)[:-5] for f in glob.glob(os.path.join(D, "g-*.json"))}
grid = collections.defaultdict(list)
for i, w in enumerate(ways):
    for p in w[3]: grid[(int(p[0] // 12), int(p[1] // 12))].append((i, p))
def touch(i, pt, tol=3):
    cx, cy = int(pt[0] // 12), int(pt[1] // 12)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for j, p in grid.get((cx + dx, cy + dy), ()):
                if j != i and (ways[j][0] != ways[i][0] or ways[j][2] != ways[i][2]) and math.hypot(p[0] - pt[0], p[1] - pt[1]) <= tol: return True
    return False
out = set()
for i, w in enumerate(ways):
    if w[1] == "primary": continue
    for end, nxt in ((w[3][0], w[3][1]), (w[3][-1], w[3][-2])):
        if touch(i, end): continue
        dx, dy = end[0] - nxt[0], end[1] - nxt[1]; L = math.hypot(dx, dy) or 1
        for dist in (120, 500, 1000):
            qx, qy = end[0] + dx / L * dist, end[1] + dy / L * dist
            c, r = int((qx / M - 100.33) / 0.012), int((qy / K - 13.49) / 0.0084); t = "g-%d-%d" % (c, r)
            if t not in have: out.add(t)
print("\n".join(sorted(out)))
print(len(out), "cells", file=sys.stderr)
