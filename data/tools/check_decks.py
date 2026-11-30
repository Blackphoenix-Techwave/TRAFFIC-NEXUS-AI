"""Measure real deck-on-deck collisions in the landmark tiles (read-only).

fix_decks.py only looks at places where two deck centre-lines cross. This walks every deck centre-line every STEP metres and asks: is this point inside another
deck's plan footprint (centre-line distance < half width) while the two surfaces are less than CLEAR metres apart in height? That also catches parallel decks laid on
top of each other, partial overlaps and a ramp lying across a trunk -- the things the slab meshes actually penetrate.

Pairs of joined roads (merge / diverge) are reported separately when the sample is within JUNC metres of the shared end: that overlap is the gore itself.

Run:  python3 tools/check_decks.py [--top N] [--json out.json]
"""
import argparse, collections, glob, json, math, os

D = os.path.join(os.path.dirname(__file__), "..", "src", "traffic_nexus_model", "web", "landmarks")
DECK_Z = {"motorway": 13, "motorway_link": 10, "trunk": 9, "trunk_link": 8, "primary": 7.5, "primary_link": 6.5}
M, K = 111320 * math.cos(math.radians(13.75)), 110540.0
STEP, CLEAR, JUNC, TOL = 4.0, 1.5, 70.0, 3.0


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--top", type=int, default=15); ap.add_argument("--json")
    args = ap.parse_args()
    ways = []
    for f in sorted(glob.glob(os.path.join(D, "*.json"))):
        if os.path.basename(f) in ("index.json", "places.json"): continue
        d = json.load(open(f)); o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1]))
        for r in d["roads"]:
            if not (r.get("e") and r["k"] in DECK_Z) or len(r["p"]) < 2: continue
            pts = [(o[0] * M + x * M / kx, o[1] * K + y) for x, y in r["p"]]
            zs = r["zs"] if r.get("zs") and len(r["zs"]) == len(pts) else [DECK_Z[r["k"]]] * len(pts)
            ways.append({"id": r["id"], "k": r["k"], "n": (r.get("n") or "")[:28], "lay": r.get("lay"), "zmax": max(zs), "hw": (r.get("w") or 10) / 2, "ws": r.get("ws") if r.get("ws") and len(r["ws"]) == len(pts) else None, "pts": pts, "zs": zs})
    seen_w = collections.defaultdict(list); uniq = []                    # a way stored in several tile files is one deck: count it once
    for w in ways:
        for c in seen_w[w["id"]]:
            if len(c["pts"]) == len(w["pts"]) and max(math.hypot(p_[0] - q_[0], p_[1] - q_[1]) for p_, q_ in zip(c["pts"], w["pts"])) < 0.6: break
        else: seen_w[w["id"]].append(w); uniq.append(w)
    ways = uniq
    cell = lambda x, y: (int(x // 30), int(y // 30))
    grid = collections.defaultdict(list)
    for wi, w in enumerate(ways):
        for j in range(len(w["pts"]) - 1):
            (ax, ay), (bx, by) = w["pts"][j], w["pts"][j + 1]
            for cx in range(cell(min(ax, bx) - w["hw"], 0)[0], cell(max(ax, bx) + w["hw"], 0)[0] + 1):
                for cy in range(cell(0, min(ay, by) - w["hw"])[1], cell(0, max(ay, by) + w["hw"])[1] + 1): grid[(cx, cy)].append((wi, j))
    ends = collections.defaultdict(list)                       # joined = an end of one way within TOL of an end of the other
    for wi, w in enumerate(ways):
        for e in (w["pts"][0], w["pts"][-1]): ends[(round(e[0] / TOL), round(e[1] / TOL))].append(wi)
    joined = collections.defaultdict(set)
    for lst in ends.values():
        for a in lst:
            for b in lst:
                if ways[a]["id"] != ways[b]["id"]: joined[a].add(ways[b]["id"])
    vg = collections.defaultdict(set)
    for wi, w in enumerate(ways):
        for q in w["pts"]: vg[(round(q[0] / TOL), round(q[1] / TOL))].add(wi)
    def vtx_joined(a, b):
        for q in ways[a]["pts"]:
            cx, cy = round(q[0] / TOL), round(q[1] / TOL)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    if b in vg.get((cx + dx, cy + dy), ()): return True
        return False
    cums = []
    for w in ways:
        c = [0.0]
        for k in range(1, len(w["pts"])): c.append(c[-1] + math.hypot(w["pts"][k][0] - w["pts"][k - 1][0], w["pts"][k][1] - w["pts"][k - 1][1]))
        cums.append(c)
    joints = collections.defaultdict(set)
    for wi, w in enumerate(ways):
        for k, q in enumerate(w["pts"]):
            cx, cy = round(q[0] / TOL), round(q[1] / TOL)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for o in vg.get((cx + dx, cy + dy), ()):
                        if o == wi or ways[o]["id"] == w["id"]: continue
                        for m, q2 in enumerate(ways[o]["pts"]):
                            if abs(q2[0] - q[0]) <= TOL and abs(q2[1] - q[1]) <= TOL and math.hypot(q2[0] - q[0], q2[1] - q[1]) <= TOL: joints[(wi, o)].add((cums[wi][k], cums[o][m]))
    vj = {}; cat = collections.Counter(); catpairs = collections.defaultdict(set)
    stat = collections.Counter(); pairs = collections.defaultdict(lambda: [0, 99.0, 0, 0]); hot = collections.defaultdict(list)
    for wi, w in enumerate(ways):
        pts, zs, hw = w["pts"], w["zs"], w["hw"]; cum = [0.0]
        for k in range(1, len(pts)): cum.append(cum[-1] + math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
        L = cum[-1]; s = 0.0
        while s <= L:
            j = max(0, min(len(pts) - 2, next((k for k in range(len(pts) - 1) if cum[k + 1] >= s), len(pts) - 2)))
            t = (s - cum[j]) / ((cum[j + 1] - cum[j]) or 1)
            px = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t; py = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t; pz = zs[j] + (zs[j + 1] - zs[j]) * t
            if w["ws"] and (w["ws"][j] + (w["ws"][j + 1] - w["ws"][j]) * t) < 1.0: s += STEP; continue
            seen = set()
            for owi, oj in grid.get(cell(px, py), ()):
                o = ways[owi]
                if o["id"] == w["id"] or (owi, oj) in seen: continue
                seen.add((owi, oj))
                (ax, ay), (bx, by) = o["pts"][oj], o["pts"][oj + 1]; dx, dy = bx - ax, by - ay; ll = dx * dx + dy * dy or 1
                u = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / ll))
                ohw = (o["ws"][oj] + (o["ws"][oj + 1] - o["ws"][oj]) * u) / 2 if o["ws"] else o["hw"]
                dd = math.hypot(px - (ax + dx * u), py - (ay + dy * u))
                if dd >= ohw or ohw * 2 < 1.0: continue                 # (a deck narrowed to < 1 m is hidden under the bigger one)
                oz = o["zs"][oj] + (o["zs"][oj + 1] - o["zs"][oj]) * u
                if abs(pz - oz) >= CLEAR: continue
                # distance of the sample from this way's end, and of the hit from the other way's end
                oc = sum(math.hypot(o["pts"][k + 1][0] - o["pts"][k][0], o["pts"][k + 1][1] - o["pts"][k][1]) for k in range(oj)) + u * math.sqrt(ll)
                oL = sum(math.hypot(o["pts"][k + 1][0] - o["pts"][k][0], o["pts"][k + 1][1] - o["pts"][k][1]) for k in range(len(o["pts"]) - 1))
                if u <= 0.0 or u >= 1.0: continue                  # beyond the other deck's end: continuation, not overlap
                sin_ = abs((pts[min(j, len(pts) - 2) + 1][0] - pts[min(j, len(pts) - 2)][0]) * dy - (pts[min(j, len(pts) - 2) + 1][1] - pts[min(j, len(pts) - 2)][1]) * dx) / ((math.hypot(pts[min(j, len(pts) - 2) + 1][0] - pts[min(j, len(pts) - 2)][0], pts[min(j, len(pts) - 2) + 1][1] - pts[min(j, len(pts) - 2)][1]) or 1) * math.sqrt(ll))
                near_junction = sin_ >= 0.42 and any(abs(s - ja) < JUNC or abs(oc - jb) < JUNC for ja, jb in joints.get((wi, owi), ()))   # only a CROSSING at a joint is excused
                key = tuple(sorted((w["id"], o["id"])))
                kind = "junction" if near_junction else "COLLISION"
                if not near_junction:
                    kk = (wi, owi)
                    if kk not in vj: vj[kk] = vtx_joined(wi, owi) or vtx_joined(owi, wi)
                    sin = abs((pts[min(j, len(pts) - 2) + 1][0] - pts[min(j, len(pts) - 2)][0]) * dy - (pts[min(j, len(pts) - 2) + 1][1] - pts[min(j, len(pts) - 2)][1]) * dx) / ((math.hypot(pts[min(j, len(pts) - 2) + 1][0] - pts[min(j, len(pts) - 2)][0], pts[min(j, len(pts) - 2) + 1][1] - pts[min(j, len(pts) - 2)][1]) or 1) * (math.sqrt(ll)))
                    c = ("joined" if vj[kk] else "free") + ("/parallel" if sin < 0.42 else "/crossing") + ("/samez" if abs(pz - oz) < 0.3 else "/closez")
                    if c.startswith("joined/parallel"): cat["  d " + ("<0.5" if dd < 0.5 else "<2" if dd < 2 else "<3.1" if dd < 3.1 else "<6" if dd < 6 else ">=6")] += 1; cat["  ws " + ("narrowed" if (o["ws"] or w["ws"]) else "never")] += 1
                    cat[c] += 1; catpairs[c].add(tuple(sorted((w["id"], o["id"]))))
                stat[kind] += 1
                if not near_junction:
                    p = pairs[key]; p[0] += 1; p[1] = min(p[1], abs(pz - oz)); p[2] = round(px / M, 5); p[3] = round(py / K, 5)
            s += STEP
    print("samples overlapping another deck within %.1f m of height:" % CLEAR, dict(stat))
    print("distinct colliding road pairs:", len(pairs))
    for c, n in cat.most_common(): print("   %-24s %6d samples  %4d pairs" % (c, n, len(catpairs[c])))
    grid_c = collections.defaultdict(list)
    for key, (n, dz, lo, la) in pairs.items(): grid_c[(round(lo / 0.001), round(la / 0.001))].append((n, key, dz, lo, la))
    rows = sorted(grid_c.values(), key=lambda v: -sum(x[0] for x in v))
    meta = {w["id"]: w for w in ways}
    print("worst pairs (samples, kinds, layer, names, id ids):")
    for key, (n, dz, lo, la) in sorted(pairs.items(), key=lambda kv: -kv[1][0])[:args.top]:
        a, b = meta[key[0]], meta[key[1]]
        print("%5d  %s/%s vs %s/%s  lay %s/%s  z %.1f/%.1f  [%s | %s]  ids %s %s  @ %.5f,%.5f" % (n, a["k"], a["hw"] * 2, b["k"], b["hw"] * 2, a["lay"], b["lay"], a["zmax"], b["zmax"], a["n"], b["n"], key[0], key[1], lo, la))
    print("hotspots (~100 m cells):", len(rows))
    out = []
    for v in rows[:args.top]:
        n = sum(x[0] for x in v); lo = sum(x[3] for x in v) / len(v); la = sum(x[4] for x in v) / len(v)
        print("%5d samples  %d pairs  lon %.5f lat %.5f  min dz %.2f" % (n, len(v), lo, la, min(x[2] for x in v))); out.append((lo, la, n))
    if args.json: json.dump(out, open(args.json, "w"))


if __name__ == "__main__":
    main()
