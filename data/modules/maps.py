"""Map module: GeoJSON road lines -> model network; connectivity checks; GeoJSON / SVG export. Stdlib only.

Input: GeoJSON FeatureCollection of LineString features. Per feature properties:
  id (required, unique) · name · oneway (bool, default false -> two directed edges)
  speed: freeFlowSpeedMps or speedKmh        capacity: capacityVehiclesPerHour, or lanes + defaults.laneCapacityVph
  lanes · restriction ("none" | "soft_avoid" | "hard_exclude")
Nothing is guessed: a missing speed/capacity is an error unless the caller passes an explicit default in `defaults`,
and every default actually used is listed in the returned `assumptions`.
Lines are split at vertices shared with other features (junctions); node ids are assigned in sorted-coordinate order.
"""
from __future__ import annotations

import html
import math
from collections import defaultdict

from ..schema import RESTRICTIONS, ModelError
from ..sim import shortest_path

EARTH_R = 6371008.8


def haversine_m(a, b):
    (lon1, lat1), (lon2, lat2) = a, b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_R * math.asin(math.sqrt(h))


def _key(c):
    return (round(float(c[0]), 6), round(float(c[1]), 6))


def from_geojson(fc: dict, defaults: dict | None = None, network_id="network-import", version="import-v1") -> dict:
    defaults = defaults or {}
    problems, assumptions = [], []
    if not isinstance(fc, dict) or fc.get("type") != "FeatureCollection":
        raise ModelError("SCENARIO_INVALID", "GeoJSON FeatureCollection required")
    feats = []
    for i, f in enumerate(fc.get("features", [])):
        g = (f or {}).get("geometry") or {}
        pr = (f or {}).get("properties") or {}
        if g.get("type") != "LineString" or len(g.get("coordinates", [])) < 2:
            problems.append({"code": "SCENARIO_INVALID", "path": f"features[{i}]", "message": "LineString with >= 2 points required"}); continue
        if not pr.get("id"):
            problems.append({"code": "SCENARIO_INVALID", "path": f"features[{i}].properties.id", "message": "required"}); continue
        feats.append((str(pr["id"]), pr, [_key(c) for c in g["coordinates"]]))
    ids = [f[0] for f in feats]
    for d in {x for x in ids if ids.count(x) > 1}:
        problems.append({"code": "SCENARIO_INVALID", "path": "properties.id", "message": f"duplicate id {d}"})
    if not feats and not problems:
        problems.append({"code": "SCENARIO_INVALID", "path": "features", "message": "no features"})

    use = defaultdict(int)
    for _, _, pts in feats:
        for p in set(pts):
            use[p] += 1
    ends = {p for _, _, pts in feats for p in (pts[0], pts[-1])}
    junction = {p for p, n in use.items() if n > 1} | ends

    def attrs(fid, pr):
        out = {}
        sp = pr.get("freeFlowSpeedMps")
        if sp is None and pr.get("speedKmh") is not None:
            sp = pr["speedKmh"] / 3.6
        if sp is None and defaults.get("speedKmh") is not None:
            sp = defaults["speedKmh"] / 3.6
            assumptions.append(f"{fid}: speed missing -> default {defaults['speedKmh']} km/h (caller-supplied)")
        cap = pr.get("capacityVehiclesPerHour")
        lanes = pr.get("lanes", defaults.get("lanes"))
        if cap is None and lanes and defaults.get("laneCapacityVph"):
            cap = lanes * defaults["laneCapacityVph"]
            assumptions.append(f"{fid}: capacity = {lanes} lanes x {defaults['laneCapacityVph']} veh/h/lane (caller-supplied)")
        for k, v in (("freeFlowSpeedMps", sp), ("capacityVehiclesPerHour", cap)):
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not v > 0:
                problems.append({"code": "SCENARIO_INVALID", "path": f"{fid}.{k}", "message": "missing or non-positive; supply it or an explicit default"})
        out.update(freeFlowSpeedMps=sp, capacityVehiclesPerHour=cap, lanes=int(lanes or 1))
        r = pr.get("restriction", "none")
        if r not in RESTRICTIONS:
            problems.append({"code": "SCENARIO_INVALID", "path": f"{fid}.restriction", "message": f"one of {sorted(RESTRICTIONS)}"}); r = "none"
        out["restriction"] = r
        return out

    raw = []  # (edge id, a, b, geometry, attrs, name)
    for fid, pr, pts in feats:
        a = attrs(fid, pr)
        cuts = [0] + [i for i in range(1, len(pts) - 1) if pts[i] in junction] + [len(pts) - 1]
        segs = [pts[cuts[j]:cuts[j + 1] + 1] for j in range(len(cuts) - 1)]
        for j, seg in enumerate(segs):
            eid = fid if len(segs) == 1 else f"{fid}#{j + 1}"
            raw.append((eid, seg, a, pr.get("name"), bool(pr.get("oneway", False))))
    if problems:
        raise ModelError("SCENARIO_INVALID", f"{len(problems)} problem(s) in map data", problems)

    coords = sorted({p for _, seg, *_ in raw for p in (seg[0], seg[-1])})
    nid = {c: f"n{i + 1}" for i, c in enumerate(coords)}
    edges = []
    for eid, seg, a, name, oneway in raw:
        length = sum(haversine_m(seg[i], seg[i + 1]) for i in range(len(seg) - 1))
        if length <= 0:
            raise ModelError("SCENARIO_INVALID", f"edge {eid} has zero length")
        base = dict(a, lengthM=round(length, 2), **({"name": name} if name else {}))
        edges.append(dict(base, id=eid, **{"from": nid[seg[0]], "to": nid[seg[-1]]}, geometry=[list(p) for p in seg]))
        if not oneway:
            edges.append(dict(base, id=eid + "~r", **{"from": nid[seg[-1]], "to": nid[seg[0]]}, geometry=[list(p) for p in reversed(seg)]))
    return {"network": {"id": network_id, "version": version, "coordinateSystem": "EPSG:4326",
                        "nodes": [{"id": nid[c], "x": c[0], "y": c[1]} for c in coords], "edges": edges},
            "assumptions": assumptions}


def check_network(network: dict, od_pairs=()) -> dict:
    """Strongly-connected components (iterative Kosaraju), isolated nodes, dead ends, unreachable OD pairs."""
    nodes = [n["id"] for n in network["nodes"]]
    fwd, rev = defaultdict(list), defaultdict(list)
    for e in network["edges"]:
        if e.get("restriction") == "hard_exclude":
            continue
        fwd[e["from"]].append(e["to"]); rev[e["to"]].append(e["from"])

    def reach(src, g):
        seen, st = {src}, [src]
        while st:
            u = st.pop()
            for v in g[u]:
                if v not in seen:
                    seen.add(v); st.append(v)
        return seen

    order, seen = [], set()
    for s in nodes:
        if s in seen:
            continue
        seen.add(s); st = [(s, iter(sorted(fwd[s])))]
        while st:
            u, it = st[-1]
            for v in it:
                if v not in seen:
                    seen.add(v); st.append((v, iter(sorted(fwd[v])))); break
            else:
                order.append(u); st.pop()
    comp, comps = {}, []
    for s in reversed(order):
        if s in comp:
            continue
        members, st = [], [s]; comp[s] = len(comps)
        while st:
            u = st.pop(); members.append(u)
            for v in rev[u]:
                if v not in comp:
                    comp[v] = len(comps); st.append(v)
        comps.append(sorted(members))
    deg_out = {n: len(fwd[n]) for n in nodes}; deg_in = {n: len(rev[n]) for n in nodes}
    big = max(comps, key=len) if comps else []
    unreachable = [[a, b] for a, b in od_pairs if b not in reach(a, fwd)]
    return {"nodes": len(nodes), "edges": len(network["edges"]), "stronglyConnectedComponents": len(comps),
            "largestComponentShare": round(len(big) / len(nodes), 4) if nodes else 0.0,
            "isolatedNodes": sorted(n for n in nodes if deg_in[n] == 0 and deg_out[n] == 0),
            "deadEnds": sorted(n for n in nodes if deg_out[n] == 0 and deg_in[n] > 0),
            "unreachableOdPairs": unreachable, "ok": len(comps) == 1 and not unreachable}


def to_geojson(network: dict) -> dict:
    nodes = {n["id"]: n for n in network["nodes"]}
    feats = []
    for e in network["edges"]:
        g = e.get("geometry") or [[nodes[e["from"]]["x"], nodes[e["from"]]["y"]], [nodes[e["to"]]["x"], nodes[e["to"]]["y"]]]
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": g},
                      "properties": {k: v for k, v in e.items() if k != "geometry"}})
    return {"type": "FeatureCollection", "features": feats}


def to_svg(network: dict, incident_edge: str | None = None, route_edges=(), width=720, height=480, pad=24) -> str:
    """Schematic SVG. Red = incident edge, blue = route_edges, amber dashed = soft_avoid, grey = other. Not a survey-grade map.
    Each edge/node carries data-edge / data-node (ids escaped) and a wide transparent hit-line so a page can make it clickable."""
    route = set(route_edges)
    nodes = {n["id"]: n for n in network["nodes"]}
    geo = network.get("coordinateSystem", "").upper().startswith("EPSG:4326")
    lat0 = sum(n["y"] for n in nodes.values()) / len(nodes) if geo else 0
    kx = math.cos(math.radians(lat0)) if geo else 1.0
    xs = [n["x"] * kx for n in nodes.values()]; ys = [n["y"] for n in nodes.values()]
    sx = (width - 2 * pad) / ((max(xs) - min(xs)) or 1); sy = (height - 2 * pad) / ((max(ys) - min(ys)) or 1)
    s = min(sx, sy)
    px = lambda x: pad + (x * kx - min(xs)) * s
    py = lambda y: height - pad - (y - min(ys)) * s
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-label="road network (schematic)">']
    for e in network["edges"]:
        if e["id"].endswith("~r"):
            continue
        pts = e.get("geometry") or [[nodes[e["from"]]["x"], nodes[e["from"]]["y"]], [nodes[e["to"]]["x"], nodes[e["to"]]["y"]]]
        d = " ".join(f"{px(x):.1f},{py(y):.1f}" for x, y in pts)
        inc = e["id"] == incident_edge
        rt = e["id"] in route
        col = "#c0392b" if inc else ("#2471a3" if rt else ("#d68910" if e.get("restriction") != "none" else "#7f8c8d"))
        dash = ' stroke-dasharray="6 4"' if e.get("restriction") == "soft_avoid" else ""
        eid = html.escape(str(e["id"]), quote=True)
        label = html.escape(str(e.get("name") or e["id"]), quote=True)
        out.append(f'<polyline data-edge="{eid}" points="{d}" fill="none" stroke="{col}" stroke-width="{4 if inc else (3.5 if rt else 2.5)}"{dash} stroke-linecap="round"><title>{eid} {label}</title></polyline>')
        out.append(f'<polyline data-edge="{eid}" points="{d}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="12" pointer-events="stroke"/>')
    for n in nodes.values():
        nid = html.escape(str(n["id"]), quote=True)
        out.append(f'<circle data-node="{nid}" cx="{px(n["x"]):.1f}" cy="{py(n["y"]):.1f}" r="4.5" fill="#2c3e50"><title>{nid}</title></circle>')
    return "\n".join(out + ["</svg>"])


class _G:
    def __init__(self, network):
        self.edges = {e["id"]: dict(e, restriction=e.get("restriction", "none")) for e in network["edges"]}
        self.adj = defaultdict(list)
        for eid in sorted(self.edges):
            self.adj[self.edges[eid]["from"]].append(eid)


def route(network: dict, src: str, dst: str) -> dict:
    """Free-flow shortest path (hard_exclude edges never used). Raises if the pair is not connected."""
    nodes = {n["id"] for n in network["nodes"]}
    if src not in nodes or dst not in nodes or src == dst:
        raise ModelError("SCENARIO_INVALID", "from/to must be two different existing node ids")
    g = _G(network)
    path = shortest_path(g, src, dst, lambda eid: g.edges[eid]["lengthM"] / g.edges[eid]["freeFlowSpeedMps"])
    if path is None:
        raise ModelError("SCENARIO_INVALID", f"no route from {src} to {dst} (not connected, one-way/hard_exclude, or cut by the map boundary)")
    return {"edges": path, "lengthM": round(sum(g.edges[e]["lengthM"] for e in path), 1),
            "freeFlowSeconds": round(sum(g.edges[e]["lengthM"] / g.edges[e]["freeFlowSpeedMps"] for e in path), 1)}


def suggest(network: dict, min_len: float = 800.0, max_len: float = 3500.0, prefer_edges=(), limit: int = 700, min_edges: int = 4) -> dict:
    """Pick a connected origin/destination pair (route >= min_edges edges, min_len..max_len metres) and an incident edge on that route.

    Deterministic. With prefer_edges (e.g. edges that carry a real camera) it first looks for a route that uses one of them.
    This only saves the user a few clicks; it is a convenience, not a claim that this is the "right" scenario.
    """
    ids = sorted(n["id"] for n in network["nodes"])
    prefer = {x[:-2] if x.endswith("~r") else x for x in prefer_edges}
    g = _G(network)
    cost = lambda eid: g.edges[eid]["lengthM"] / g.edges[eid]["freeFlowSpeedMps"]
    for need in ((True, False) if prefer else (False,)):
        tried = 0
        small = len(ids) <= 60
        for a in (ids if small else ids[::2]):
            for b in (ids if small else ids[1::3]):
                if a == b:
                    continue
                tried += 1
                if tried > limit:
                    break
                path = shortest_path(g, a, b, cost)
                if not path or len(path) < min_edges:
                    continue
                length = sum(g.edges[e]["lengthM"] for e in path)
                if not min_len <= length <= max_len:
                    continue
                base = [e[:-2] if e.endswith("~r") else e for e in path]
                cam = next((e for e in path if (e[:-2] if e.endswith("~r") else e) in prefer), None)
                if need and cam is None:
                    continue
                mid = len(path) // 2
                order = sorted(range(len(path)), key=lambda i: abs(i - mid))
                inc = next((path[i] for i in order if base[i] not in prefer), path[mid])
                return {"from": a, "to": b, "route": {"edges": path, "lengthM": round(length, 1),
                        "freeFlowSeconds": round(sum(cost(e) for e in path), 1)}, "incidentEdge": inc, "cameraEdge": cam}
            if tried > limit:
                break
    raise ModelError("SCENARIO_INVALID", "could not find a suitable origin/destination pair automatically; pick them on the map")
