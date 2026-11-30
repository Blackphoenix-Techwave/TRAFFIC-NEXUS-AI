"""Make expressway / flyover decks continuous across all tile files.

Problems in the raw OSM-derived tiles:
  1. some motorway ways inside a viaduct are tagged without `bridge` (e=0): the deck has a hole there;
  2. every deck is drawn at one fixed height per road class (motorway 13 m, link 10 m, trunk 9 m ...): steps where two classes meet;
  3. a deck that ends on an ordinary road stops in mid air.

This script (idempotent) runs over every tile:
  * gap fill: a ground motorway way whose two ends touch elevated decks (or that is a named expressway touching one) becomes elevated (`gf: 1`);
  * per-vertex heights `zs`: each end that joins another deck takes the higher of the two heights and eases to the way's own height over >= 60 m;
    each end that joins only ordinary ground roads descends to 0 at a 6% grade (the real ramp), an end touching nothing stays level.

Run:  python3 tools/fix_decks.py [--dry-run] [--backup DIR]
"""
import argparse, collections, glob, json, math, os, shutil

D = os.path.join(os.path.dirname(__file__), "..", "src", "traffic_nexus_model", "web", "landmarks")
DECK_Z = {"motorway": 13, "motorway_link": 10, "trunk": 9, "trunk_link": 8, "primary": 7.5, "primary_link": 6.5}
KINDS = set(DECK_Z)
M, K = 111320 * math.cos(math.radians(13.75)), 110540.0
TOL = 3.0
RANK = {"motorway": 4, "trunk": 3, "primary": 2.5, "motorway_link": 2, "trunk_link": 1.5, "primary_link": 1}
STEP, SEP = 6.5, 6.0                                             # one stacking tier = 6.5 m; two crossing decks need at least 6 m between their surfaces
EXPRESS = ("ทางพิเศษ", "ทางด่วน", "Expressway", "expressway")


def cell(x, y, s=12.0):
    return int(x // s), int(y // s)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--backup")
    args = ap.parse_args()
    files = sorted(f for f in glob.glob(os.path.join(D, "*.json")) if os.path.basename(f) not in ("index.json", "places.json"))
    orig = {f: open(f).read() for f in files}
    docs = {f: json.loads(t) for f, t in orig.items()}
    ways = []                                                    # every deck-class or ordinary road, in global metres
    for f, d in docs.items():
        o = d["origin"]; kx = 111320 * math.cos(math.radians(o[1]))
        for r in d["roads"]:
            if r["k"] == "footway" or r["k"].startswith("rail"): continue
            pts = [(o[0] * M + x * M / kx, o[1] * K + y) for x, y in r["p"]]
            ways.append({"f": f, "r": r, "pts": pts, "id": r["id"], "k": r["k"]})
    # 0a. one way, many copies: a whole OSM way is stored in every tile file it touches, and every tile draws it. Solving each copy on its own gave the copies slightly different heights
    #     and widths, so where two tiles are loaded together the same deck is drawn 2-10 times a few decimetres apart (thin parallel strips, jagged edges). Solve each distinct way
    #     ONCE; the copies (same id, same shape) get the identical result at the end (see "propagate").
    groups = collections.defaultdict(list); keep = []; dups = []
    for w in ways:
        if w["k"] not in KINDS: keep.append(w); continue
        for c in groups[w["id"]]:
            if len(c["pts"]) == len(w["pts"]) and max(math.hypot(p_[0] - q_[0], p_[1] - q_[1]) for p_, q_ in zip(c["pts"], w["pts"])) < 0.6: dups.append((w, c)); break
        else: groups[w["id"]].append(w); keep.append(w)
    ways = keep
    print("duplicate copies of a way (same id, same shape) folded into one:", len(dups))
    # 0. snap loose deck ends. Many OSM ramps stop 3-12 m short of the road they belong to (not snapped in the data), so they count as "touching nothing" and hang level in mid air.
    #    Move such an end onto the nearest other road within SNAP m (adding a vertex there if needed); the normal join / ramp-to-ground logic then applies.
    SNAP = 12.0
    SG = collections.defaultdict(list)
    for oi, w in enumerate(ways):
        for k in range(len(w["pts"]) - 1):
            a_, b_ = w["pts"][k], w["pts"][k + 1]
            for gx in range(int(min(a_[0], b_[0]) // 30) - 1, int(max(a_[0], b_[0]) // 30) + 2):
                for gy in range(int(min(a_[1], b_[1]) // 30) - 1, int(max(a_[1], b_[1]) // 30) + 2): SG[(gx, gy)].append((oi, k))
    vgrid = collections.defaultdict(list)
    for i, w in enumerate(ways):
        for q in w["pts"]: vgrid[cell(*q)].append((i, q))
    def loose(i, pt):
        cx, cy = cell(*pt)
        return not any(j != i and ways[j]["id"] != ways[i]["id"] and math.hypot(q[0] - pt[0], q[1] - pt[1]) <= TOL for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j, q in vgrid.get((cx + dx, cy + dy), ()))
    snaps = []; ins = collections.defaultdict(list); n_snap = collections.Counter()
    for i, w in enumerate(ways):
        r = w["r"]
        if not (r["e"] and w["k"] in KINDS): continue
        for end in (0, -1):
            pt = w["pts"][end]
            if not loose(i, pt): continue
            best = (SNAP, None)
            for oi, k in SG.get((int(pt[0] // 30), int(pt[1] // 30)), ()):
                o = ways[oi]
                if o["id"] == w["id"]: continue
                if o["r"]["e"] and o["k"] in KINDS and r.get("lay") is not None and o["r"].get("lay") is not None and r["lay"] != o["r"]["lay"]: continue   # a deck of another level passing by is not the road this one belongs to
                (ax, ay), (bx, by) = o["pts"][k], o["pts"][k + 1]; dx, dy = bx - ax, by - ay; ll = dx * dx + dy * dy or 1
                u = max(0.0, min(1.0, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / ll)); q = (ax + dx * u, ay + dy * u); d = math.hypot(pt[0] - q[0], pt[1] - q[1])
                if d < best[0]: best = (d, (oi, k, u, q))
            if best[1] is None: continue
            oi, k, u, q = best[1]
            if u * math.sqrt((ways[oi]["pts"][k + 1][0] - ways[oi]["pts"][k][0]) ** 2 + (ways[oi]["pts"][k + 1][1] - ways[oi]["pts"][k][1]) ** 2) <= TOL: q = ways[oi]["pts"][k]         # land on an existing vertex
            elif (1 - u) * math.sqrt((ways[oi]["pts"][k + 1][0] - ways[oi]["pts"][k][0]) ** 2 + (ways[oi]["pts"][k + 1][1] - ways[oi]["pts"][k][1]) ** 2) <= TOL: q = ways[oi]["pts"][k + 1]
            else: ins[oi].append((k, u, q))
            snaps.append((i, end, q)); n_snap["ground" if not (ways[oi]["r"]["e"] and ways[oi]["k"] in KINDS) else "deck"] += 1
    loc = lambda wi, q: (round((q[0] - docs[ways[wi]["f"]]["origin"][0] * M) * 111320 * math.cos(math.radians(docs[ways[wi]["f"]]["origin"][1])) / M, 1), round(q[1] - docs[ways[wi]["f"]]["origin"][1] * K, 1))
    for oi, lst in ins.items():                                      # insert the landing vertices into the target roads, later segments first so indices stay valid
        done = set()
        for k, u, q in sorted(lst, key=lambda v: (-v[0], -v[1])):
            key = (k, round(q[0], 1), round(q[1], 1))
            if key in done: continue
            done.add(key); ways[oi]["pts"].insert(k + 1, q); ways[oi]["r"]["p"].insert(k + 1, list(loc(oi, q)))
    for i, end, q in snaps:
        ways[i]["pts"][end] = q; ways[i]["r"]["p"][end] = list(loc(i, q))
    print("loose deck ends snapped onto a road within %.0f m:" % SNAP, dict(n_snap))
    grid = collections.defaultdict(list)
    for i, w in enumerate(ways):
        for p in w["pts"]: grid[cell(*p)].append((i, p))

    def touching(i, pt):
        cx, cy = cell(*pt); out = set()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j, p in grid.get((cx + dx, cy + dy), ()):
                    if j != i and ways[j]["id"] != ways[i]["id"] and math.hypot(p[0] - pt[0], p[1] - pt[1]) <= TOL: out.add(j)
        return out

    def elevated(j):
        return ways[j]["r"]["e"] == 1 and ways[j]["k"] in KINDS

    # 1. gap fill
    filled = 0
    for _ in range(3):
        changed = 0
        for i, w in enumerate(ways):
            r = w["r"]
            if r["e"] or w["k"] not in ("motorway", "motorway_link", "trunk_link", "primary_link"): continue
            ends = [touching(i, w["pts"][0]), touching(i, w["pts"][-1])]
            n_el = sum(1 for e in ends if any(elevated(j) for j in e))
            named = any(k in (r.get("n") or "") for k in EXPRESS)
            link = w["k"].endswith("_link")
            if n_el == 2 or (named and n_el >= 1) or (link and n_el >= 1):                                       # a ramp that touches a deck climbs onto it
                for ww in ways:                                   # the same way id may sit in several tiles
                    if ww["id"] == r["id"]: ww["r"]["e"] = 1; ww["r"]["gf"] = 1
                changed += 1
        filled += changed
        if not changed: break
    # 2a. stack crossing decks: where two elevated ways cross in plan, the one that is "above" (higher OSM layer, else higher class, else the shorter way) must sit >= SEP higher
    deck = [i for i, w in enumerate(ways) if w["r"]["e"] and w["k"] in KINDS]
    # densify: heights are solved at vertices, and many OSM deck ways have 100 m+ between vertices, so a crossing mid-segment could never be lifted. Add collinear vertices
    # every <= DENS m (shape unchanged; idempotent: an already dense way gets none).
    DENS = 20.0; n_dens = 0
    for i in deck:
        w = ways[i]; rp = w["r"]["p"]; pts = w["pts"]; newp = [pts[0]]; newr = [rp[0]]
        for k in range(len(pts) - 1):
            n = int(math.ceil(math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) / DENS))
            for m in range(1, n):
                f_ = m / n; newp.append((pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f_, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f_))
                newr.append([round(rp[k][0] + (rp[k + 1][0] - rp[k][0]) * f_, 1), round(rp[k][1] + (rp[k + 1][1] - rp[k][1]) * f_, 1)]); n_dens += 1
            newp.append(pts[k + 1]); newr.append(rp[k + 1])
        if len(newp) != len(pts): w["pts"] = newp; w["r"]["p"] = newr
    print("vertices added on long deck segments:", n_dens)
    length = collections.defaultdict(float); layer = {}
    for i in deck:
        w = ways[i]; length[w["id"]] += sum(math.hypot(w["pts"][k + 1][0] - w["pts"][k][0], w["pts"][k + 1][1] - w["pts"][k][1]) for k in range(len(w["pts"]) - 1))
        if w["r"].get("lay") is not None: layer[w["id"]] = w["r"]["lay"]
    sg = collections.defaultdict(list)
    for i in deck:
        pts = ways[i]["pts"]
        for j in range(len(pts) - 1):
            for gx in range(int(min(pts[j][0], pts[j + 1][0]) // 40), int(max(pts[j][0], pts[j + 1][0]) // 40) + 1):
                for gy in range(int(min(pts[j][1], pts[j + 1][1]) // 40), int(max(pts[j][1], pts[j + 1][1]) // 40) + 1): sg[(gx, gy)].append((i, j))

    def cross(a, b, c, d):
        def cr(o, p, q): return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
        return cr(c, d, a) * cr(c, d, b) < 0 and cr(a, b, c) * cr(a, b, d) < 0

    xs = []; seen = set()                                          # crossings: (piece1, seg1, t1, piece2, seg2, t2, id that must be above, id below)
    def pr(o, p, q): return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    for items in sg.values():
        for x in range(len(items)):
            for y in range(x + 1, len(items)):
                (i1, j1), (i2, j2) = items[x], items[y]; w1, w2 = ways[i1], ways[i2]
                if w1["id"] == w2["id"] or (i1, j1, i2, j2) in seen: continue
                seen.add((i1, j1, i2, j2))
                a, b, c, d = w1["pts"][j1], w1["pts"][j1 + 1], w2["pts"][j2], w2["pts"][j2 + 1]
                d1, d2, d3, d4 = pr(c, d, a), pr(c, d, b), pr(a, b, c), pr(a, b, d)
                if not (d1 * d2 < 0 and d3 * d4 < 0): continue
                l1, l2 = layer.get(w1["id"]), layer.get(w2["id"])
                if l1 is not None and l2 is not None and l1 != l2: up = w1["id"] if l1 > l2 else w2["id"]
                elif RANK[w1["k"]] != RANK[w2["k"]]: up = w1["id"] if RANK[w1["k"]] > RANK[w2["k"]] else w2["id"]
                else: up = w1["id"] if length[w1["id"]] < length[w2["id"]] else w2["id"]
                xs.append((i1, j1, d1 / (d1 - d2), i2, j2, d3 / (d3 - d4), up, w2["id"] if up == w1["id"] else w1["id"]))
    kindof = {ways[i]["id"]: ways[i]["k"] for i in deck}; tier = collections.defaultdict(int)
    zof = lambda wid: DECK_Z[kindof[wid]] + STEP * tier[wid]
    # per-piece end classification, once: join (with the neighbouring way ids) / ground / free
    stats = collections.Counter(); info = {}; cum = {}
    for i in deck:
        w = ways[i]; pts = w["pts"]; s_ = [0.0]
        for k in range(1, len(pts)): s_.append(s_[-1] + math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
        cum[i] = s_; ends = []
        for pt in (pts[0], pts[-1]):
            nb = touching(i, pt); el = [ways[j]["id"] for j in nb if elevated(j)]
            if el: ends.append(("join", el)); stats["join"] += 1
            elif nb: ends.append(("ground", None)); stats["ground"] += 1
            elif w["k"].endswith("_link") and s_[-1] < 900: ends.append(("ground", None)); stats["link_to_ground"] += 1   # a ramp end with nothing near it: its at-grade half is not in the data, the deck comes down to the street
            else: ends.append(("free", None)); stats["free"] += 1
        info[i] = ends

    def profile(i):
        w = ways[i]; z0 = zof(w["id"]); s_ = cum[i]; L = s_[-1]; zs = []
        tg = []
        for kind, el in info[i]:
            tg.append((kind, max([z0] + [zof(n) for n in el]) if kind == "join" else 0.0 if kind == "ground" else z0))
        for k in range(len(w["pts"])):
            z = z0
            for (kind, zt), dist in ((tg[0], s_[k]), (tg[1], L - s_[k])):
                if zt == z0: continue
                ramp = min(max(60.0, abs(zt - z0) / 0.06) if kind == "ground" else 60.0, 0.48 * L)
                z += (zt - z0) * max(0.0, 1.0 - dist / ramp)
            zs.append(max(0.0, z))
        return zs

    # ways that join each other (merge / diverge / ramp onto a deck) are one continuous road: their ends are already pulled to a common height,
    # so a geometric "crossing" between them is a junction, not a grade separation -- stacking them only makes the two chase each other upwards
    nbr = collections.defaultdict(set)
    for i in deck:
        for _k, el in info[i]:
            for n in (el or ()): nbr[ways[i]["id"]].add(n); nbr[n].add(ways[i]["id"])
    JUNC = 70.0                                                    # a crossing between joined ways this close to either way's end is the merge/diverge itself; farther away (a loop ramp crossing its own trunk) it is a real overpass
    def near_end(i, j, t):
        s = cum[i][j] + t * (cum[i][j + 1] - cum[i][j]); return min(s, cum[i][-1] - s) < JUNC
    n_xs = len(xs); xs = [x for x in xs if ways[x[0]]["id"] not in nbr[ways[x[3]]["id"]] or not (near_end(x[0], x[1], x[2]) or near_end(x[3], x[4], x[5]))]
    print("crossings between joined ways (not stacked):", n_xs - len(xs))
    zsall = {}
    for rnd in range(10):                                           # raise the "above" deck until its real height at every crossing (ramps included) clears the other by SEP
        zsall = {i: profile(i) for i in deck if cum[i][-1] >= 5}
        moved = 0; bad = set()
        for i1, j1, t1, i2, j2, t2, up, dn in xs:
            if i1 not in zsall or i2 not in zsall: continue
            za = zsall[i1][j1] + (zsall[i1][j1 + 1] - zsall[i1][j1]) * t1; zb = zsall[i2][j2] + (zsall[i2][j2 + 1] - zsall[i2][j2]) * t2
            zu, zd = (za, zb) if ways[i1]["id"] == up else (zb, za)
            if abs(zu - zd) < SEP and tier[up] < 4: bad.add(up)                       # already >= SEP apart (either way round) = no collision
        for up in bad: tier[up] += 1; moved += 1
        if not moved: break
    # 3. footprint resolution. Steps 1-2 only looked at centre-lines. Here every deck is walked every 4 m and tested against the PLAN FOOTPRINT of every other deck.
    #    The plan-view overlaps do not depend on height, so they are found once; heights are then solved against them.
    #      * joined roads (merge / diverge, ramp onto a trunk) are one road at their joint: overlaps within JUNC of a shared vertex are left alone;
    #      * crossing roads (> ~25 deg): the higher deck is lifted by a smooth hump (cosine, RB m each side) until SEP clear, or -- if it is pinned to a joint --
    #        the lower deck dips instead (only while 6 m of clearance to the street stays);
    #      * side-by-side roads (parallel): not a height problem, a width one -- the lower-class deck is narrowed to the other's edge (hidden under it when nothing is left),
    #        equal classes split the gap (a near-duplicate, < 4 m apart, is hidden)
    RB, CLR, HIDE, GRID = 60.0, 1.5, 0.6, 20.0
    BCAP = 8.0                                                      # a hump or dip never exceeds 8 m: that is already ~13% grade over RB; more than that is a wall, not a road
    hwf = lambda i: (ways[i]["r"].get("w") or 10) / 2
    base = {i: profile(i) for i in deck if cum[i][-1] >= 5}
    FG = collections.defaultdict(list)
    for i in base:
        pts = ways[i]["pts"]; h = hwf(i)
        for j in range(len(pts) - 1):
            for gx in range(int((min(pts[j][0], pts[j + 1][0]) - h) // GRID), int((max(pts[j][0], pts[j + 1][0]) + h) // GRID) + 1):
                for gy in range(int((min(pts[j][1], pts[j + 1][1]) - h) // GRID), int((max(pts[j][1], pts[j + 1][1]) + h) // GRID) + 1): FG[(gx, gy)].append((i, j))
    VG = collections.defaultdict(list)
    for i in base:
        for k, q in enumerate(ways[i]["pts"]): VG[(round(q[0] / TOL), round(q[1] / TOL))].append((i, k))
    joints = collections.defaultdict(set)                           # (piece, other piece) -> {(arc position on piece, arc position on other)} where their vertices touch
    for i in base:
        for k, q in enumerate(ways[i]["pts"]):
            cx, cy = round(q[0] / TOL), round(q[1] / TOL)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for o, m in VG.get((cx + dx, cy + dy), ()):
                        if o != i and ways[o]["id"] != ways[i]["id"] and math.hypot(ways[o]["pts"][m][0] - q[0], ways[o]["pts"][m][1] - q[1]) <= TOL: joints[(i, o)].add((cum[i][k], cum[o][m]))
    def in_junction(i, s, o, so): return any(abs(s - a) < JUNC or abs(so - b) < JUNC for a, b in joints.get((i, o), ()))
    cross_c, par_c = [], []                                          # static plan-view overlaps: (piece, seg, t, arc, other, seg, u, arc, centre distance)
    for i in base:
        pts = ways[i]["pts"]; hi_ = hwf(i)
        for j in range(len(pts) - 1):
            sl = cum[i][j + 1] - cum[i][j]; n = max(1, int(math.ceil(sl / 4.0)))
            ax_, ay_ = pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]; al = math.hypot(ax_, ay_) or 1
            for m in range(n + (1 if j == len(pts) - 2 else 0)):
                t = m / n; px = pts[j][0] + ax_ * t; py = pts[j][1] + ay_ * t; s = cum[i][j] + t * sl; seen_o = set()
                for o, oj in FG.get((int(px // GRID), int(py // GRID)), ()):
                    if o == i or ways[o]["id"] == ways[i]["id"] or (o, oj) in seen_o: continue
                    seen_o.add((o, oj)); (bx, by), (cx_, cy_) = ways[o]["pts"][oj], ways[o]["pts"][oj + 1]; dx, dy = cx_ - bx, cy_ - by; ll = dx * dx + dy * dy or 1; bl = math.sqrt(ll)
                    u = max(0.0, min(1.0, ((px - bx) * dx + (py - by) * dy) / ll)); d = math.hypot(px - (bx + dx * u), py - (by + dy * u)); ho = hwf(o)
                    if d >= ho + hi_ - 0.2: continue
                    if u <= 0.0 or u >= 1.0: continue                  # beyond the other deck's end: a continuation (end to end), not an overlap
                    so = cum[o][oj] + u * bl; ev = (i, j, t, s, o, oj, u, so, d)
                    if abs(ax_ * dy - ay_ * dx) / (al * bl) < 0.42: par_c.append(ev)      # side by side: narrowed even inside a junction (a diverging ramp starts at zero width)
                    elif not in_junction(i, s, o, so): cross_c.append(ev)                  # crossing: stacked / humped, except at a joint where both decks are pinned
    zat = lambda zs, j, t: zs[j] + (zs[j + 1] - zs[j]) * t
    bump = {i: [0.0] * len(base[i]) for i in base}; hump_rounds = 0; lowered = 0
    zsall = {i: list(base[i]) for i in base}
    for hr in range(80):
        addu = {}; hits = 0
        for i, j, t, s, o, oj, u, so, d in cross_c:
            zi, zo = zat(zsall[i], j, t), zat(zsall[o], oj, u); gap = abs(zi - zo)
            if gap >= SEP - 0.05: continue
            hits += 1; need = SEP - gap
            (hp, hs), (lp, ls) = ((i, s), (o, so)) if zi >= zo else ((o, so), (i, s))
            fh = min(1.0, min(hs, cum[hp][-1] - hs) / RB); fl = min(1.0, min(ls, cum[lp][-1] - ls) / RB)
            if fh < 0.5 <= fl and min(zsall[lp]) - need - 1.1 >= 5.0: tgt, sgn, sc = lp, -1, ls; fac = fl         # pinned high deck: dip the low one instead
            else: tgt, sgn, sc = hp, 1, hs; fac = fh
            arr = addu.setdefault((tgt, sgn), [0.0] * len(bump[tgt])); cm = cum[tgt]
            for k in range(len(arr)):
                dd = abs(cm[k] - sc)
                if dd < RB: arr[k] = max(arr[k], need * 0.5 * (1 + math.cos(math.pi * dd / RB)) * min(1.0, min(cm[k], cm[-1] - cm[k]) / RB))
        if os.environ.get("DBG") and hr % 8 == 0: print("  hump round", hr, "hits", hits)
        if not hits: break
        hump_rounds += 1
        for (tgt, sgn), arr in addu.items():
            for k, v in enumerate(arr): bump[tgt][k] = max(-BCAP, min(BCAP, bump[tgt][k] + sgn * v))
        zsall = {i: [round(v + b, 3) for v, b in zip(base[i], bump[i])] for i in base}
    cross_left = sum(1 for i, j, t, s, o, oj, u, so, d in cross_c if abs(zat(zsall[i], j, t) - zat(zsall[o], oj, u)) < SEP - 0.05)
    if os.environ.get("DBG"):
        cc = collections.Counter(); rem = []
        for i, j, t, s, o, oj, u, so, d in cross_c:
            zi, zo = zat(zsall[i], j, t), zat(zsall[o], oj, u)
            if abs(zi - zo) >= SEP - 0.05: continue
            (hp, hs), (lp, ls) = ((i, s), (o, so)) if zi >= zo else ((o, so), (i, s))
            fh = min(1.0, min(hs, cum[hp][-1] - hs) / RB); fl = min(1.0, min(ls, cum[lp][-1] - ls) / RB); zl = min(zi, zo)
            c = ("hi_pinned" if fh < 0.5 else "hi_free") + "/" + ("lo_pinned" if fl < 0.5 else "lo_free") + "/" + ("lo_low(<%d)" % 12 if zl < 12 else "lo_high")
            cc[c] += 1; cc["gap<1.5" if abs(zi - zo) < 1.5 else "gap1.5-6"] += 1
            cc["joined_pair" if (i, o) in joints else "unjoined_pair"] += 1
        print("  remaining crossing overlaps:", dict(cc))
        shown = 0
        for i, j, t, s, o, oj, u, so, d in cross_c:
            zi, zo = zat(zsall[i], j, t), zat(zsall[o], oj, u)
            if abs(zi - zo) >= SEP - 0.05: continue
            (hp, hs), (lp, ls) = ((i, s), (o, so)) if zi >= zo else ((o, so), (i, s))
            fh = min(1.0, min(hs, cum[hp][-1] - hs) / RB); fl = min(1.0, min(ls, cum[lp][-1] - ls) / RB)
            if fh >= 0.5 and fl >= 0.5 and shown < 6:
                shown += 1; P = ways[i]["pts"][j]
                print("   case lon %.5f lat %.5f | hi %s %s id %s tier %d z %.1f bump %.1f L %.0f s %.0f | lo %s id %s tier %d z %.1f bump %.1f L %.0f s %.0f | gap %.1f d %.1f" % (P[0] / M, P[1] / K, ways[hp]["k"], "", ways[hp]["id"], tier[ways[hp]["id"]], max(zi, zo), max(bump[hp]), cum[hp][-1], hs, ways[lp]["k"], ways[lp]["id"], tier[ways[lp]["id"]], min(zi, zo), min(bump[lp]), cum[lp][-1], ls, abs(zi - zo), d))
    print("footprint overlaps: crossing %d, side by side %d | hump rounds %d | crossing overlaps still < %.0f m apart: %d" % (len(cross_c), len(par_c), hump_rounds, SEP, cross_left))
    lim = {i: [float(ways[i]["r"].get("w") or 10)] * len(base[i]) for i in base}; hide = {i: [False] * len(base[i]) for i in base}
    offL = {i: [0.0] * len(base[i]) for i in base}; offR = {i: [0.0] * len(base[i]) for i in base}
    for i, j, t, s, o, oj, u, so, d in par_c:
        zi, zo = zat(zsall[i], j, t), zat(zsall[o], oj, u)
        if abs(zi - zo) >= CLR: continue
        ri, ro = RANK[ways[i]["k"]], RANK[ways[o]["k"]]
        if ri > ro: continue                                         # the bigger class keeps its width; the smaller one adapts from its own side
        if d >= 4.0 or ri < ro:                                      # two side-by-side decks whose footprints overlap: slide the centre-line sideways (apart) instead of pinching the deck to a needle
            amt = (hwf(i) + hwf(o) - d + 0.3) * (0.5 if ri == ro else 1.0)
            Pi0, Pi1, Po0, Po1 = ways[i]["pts"][j], ways[i]["pts"][j + 1], ways[o]["pts"][oj], ways[o]["pts"][oj + 1]
            ax2, ay2 = Pi1[0] - Pi0[0], Pi1[1] - Pi0[1]; px2, py2 = Pi0[0] + ax2 * t, Pi0[1] + ay2 * t; qx2, qy2 = Po0[0] + (Po1[0] - Po0[0]) * u, Po0[1] + (Po1[1] - Po0[1]) * u
            sgn = -1.0 if (ax2 * (qy2 - py2) - ay2 * (qx2 - px2)) > 0 else 1.0       # other on my left -> I go right (offset > 0 = left)
            k = j if t < 0.5 else j + 1
            (offL if sgn > 0 else offR)[i][k] = max((offL if sgn > 0 else offR)[i][k], amt)
            continue
        if ri < ro: L_ = 2 * (d - hwf(o))
        elif d < 4.0: L_ = 0.0 if ways[i]["id"] > ways[o]["id"] else 99.0   # near-duplicate: hide one of the two
        else: L_ = 0.98 * d
        for k in ([j] if t < 0.15 else [j + 1] if t > 0.85 else [j, j + 1]):
            if L_ < 1.0: hide[i][k] = True
            lim[i][k] = min(lim[i][k], max(0.4, L_))
    # T-joints: a deck END that lands on the SIDE of another deck (the other deck has a vertex there that is not one of its ends, e.g. a ramp merging into a trunk). Its square
    # end cap, full width, sticks out past the trunk's edge and lies coplanar with the trunk's top. Pinch the last vertex to a point and tuck it just under the trunk surface.
    n_tee = 0; tees = []
    for i in base:
        pts = ways[i]["pts"]
        for end in (0, len(pts) - 1):
            q = pts[end]; cx, cy = round(q[0] / TOL), round(q[1] / TOL); tee = False
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for o, m in VG.get((cx + dx, cy + dy), ()):
                        if o != i and ways[o]["id"] != ways[i]["id"] and 0 < m < len(ways[o]["pts"]) - 1 and math.hypot(ways[o]["pts"][m][0] - q[0], ways[o]["pts"][m][1] - q[1]) <= TOL: tee = True
            if tee:
                zsall[i][end] = round(max(0.0, zsall[i][end] - 0.45), 3); ways[i].setdefault("te", [0, 0])[0 if end == 0 else 1] = 1; n_tee += 1     # keep the full width and sink the end 0.45 m into the trunk's slab (hidden there): the ramp merges into the trunk instead of ending in a needle
                if os.environ.get("TEE"): tees.append((round(q[0] / M, 5), round(q[1] / K, 5), ways[i]["k"], round(zsall[i][end], 1)))
    if os.environ.get("TEE"): json.dump(tees, open(os.environ["TEE"], "w"))
    print("deck ends landing on the side of another deck, sunk into the trunk (full width):", n_tee)
    for i in base:                                                   # an end that joins another deck keeps its full width and its centre-line: no sideways slide / pinch exactly at the joint (they made the decks end in blunt steps and needles)
        if i not in info: continue
        for e, end in ((0, 0), (1, len(base[i]) - 1)):
            if info[i][e][0] == "join":
                offL[i][end] = offR[i][end] = 0.0; lim[i][end] = float(ways[i]["r"].get("w") or 10)
    RATE = 2.5                                                       # width may change by at most 2.5 m per metre along the road (was 0.35: a deck that dips under its twin became a 30 m needle)
    for i in base:
        cm = cum[i]; ws_ = lim[i]
        for k in range(1, len(ws_)): ws_[k] = min(ws_[k], ws_[k - 1] + RATE * (cm[k] - cm[k - 1]))
        for k in range(len(ws_) - 2, -1, -1): ws_[k] = min(ws_[k], ws_[k + 1] + RATE * (cm[k + 1] - cm[k]))
    n_off = 0
    for i in base:
        net = [max(-7.0, min(7.0, offL[i][k] - offR[i][k])) for k in range(len(base[i]))]
        net = [v if abs(v) >= 1.0 else 0.0 for v in net]                                  # tiny shifts are not worth a kink
        for _ in range(3):                                                                # smooth along the way (a lone shifted vertex made a sharp bend in the centre-line)
            net = [net[k] if k in (0, len(net) - 1) else 0.25 * net[k - 1] + 0.5 * net[k] + 0.25 * net[k + 1] for k in range(len(net))]
        net = [round(v, 1) for v in net]
        if any(abs(v) >= 0.3 for v in net): ways[i]["of"] = net; n_off += 1
    print("decks slid sideways off an overlapping parallel deck:", n_off)
    n_narrow = n_hide = 0
    for i in base:
        w0 = float(ways[i]["r"].get("w") or 10)
        if min(lim[i]) < w0 - 0.1:
            ways[i]["ws"] = [round(v, 1) for v in lim[i]]; n_narrow += 1
        if any(hide[i]):
            n_hide += 1
            for k, h in enumerate(hide[i]):
                if h: zsall[i][k] = round(max(0.0, zsall[i][k] - HIDE), 3)
    print("ways narrowed beside a parallel deck: %d (of which partly hidden under the bigger deck: %d)" % (n_narrow, n_hide))
    left = 0; dbg = collections.Counter(); bad_pts = []
    for i1, j1, t1, i2, j2, t2, up, dn in xs:
        if i1 in zsall and i2 in zsall:
            za = zsall[i1][j1] + (zsall[i1][j1 + 1] - zsall[i1][j1]) * t1; zb = zsall[i2][j2] + (zsall[i2][j2 + 1] - zsall[i2][j2]) * t2
            zu, zd = (za, zb) if ways[i1]["id"] == up else (zb, za)
            if abs(zu - zd) < SEP:
                left += 1
                if os.environ.get("DBG"):
                    i_up = i1 if ways[i1]["id"] == up else i2
                    j_up = j1 if i_up == i1 else j2
                    n_up = len(ways[i_up]["pts"]) - 1
                    adj = lambda p_, q_: any(n == ways[q_]["id"] for _k, el in info[p_] for n in (el or ()))
                    if adj(i1, i2) or adj(i2, i1): dbg["ADJACENT"] += 1
                    else:
                        # shared-neighbour (2 hops)
                        nb = lambda p_: {n for _k, el in info[p_] for n in (el or ())}
                        if nb(i1) & nb(i2): dbg["TWO_HOP"] += 1
                    why = "cap" if tier[up] >= 4 else "end_of_up" if (j_up == 0 or j_up == n_up - 1) else "mid"
                    why += "/same_z" if abs(zu - zd) < 0.5 else "/up_lower" if zu < zd else "/close"
                    dbg[why] += 1
                    P1, P2 = ways[i1]["pts"][j1], ways[i1]["pts"][j1 + 1]
                    bad_pts.append((round((P1[0] + (P2[0] - P1[0]) * t1) / M, 6), round((P1[1] + (P2[1] - P1[1]) * t1) / K, 6), round(zu - zd, 1), ways[i1]["k"], ways[i2]["k"]))
    if os.environ.get("DBG"): print(dict(dbg)); json.dump(bad_pts, open(os.environ["DBG"], "w"))
    print("crossings:", len(xs), " ways lifted:", sum(1 for t in tier.values() if t), " rounds:", rnd + 1, " crossings still < %.0f m apart: %d" % (SEP, left))
    for i, w in enumerate(ways):
        r = w["r"]; r.pop("zs", None); r.pop("ws", None); r.pop("fe", None); r.pop("of", None); r.pop("te", None)
        if i in info and any(k == "free" for k, _ in info[i]): r["fe"] = [1 if k == "free" else 0 for k, _ in info[i]]     # an end that touches nothing: the renderer props it on a pier
        if w.get("ws"): r["ws"] = w["ws"]
        if w.get("of"): r["of"] = w["of"]
        if w.get("te"): r["te"] = w["te"]
        if i not in zsall: continue
        base = DECK_Z[w["k"]]; zs = [round(v, 1) for v in zsall[i]]
        if any(abs(v - base) > 0.05 for v in zs): r["zs"] = zs; stats["ramped_ways"] += 1
    # propagate: every copy takes the solved polyline (with its snapped / densified vertices, in its own tile's local metres), heights, widths and end flags of the distinct way
    for w, c in dups:
        o = docs[w["f"]]["origin"]; kx = 111320 * math.cos(math.radians(o[1])); r, rc = w["r"], c["r"]
        r["p"] = [[round((X - o[0] * M) * kx / M, 1), round(Y - o[1] * K, 1)] for X, Y in c["pts"]]
        for key in ("e", "gf", "zs", "ws", "fe", "of", "te"):
            if key in rc: r[key] = rc[key]
            else: r.pop(key, None)
    print(f"gap-filled ways: {filled}  ends: {dict(stats)}")
    if args.dry_run: return
    n = 0
    for f, d in docs.items():
        txt = json.dumps(d, ensure_ascii=False, separators=(",", ":"))
        if txt == orig[f]: continue
        if args.backup: os.makedirs(args.backup, exist_ok=True); shutil.copy2(f, args.backup)
        with open(f, "w") as fh: fh.write(txt)
        n += 1
    print("rewrote", n, "of", len(docs), "files")


if __name__ == "__main__":
    main()
