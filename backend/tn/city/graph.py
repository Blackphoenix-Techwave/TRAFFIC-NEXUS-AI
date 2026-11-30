"""กราฟถนนกรุงเทพฯ: สร้างจากทางใน OSM, บันทึกแบบกระชับ, โหลด, และหาช่วงถนนใกล้จุด

พิกัดเป็น [lon, lat] เสมอ ช่วงถนน 1 ช่วง = 1 ทิศ รหัสช่วง `w<wayId>.<ลำดับช่วงในทาง><f|r>`
(f = ตามทิศของทางใน OSM, r = ย้อนทิศ) รหัสเดิมเมื่อสร้างซ้ำจากไฟล์เดิม
ความเร็วมาจาก maxspeed หรือชนิดถนน เลนและความจุมาจากชนิดถนนเท่านั้น จึงติดป้าย GENERIC_ASSUMPTION ทุกช่วง
"""
from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from pathlib import Path

import numpy as np

from ..modules.maps import haversine_m
from ..schema import ModelError
from .geo import SERVICE_BBOX

LABELS = ["GENERIC_ASSUMPTION"]

# ชนิดถนน: (ความเร็ว กม./ชม., เลนต่อทิศ, ความจุต่อเลน คัน/ชม.)
HIGHWAY = {
    "motorway": (80, 3, 1800),
    "motorway_link": (50, 1, 1600),
    "trunk": (60, 2, 1600),
    "trunk_link": (40, 1, 1400),
    "primary": (60, 2, 1200),
    "primary_link": (40, 1, 1100),
    "secondary": (50, 2, 1000),
    "secondary_link": (40, 1, 900),
    "tertiary": (40, 1, 800),
    "tertiary_link": (30, 1, 700),
    "unclassified": (30, 1, 600),
    "residential": (30, 1, 500),
    "living_street": (20, 1, 300),
}
HW_NAMES = list(HIGHWAY)
_DENY = {"no", "private"}
_ALLOW = {"yes", "designated", "permissive", "destination", "delivery", "customers"}


# ---------------------------------------------------------------- จัดประเภททาง

def _speed_kmh(tag, default):
    if not tag:
        return default
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(mph|km/h|kmh)?\s*", str(tag).split(";")[0])
    if not m:
        return default
    v = float(m.group(1)) * (1.609344 if m.group(2) == "mph" else 1.0)
    return v if 3 <= v <= 150 else default


def classify_way(tags):
    """คืน (highway, oneway 'both'|'fwd'|'rev', speedKmh, name) หรือ None ถ้ารถไม่ควรวิ่ง"""
    hw = tags.get("highway")
    if hw not in HIGHWAY or tags.get("area") == "yes":
        return None
    # access: ปฏิเสธเมื่อห้ามรถยนต์ เว้นแต่ระบุอนุญาตเฉพาะรถยนต์ชัด ๆ
    for k in ("motor_vehicle", "motorcar", "vehicle"):
        v = tags.get(k)
        if v in _DENY:
            return None
        if v in _ALLOW:
            break
    else:
        if tags.get("access") in _DENY:
            return None
    ow = str(tags.get("oneway", "")).lower()
    if ow in ("yes", "1", "true"):
        mode = "fwd"
    elif ow in ("-1", "reverse"):
        mode = "rev"
    elif ow in ("no", "0", "false"):
        mode = "both"
    elif tags.get("junction") in ("roundabout", "circular") or hw in ("motorway", "motorway_link"):
        mode = "fwd"
    else:
        mode = "both"
    speed = _speed_kmh(tags.get("maxspeed"), HIGHWAY[hw][0])
    return hw, mode, speed, (tags.get("name") or "").strip() or None


# ---------------------------------------------------------------- สร้างกราฟ

def _clip_runs(nodes, coords, bbox):
    if bbox is None:
        return [(nodes, coords)]
    w, s, e, n = bbox
    runs, cur_n, cur_c = [], [], []
    for nid, c in zip(nodes, coords):
        if w <= c[0] <= e and s <= c[1] <= n:
            cur_n.append(nid)
            cur_c.append(c)
        else:
            if len(cur_n) > 1:
                runs.append((cur_n, cur_c))
            cur_n, cur_c = [], []
    if len(cur_n) > 1:
        runs.append((cur_n, cur_c))
    return runs


def _strong_components(n, src, dst):
    """Tarjan แบบไม่เรียกซ้ำ คืน comp[i] ของแต่ละโหนด"""
    order = np.argsort(src, kind="stable")
    adj = dst[order].tolist()
    start = np.searchsorted(src[order], np.arange(n + 1)).tolist()
    index = [-1] * n
    low = [0] * n
    on = [False] * n
    comp = [-1] * n
    stack, counter, ncomp = [], 0, 0
    for root in range(n):
        if index[root] != -1:
            continue
        work = [(root, start[root])]
        index[root] = low[root] = counter
        counter += 1
        stack.append(root)
        on[root] = True
        while work:
            v, i = work[-1]
            if i < start[v + 1]:
                work[-1] = (v, i + 1)
                w = adj[i]
                if index[w] == -1:
                    index[w] = low[w] = counter
                    counter += 1
                    stack.append(w)
                    on[w] = True
                    work.append((w, start[w]))
                elif on[w] and index[w] < low[v]:
                    low[v] = index[w]
            else:
                work.pop()
                if work:
                    u = work[-1][0]
                    if low[v] < low[u]:
                        low[u] = low[v]
                if low[v] == index[v]:
                    while True:
                        w = stack.pop()
                        on[w] = False
                        comp[w] = ncomp
                        if w == v:
                            break
                    ncomp += 1
    return np.asarray(comp, dtype=np.int64), ncomp


def build_graph(ways, bbox=SERVICE_BBOX):
    """ways: iterable ของ {id, nodes: [osmNodeId], coords: [[lon, lat]], tags: {}}"""
    runs = []  # (wayId, nodeIds, coords, highway, mode, speed, name)
    for w in ways:
        cls = classify_way(w["tags"])
        if cls is None:
            continue
        for nodes, coords in _clip_runs(list(w["nodes"]), [tuple(c) for c in w["coords"]], bbox):
            # ตัดโหนดซ้ำติดกัน
            nn, cc = [nodes[0]], [coords[0]]
            for a, b in zip(nodes[1:], coords[1:]):
                if a != nn[-1]:
                    nn.append(a)
                    cc.append(b)
            if len(nn) > 1:
                runs.append((int(w["id"]), nn, cc) + cls)
    runs.sort(key=lambda r: r[0])

    use = defaultdict(int)
    for r in runs:
        for a in r[1]:
            use[a] += 1
    # ถ้าทางเดียวกันถูกตัดเป็นหลาย run ให้ลำดับช่วงต่อกัน
    piece_of = defaultdict(int)

    segs = []  # dict ของช่วงตามทิศ
    for wid, nodes, coords, hw, mode, speed, name in runs:
        cuts = [0] + [i for i in range(1, len(nodes) - 1) if use[nodes[i]] > 1] + [len(nodes) - 1]
        for a, b in zip(cuts, cuts[1:]):
            k = piece_of[wid]
            piece_of[wid] += 1
            pn, pc = nodes[a:b + 1], coords[a:b + 1]
            length = sum(haversine_m(pc[i], pc[i + 1]) for i in range(len(pc) - 1))
            base = dict(way=wid, piece=k, hw=hw, speed=speed, name=name, length=length)
            if mode in ("both", "fwd"):
                segs.append(dict(base, fwd=1, frm=pn[0], to=pn[-1], xy=pc))
            if mode in ("both", "rev"):
                segs.append(dict(base, fwd=0, frm=pn[-1], to=pn[0], xy=pc[::-1]))
    segs.sort(key=lambda s: (s["way"], s["piece"], -s["fwd"]))

    # เก็บเฉพาะส่วนที่เชื่อมถึงกันทั้งสองทางใหญ่สุด
    node_ids = sorted({s["frm"] for s in segs} | {s["to"] for s in segs})
    nidx = {n: i for i, n in enumerate(node_ids)}
    keep = []
    if segs:
        src = np.array([nidx[s["frm"]] for s in segs], dtype=np.int64)
        dst = np.array([nidx[s["to"]] for s in segs], dtype=np.int64)
        comp, ncomp = _strong_components(len(node_ids), src, dst)
        sizes = np.bincount(comp, minlength=ncomp)
        big = int(np.argmax(sizes))
        keep = [s for s, a, b in zip(segs, src, dst) if comp[a] == big and comp[b] == big]
    segs = keep

    node_ids = sorted({s["frm"] for s in segs} | {s["to"] for s in segs})
    nidx = {n: i for i, n in enumerate(node_ids)}
    node_xy = {}
    for s in segs:
        node_xy[s["frm"]] = s["xy"][0]
        node_xy[s["to"]] = s["xy"][-1]

    key_to_i = {(s["way"], s["piece"], s["fwd"]): i for i, s in enumerate(segs)}
    names, name_i = [], {}
    n = len(segs)
    a = dict(
        way=np.zeros(n, np.int64), piece=np.zeros(n, np.int32), fwd=np.zeros(n, np.int8),
        frm=np.zeros(n, np.int32), to=np.zeros(n, np.int32), length=np.zeros(n, np.float64),
        speed=np.zeros(n, np.float32), lanes=np.zeros(n, np.int8), cap=np.zeros(n, np.int32),
        reverse=np.full(n, -1, np.int32), name=np.full(n, -1, np.int32), hw=np.zeros(n, np.int8),
        geo_off=np.zeros(n + 1, np.int64),
    )
    xy = []
    for i, s in enumerate(segs):
        _, lanes, lane_cap = HIGHWAY[s["hw"]]
        a["way"][i], a["piece"][i], a["fwd"][i] = s["way"], s["piece"], s["fwd"]
        a["frm"][i], a["to"][i] = nidx[s["frm"]], nidx[s["to"]]
        a["length"][i], a["speed"][i] = s["length"], s["speed"]
        a["lanes"][i], a["cap"][i] = lanes, lanes * lane_cap
        a["hw"][i] = HW_NAMES.index(s["hw"])
        a["reverse"][i] = key_to_i.get((s["way"], s["piece"], 1 - s["fwd"]), -1)
        if s["name"]:
            if s["name"] not in name_i:
                name_i[s["name"]] = len(names)
                names.append(s["name"])
            a["name"][i] = name_i[s["name"]]
        a["geo_off"][i + 1] = a["geo_off"][i] + len(s["xy"])
        xy.extend(s["xy"])
    a["geo_xy"] = np.asarray(xy, dtype=np.float64).reshape(-1, 2)
    a["node_osm"] = np.asarray(node_ids, dtype=np.int64)
    a["node_xy"] = np.asarray([node_xy[x] for x in node_ids], dtype=np.float64).reshape(-1, 2)
    return CityGraph(a, names, bbox)


# ---------------------------------------------------------------- กราฟ

_CELL = 0.002  # องศา ~220 ม.


class CityGraph:
    def __init__(self, arrays, names, bbox=SERVICE_BBOX):
        self.a = arrays
        self.names = list(names)
        self.bbox = tuple(bbox) if bbox else None
        self._grid = None
        self._out = None
        self._ids = None

    # -- ขนาด / รหัส
    @property
    def segment_count(self):
        return len(self.a["way"])

    @property
    def node_count(self):
        return len(self.a["node_osm"])

    def _id_list(self):
        if self._ids is None:
            a = self.a
            self._ids = [f"w{w}.{p}{'f' if f else 'r'}" for w, p, f in zip(a["way"].tolist(), a["piece"].tolist(), a["fwd"].tolist())]
            self._index = {s: i for i, s in enumerate(self._ids)}
        return self._ids

    def ids(self):
        return list(self._id_list())

    def _i(self, sid):
        self._id_list()
        return self._index.get(sid)

    def segment(self, sid):
        """ข้อมูลช่วงถนน หรือ None ถ้าไม่มีรหัสนี้"""
        i = self._i(sid)
        if i is None:
            return None
        a = self.a
        r = int(a["reverse"][i])
        length = float(a["length"][i])
        speed = float(a["speed"][i])
        ni = int(a["name"][i])
        o, e = int(a["geo_off"][i]), int(a["geo_off"][i + 1])
        return {
            "id": sid,
            "reverseId": self._ids[r] if r >= 0 else None,
            "fromNode": int(a["frm"][i]),
            "toNode": int(a["to"][i]),
            "lengthM": length,
            "speedKmh": speed,
            "freeFlowS": length / (speed / 3.6),
            "lanes": int(a["lanes"][i]),
            "capacityVph": int(a["cap"][i]),
            "highway": HW_NAMES[int(a["hw"][i])],
            "name": self.names[ni] if ni >= 0 else None,
            "wayId": int(a["way"][i]),
            "geometry": a["geo_xy"][o:e].tolist(),
            "labels": list(LABELS),
        }

    def node_lonlat(self, node):
        x = self.a["node_xy"][node]
        return [float(x[0]), float(x[1])]

    def out_segments(self, node):
        """รหัสช่วงที่ออกจากโหนด"""
        if self._out is None:
            self._id_list()
            out = defaultdict(list)
            for i, f in enumerate(self.a["frm"].tolist()):
                out[f].append(self._ids[i])
            self._out = out
        return list(self._out.get(int(node), ()))

    # -- ดัชนีเชิงพื้นที่ (กริด)
    def _build_grid(self):
        a = self.a
        grid = defaultdict(list)
        off = a["geo_off"]
        xy = a["geo_xy"]
        for i in range(self.segment_count):
            p = xy[off[i]:off[i + 1]]
            x0, y0 = p.min(axis=0)
            x1, y1 = p.max(axis=0)
            for cx in range(int(math.floor(x0 / _CELL)), int(math.floor(x1 / _CELL)) + 1):
                for cy in range(int(math.floor(y0 / _CELL)), int(math.floor(y1 / _CELL)) + 1):
                    grid[(cx, cy)].append(i)
        self._grid = grid

    @staticmethod
    def _dist_m(lon, lat, p):
        kx = 111320.0 * math.cos(math.radians(lat))
        ky = 110574.0
        px = (p[:, 0] - lon) * kx
        py = (p[:, 1] - lat) * ky
        ax, ay, bx, by = px[:-1], py[:-1], px[1:], py[1:]
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        t = np.where(L > 0, np.clip(-(ax * dx + ay * dy) / np.where(L > 0, L, 1), 0, 1), 0)
        return float(np.sqrt((ax + t * dx) ** 2 + (ay + t * dy) ** 2).min())

    def nearest_segments(self, lonlat, radius_m=50, limit=None):
        """[(รหัสช่วง, ระยะ ม.)] ภายใน radius_m เรียงใกล้ก่อน"""
        if self._grid is None:
            self._build_grid()
        lon, lat = float(lonlat[0]), float(lonlat[1])
        dlon = radius_m / (111320.0 * math.cos(math.radians(lat)))
        dlat = radius_m / 110574.0
        cand = set()
        for cx in range(int(math.floor((lon - dlon) / _CELL)), int(math.floor((lon + dlon) / _CELL)) + 1):
            for cy in range(int(math.floor((lat - dlat) / _CELL)), int(math.floor((lat + dlat) / _CELL)) + 1):
                cand.update(self._grid.get((cx, cy), ()))
        off, xy = self.a["geo_off"], self.a["geo_xy"]
        found = []
        for i in cand:
            d = self._dist_m(lon, lat, xy[off[i]:off[i + 1]])
            if d <= radius_m:
                found.append((d, i))
        self._id_list()
        found.sort()
        res = [(self._ids[i], d) for d, i in found]
        return res[:limit] if limit else res

    def segments_near(self, lonlat, radius_m=50):
        """รหัสช่วงภายใน radius_m เรียงใกล้ก่อน"""
        return [s for s, _ in self.nearest_segments(lonlat, radius_m)]

    # -- บันทึก / โหลด
    def save(self, directory):
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(d / "graph.npz", **self.a)
        meta = {"bbox": list(self.bbox) if self.bbox else None, "names": self.names,
                "segments": self.segment_count, "nodes": self.node_count}
        (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")

    @classmethod
    def load(cls, directory):
        d = Path(directory)
        if not (d / "graph.npz").is_file() or not (d / "meta.json").is_file():
            raise ModelError("MAP_NOT_BUILT", "ยังไม่ได้สร้างกราฟถนน ให้รัน uv run python tools/build_city.py ก่อน")
        meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
        with np.load(d / "graph.npz") as z:
            arrays = {k: z[k] for k in z.files}
        return cls(arrays, meta["names"], meta["bbox"])
