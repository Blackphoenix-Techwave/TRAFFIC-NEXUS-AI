"""Nav module: turn-by-turn directions on the model's road graph. Stdlib only.

Routes are computed on free-flow travel time (length / freeFlowSpeed). It does NOT know live traffic. The optional incident-aware route
multiplies the time of the incident edge by 1/capacityFactor -- a crude proxy for "this stretch is slower", not a queue simulation;
the response says so. Maneuvers come from the bearing change between consecutive road segments of the geometry.
"""
from __future__ import annotations

import math

from ..schema import ModelError
from .maps import _G, haversine_m, shortest_path

MANEUVER_TH = {"straight": "ตรงไป", "slight_right": "เฉียงขวา", "right": "เลี้ยวขวา", "sharp_right": "เลี้ยวหักศอกขวา",
               "slight_left": "เฉียงซ้าย", "left": "เลี้ยวซ้าย", "sharp_left": "เลี้ยวหักศอกซ้าย", "uturn": "กลับรถ"}


def bearing(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.degrees(math.atan2((b[0] - a[0]) * k, b[1] - a[1])) % 360


def _bearing_out(pts, ahead=15.0):
    """Bearing of the first `ahead` metres of a polyline."""
    d = 0.0
    for i in range(1, len(pts)):
        d += haversine_m(pts[i - 1], pts[i])
        if d >= ahead or i == len(pts) - 1:
            return bearing(pts[0], pts[i])
    return bearing(pts[0], pts[-1])


def _bearing_in(pts, ahead=15.0):
    return (_bearing_out(pts[::-1], ahead) + 180) % 360


def classify(delta):
    d = (delta + 180) % 360 - 180
    a = abs(d)
    if a < 20:
        return "straight"
    if a > 170:
        return "uturn"
    side = "right" if d > 0 else "left"
    return ("slight_" if a < 60 else "sharp_" if a > 120 else "") + side


def _geom(network, e):
    nodes = {n["id"]: n for n in network["nodes"]}
    return [list(p) for p in (e.get("geometry") or [[nodes[e["from"]]["x"], nodes[e["from"]]["y"]], [nodes[e["to"]]["x"], nodes[e["to"]]["y"]]])]


def _detail(network, edge_ids, factor_map):
    es = {e["id"]: e for e in network["edges"]}
    path, cum_d, cum_t = [], [], []
    d = t = 0.0
    segs = []                                   # per edge: (id, name, pts, length, time, startDist)
    for eid in edge_ids:
        e = es[eid]
        pts = _geom(network, e)
        L = e["lengthM"]; T = L / e["freeFlowSpeedMps"] * factor_map.get(eid, 1.0)
        segs.append((eid, e.get("name") or "", pts, L, T, d))
        # distribute edge length/time over its vertices proportionally to geometric length
        gl = [haversine_m(pts[i], pts[i + 1]) for i in range(len(pts) - 1)] or [1.0]
        tot = sum(gl) or 1.0
        run = 0.0
        for i, p in enumerate(pts):
            if i > 0:
                run += gl[i - 1]
            if path and i == 0:
                continue                         # shared joint point
            path.append(p); cum_d.append(round(d + L * run / tot, 1)); cum_t.append(round(t + T * run / tot, 1))
        d += L; t += T
    # group consecutive edges into road segments (same non-empty name, or a near-straight continuation of unnamed roads)
    groups = []
    for s in segs:
        if groups:
            g = groups[-1]; prev = g[-1]
            same = (s[1] == g[0][1] and s[1] != "") or (s[1] == "" and g[0][1] == "" and classify(_bearing_out(s[2]) - _bearing_in(prev[2])) == "straight")
            if same:
                g.append(s); continue
        groups.append([s])
    steps = []
    for gi, g in enumerate(groups):
        name = g[0][1] or "ถนนไม่มีชื่อ"
        gl = sum(x[3] for x in g); gt = sum(x[4] for x in g); start = g[0][5]
        if gi == 0:
            man, text = "depart", f"ออกเดินทางบน {name}"
        else:
            prev = groups[gi - 1][-1]
            man = classify(_bearing_out(g[0][2]) - _bearing_in(prev[2]))
            text = (f"ตรงไปบน {name}" if man == "straight" else "กลับรถ" if man == "uturn" else f"{MANEUVER_TH[man]}เข้า {name}")
        steps.append({"maneuver": man, "text_th": text, "name": g[0][1], "distanceM": round(gl, 1), "durationS": round(gt, 1), "startDistM": round(start, 1),
                      "at": g[0][2][0], "edgeIds": [x[0] for x in g]})
    steps.append({"maneuver": "arrive", "text_th": "ถึงจุดหมาย", "name": "", "distanceM": 0, "durationS": 0, "startDistM": round(d, 1), "at": path[-1], "edgeIds": []})
    return {"edges": edge_ids, "edgeSpans": [[x[0], round(x[5], 1), round(x[5] + x[3], 1)] for x in segs], "lengthM": round(d, 1), "durationS": round(t, 1), "path": [[p[0], p[1], cd, ct] for p, cd, ct in zip(path, cum_d, cum_t)], "steps": steps}


def directions(network: dict, src: str, dst: str, incident_edge: str | None = None, factor: float | None = None) -> dict:
    nodes = {n["id"] for n in network["nodes"]}
    if src not in nodes or dst not in nodes or src == dst:
        raise ModelError("SCENARIO_INVALID", "from/to must be two different existing node ids")
    if incident_edge is not None and not (isinstance(factor, (int, float)) and 0 < factor <= 1):
        raise ModelError("SCENARIO_INVALID", "factor must be within (0, 1] when incidentEdge is given")
    g = _G(network)
    t0 = lambda eid: g.edges[eid]["lengthM"] / g.edges[eid]["freeFlowSpeedMps"]
    base = shortest_path(g, src, dst, t0)
    if base is None:
        raise ModelError("SCENARIO_INVALID", f"no route from {src} to {dst}")
    pen = {}
    if incident_edge is not None:
        b = incident_edge[:-2] if incident_edge.endswith("~r") else incident_edge
        pen = {b: 1.0 / factor, b + "~r": 1.0 / factor}
        pen = {k: v for k, v in pen.items() if k in g.edges}
    routes = [dict(_detail(network, base, {}), kind="fastest", label_th="เส้นทางเร็วสุด (ไม่คิดเหตุ)")]
    notes = ["เวลาคำนวณจากความเร็วจำกัดของถนน ไม่รวมรถติดจริง"]
    if pen:
        routes[0]["durationWithIncidentS"] = round(sum(t0(e) * pen.get(e, 1.0) for e in base), 1)
        routes[0]["passesIncident"] = any(e in pen for e in base)
        alt = shortest_path(g, src, dst, lambda eid: t0(eid) * pen.get(eid, 1.0))
        if alt and alt != base:
            d = _detail(network, alt, pen)
            routes.append(dict(d, kind="avoid_incident", label_th="เส้นทางเลี่ยงเหตุ", durationWithIncidentS=d["durationS"], passesIncident=any(e in pen for e in alt),
                               durationS=round(sum(t0(e) for e in alt), 1)))
        notes.append("เส้นทางเลี่ยงเหตุถือว่าเวลาผ่านช่วงเกิดเหตุนานขึ้น 1/ความจุที่เหลือ เท่า — ค่าประมาณหยาบ ไม่ใช่ผลจำลองคิว")
    return {"routes": routes, "notes": notes}
