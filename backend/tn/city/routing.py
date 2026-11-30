"""หาเส้นทางบนกราฟถนน: A* และเส้นผู้สมัครแบบเพิ่มโทษช่วงที่ใช้แล้ว
ทำงานกับดัชนีช่วงถนน (int) ส่วนรหัสข้อความและการตรวจอินพุตอยู่ใน core.py
ไม่มีข้อมูลห้ามเลี้ยว จึงไม่ได้จำลองการเลี้ยวผิดกฎ เส้นที่ได้ไม่วนซ้ำโหนด จึงไม่มีการกลับรถกลางทาง
"""
from __future__ import annotations

import heapq
import math
import time

import numpy as np

from .graph import LABELS

MAX_OVERLAP = 0.70       # ตัดเส้นที่ซ้อนกับเส้นที่รับแล้วเกินนี้ (สัดส่วนของความยาวเส้นที่สั้นกว่า)
MAX_DETOUR = 1.4         # ตัดเส้นที่ระยะทางยาวกว่าเส้นเร็วสุดเกินกี่เท่า
PENALTY_STEP = 1.0       # ตัวคูณเวลาที่เพิ่มต่อช่วง ทุกครั้งที่เส้นหนึ่งใช้ช่วงนั้น
MAX_ROUNDS = 12          # จำนวนรอบ A* สูงสุดต่อคำขอ
_H_SAFETY = 0.99         # ลดค่า heuristic เล็กน้อย กันความคลาดเคลื่อนจากการประมาณระยะ
ALT_WEIGHT = 2.0         # รอบหาเส้นทางเลือกใช้ A* แบบถ่วง heuristic เพื่อให้เร็ว (ไม่การันตีเส้นเร็วสุด)
TIME_BUDGET_S = 2.0      # หมดเวลานี้แล้วหยุดหาเส้นเพิ่ม คืนเท่าที่ได้ (เส้นแรกหาเสมอ)


class Net:
    """ตารางช่วงถนนแบบ CSR สำหรับ A* สร้างครั้งเดียวต่อกราฟ"""

    def __init__(self, graph):
        a = graph.a
        n = graph.node_count
        frm = a["frm"].astype(np.int64)
        order = np.argsort(frm, kind="stable")
        speed_ms = a["speed"].astype(np.float64) / 3.6
        cost_all = a["length"].astype(np.float64) / speed_ms
        self.start = np.searchsorted(frm[order], np.arange(n + 1)).tolist()
        self.edge = order.tolist()                 # ตำแหน่ง CSR -> ดัชนีช่วง
        self.head = a["to"][order].tolist()        # โหนดปลายของช่วง ที่ตำแหน่ง CSR
        self.cost = cost_all[order].tolist()       # วินาทีตามความเร็วอิสระ ที่ตำแหน่ง CSR
        self.cost_of = cost_all.tolist()           # เหมือนกัน แต่ตามดัชนีช่วง
        self.length_of = a["length"].tolist()
        self.from_of = a["frm"].tolist()
        self.lon = a["node_xy"][:, 0].tolist()
        self.lat = a["node_xy"][:, 1].tolist()
        self.vmax = float(speed_ms.max()) if len(speed_ms) else 1.0


def _heuristic(net: Net, dst: int, weight: float = 1.0):
    dlon, dlat = net.lon[dst], net.lat[dst]
    kx = 111320.0 * math.cos(math.radians(dlat))
    ky = 110574.0
    lon, lat = net.lon, net.lat
    scale = weight * _H_SAFETY / net.vmax

    def h(node):
        return math.hypot((lon[node] - dlon) * kx, (lat[node] - dlat) * ky) * scale
    return h


def astar(net: Net, src: int, dst: int, penalty: dict | None = None, blocked=None,
          weight: float = 1.0, deadline: float | None = None):
    """คืนรายการดัชนีช่วงจาก src ไป dst หรือ None ถ้าไปไม่ถึง
    penalty: {ดัชนีช่วง: ตัวคูณเวลา >= 1} · blocked: ชุดดัชนีช่วงที่ห้ามผ่าน
    weight > 1 ถ่วง heuristic (เร็วขึ้น แต่ไม่การันตีเส้นที่สั้นสุด) · deadline: เวลา time.monotonic() ที่ต้องหยุด (คืน None)"""
    if src == dst:
        return []
    h = _heuristic(net, dst, weight)
    pen = penalty.get if penalty else None
    start, edge, head, cost = net.start, net.edge, net.head, net.cost
    best = {src: 0.0}
    via = {}
    done = set()
    heap = [(h(src), 0.0, src)]
    tick = 0
    while heap:
        _, g, u = heapq.heappop(heap)
        if u in done:
            continue
        tick += 1
        if deadline is not None and tick & 2047 == 0 and time.monotonic() > deadline:
            return None
        if u == dst:
            path = []
            while u != src:
                e = via[u]
                path.append(e)
                u = net.from_of[e]
            path.reverse()
            return path
        done.add(u)
        for p in range(start[u], start[u + 1]):
            e = edge[p]
            if blocked and e in blocked:
                continue
            v = head[p]
            if v in done:
                continue
            c = cost[p]
            if pen:
                c *= pen(e, 1.0)
            ng = g + c
            if ng < best.get(v, math.inf):
                best[v] = ng
                via[v] = e
                heapq.heappush(heap, (ng + h(v), ng, v))
    return None


def path_length(net: Net, path) -> float:
    return sum(net.length_of[e] for e in path)


def path_time(net: Net, path) -> float:
    return sum(net.cost_of[e] for e in path)


def shared_ratio(net: Net, a, b) -> float:
    """ความยาวช่วงที่ใช้ร่วมกัน หารด้วยความยาวของเส้นที่สั้นกว่า (0..1)"""
    sb = set(b)
    shared = sum(net.length_of[e] for e in a if e in sb)
    shorter = min(path_length(net, a), path_length(net, b))
    return shared / shorter if shorter > 0 else 1.0


def candidate_paths(net: Net, src: int, dst: int, k: int = 4, blocked=None):
    """เส้นผู้สมัครไม่เกิน k เส้น เรียงเร็วสุดก่อน (ตามเวลาความเร็วอิสระ) คืน [] ถ้าไปไม่ถึง
    วิธี: หาเส้นเร็วสุดก่อน แล้วเพิ่มโทษช่วงที่ใช้แล้วและหาใหม่ ตัดเส้นซ้ำ ซ้อนเกิน 70% หรืออ้อมเกิน 1.4 เท่า"""
    deadline = time.monotonic() + TIME_BUDGET_S
    first = astar(net, src, dst, None, blocked)
    if first is None or not first:
        return []
    accepted = [first]
    seen = {tuple(first)}
    best_len = path_length(net, first)
    penalty: dict = {}
    for e in first:
        penalty[e] = 1.0 + PENALTY_STEP
    for _ in range(MAX_ROUNDS):
        if len(accepted) >= k:
            break
        path = astar(net, src, dst, penalty, blocked, ALT_WEIGHT, deadline)
        if not path:  # ไปไม่ถึง หรือหมดเวลา
            break
        key = tuple(path)
        for e in path:
            penalty[e] = penalty.get(e, 1.0) + PENALTY_STEP
        if key in seen:
            continue
        seen.add(key)
        if path_length(net, path) > MAX_DETOUR * best_len:
            continue
        if any(shared_ratio(net, path, other) > MAX_OVERLAP for other in accepted):
            continue
        accepted.append(path)
    accepted.sort(key=lambda p: path_time(net, p))
    return accepted


def overlap_pcts(net: Net, paths) -> list[float]:
    """overlapPct ของแต่ละเส้น = ส่วนซ้อนมากสุดกับเส้นที่อยู่ก่อนหน้าในลำดับ (เส้นแรก = 0) หน่วยเปอร์เซ็นต์"""
    out = []
    for i, p in enumerate(paths):
        out.append(round(100.0 * max((shared_ratio(net, p, q) for q in paths[:i]), default=0.0), 1))
    return out


def build_route(graph, net: Net, path, rid: str, overlap_pct: float) -> dict:
    """ประกอบ Route จากรายการดัชนีช่วง (steps และ closedSegmentIds ยังเป็น [])"""
    a = graph.a
    ids = graph._id_list()
    off, xy = a["geo_off"], a["geo_xy"]
    parts = []
    for n, e in enumerate(path):
        pts = xy[off[e]:off[e + 1]]
        parts.append(pts if n == 0 else pts[1:])
    coords = np.concatenate(parts).tolist() if parts else []
    names = []
    for e in path:
        ni = int(a["name"][e])
        if ni >= 0:
            nm = graph.names[ni]
            if not names or names[-1] != nm:
                names.append(nm)
    seen, road_names = set(), []
    for nm in names:
        if nm not in seen:
            seen.add(nm)
            road_names.append(nm)
    return {
        "id": rid,
        "geometry": {"type": "LineString", "coordinates": coords},
        "distanceM": round(path_length(net, path), 1),
        "freeFlowS": round(path_time(net, path), 1),
        "roadNames": road_names,
        "overlapPct": overlap_pct,
        "segmentIds": [ids[e] for e in path],
        "closedSegmentIds": [],
        "steps": [],
        "labels": list(LABELS),
    }

