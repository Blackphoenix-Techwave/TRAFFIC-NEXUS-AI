"""City: กราฟถนน + สถานที่ + หาเส้นทาง พิกัดเป็น [lon, lat] เสมอ ห้าม log พิกัดหรือข้อความค้นหา"""
from __future__ import annotations

import json
import threading
from pathlib import Path

from ..modules.maps import haversine_m
from ..schema import ModelError
from . import routing
from .geo import in_service_area
from .graph import CityGraph

DEFAULT_DIR = Path(__file__).resolve().parents[3] / "data/city/graph"
SNAP_RADII_M = (50, 150, 500)   # จับถนนใกล้สุดภายใน 500 ม. ลองรัศมีเล็กก่อนเพื่อความเร็ว
MAX_K = 4
MAX_SEARCH_LIMIT = 50


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def _point(p, name="จุด"):
    if not isinstance(p, (list, tuple)) or len(p) != 2 or not all(_num(x) for x in p):
        raise ModelError("BAD_POINT", f"{name}ต้องเป็น [lon, lat]")
    lon, lat = float(p[0]), float(p[1])
    if not in_service_area(lon, lat):
        raise ModelError("OUT_OF_AREA", f"{name}อยู่นอกพื้นที่บริการกรุงเทพฯ")
    return [lon, lat]


class City:
    def __init__(self, graph: CityGraph, places, search_index=None):
        self.graph = graph
        self.places = places
        self._index = search_index
        self._net = None
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- โหลด
    @classmethod
    def load(cls, directory=None) -> "City":
        d = Path(directory) if directory else DEFAULT_DIR
        graph = CityGraph.load(d)  # MAP_NOT_BUILT ถ้าไม่มีกราฟ
        pf = d / "places.json"
        if not pf.is_file():
            raise ModelError("MAP_NOT_BUILT", "ยังไม่ได้สร้างข้อมูลสถานที่ ให้รัน uv run python tools/build_city.py ก่อน")
        places = json.loads(pf.read_text(encoding="utf-8"))
        city = cls(graph, places)
        city.warm()
        return city

    def warm(self):
        """สร้างดัชนีที่ใช้ตอนค้นหาเส้นทางล่วงหน้า เพื่อให้คำขอแรกไม่ช้า"""
        self._net_of()
        self.graph.nearest_segments([100.5, 13.7], 1)

    def _net_of(self) -> routing.Net:
        with self._lock:
            if self._net is None:
                self._net = routing.Net(self.graph)
            return self._net

    # ---------------------------------------------------------------- ค้นหา
    def search(self, q, limit=8, near=None):
        if not isinstance(q, str) or not q.strip():
            raise ModelError("BAD_REQUEST", "ต้องระบุคำค้นหา")
        if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MAX_SEARCH_LIMIT:
            raise ModelError("BAD_REQUEST", f"limit ต้องเป็นจำนวนเต็ม 1 ถึง {MAX_SEARCH_LIMIT}")
        if near is not None:
            near = _point(near, "จุดอ้างอิง")
        with self._lock:
            if self._index is None:
                try:
                    from .search import SearchIndex  # BE3
                except ImportError as ex:
                    raise ModelError("INTERNAL", "ระบบค้นหายังไม่พร้อม") from ex
                self._index = SearchIndex(self.places)
            index = self._index
        return index.search(q, limit=limit, near=near)

    # ---------------------------------------------------------------- ช่วงถนน
    def segment(self, segment_id):
        s = self.graph.segment(segment_id) if isinstance(segment_id, str) else None
        if s is None:
            raise ModelError("UNKNOWN_SEGMENT", "ไม่รู้จักรหัสช่วงถนนนี้")
        return {
            "segmentId": s["id"],
            "reverseId": s["reverseId"],
            "name": s["name"],
            "highway": s["highway"],
            "lengthM": s["lengthM"],
            "lanes": s["lanes"],
            "capacityVehiclesPerHour": s["capacityVph"],
            "labels": s["labels"],
            "geometry": {"type": "LineString", "coordinates": s["geometry"]},
        }

    def segments_near(self, lonlat, radius_m=60):
        p = _point(lonlat)
        if not _num(radius_m) or not 0 < radius_m <= 5000:
            raise ModelError("BAD_REQUEST", "radius_m ต้องมากกว่า 0 และไม่เกิน 5000")
        out = []
        for sid, d in self.graph.nearest_segments(p, radius_m):
            s = self.graph.segment(sid)
            out.append({"segmentId": sid, "name": s["name"], "distanceM": round(d, 1)})
        return out

    # ---------------------------------------------------------------- เส้นทาง
    def _snap(self, p, label):
        """โหนดใกล้จุดที่สุดของถนนใกล้สุดภายใน 500 ม."""
        g = self.graph
        for r in SNAP_RADII_M:
            near = g.nearest_segments(p, r, limit=1)
            if near:
                i = g._i(near[0][0])
                a = g.a
                cands = (int(a["frm"][i]), int(a["to"][i]))
                return min(cands, key=lambda n: haversine_m(p, g.node_lonlat(n)))
        raise ModelError("NO_ROAD_NEARBY", f"ไม่พบถนนใกล้{label}ภายใน 500 เมตร")

    def alternatives(self, from_lonlat, to_lonlat, k=4, incidents=None):
        """เส้นผู้สมัครไม่เกิน k เส้น เร็วสุดก่อน (id r1..)
        incidents = รหัสช่วงถนนที่ปิด: เส้นที่ผ่านระบุช่วงนั้นใน closedSegmentIds
        ถ้าทุกเส้นผ่านช่วงปิด จะมีเส้นที่เลี่ยงอย่างน้อยหนึ่งเส้นเมื่อมีทางเลี่ยง ถ้าไม่มีก็คืนเส้นที่ผ่านพร้อมระบุช่วงปิด"""
        a = _point(from_lonlat, "ต้นทาง")
        b = _point(to_lonlat, "ปลายทาง")
        if isinstance(k, bool) or not isinstance(k, int) or not 1 <= k <= MAX_K:
            raise ModelError("BAD_REQUEST", f"k ต้องเป็นจำนวนเต็ม 1 ถึง {MAX_K}")
        closed = None
        if incidents is not None:
            if isinstance(incidents, (str, bytes)) or not isinstance(incidents, (list, tuple, set, frozenset)):
                raise ModelError("BAD_REQUEST", "incidents ต้องเป็นรายการรหัสช่วงถนน")
            closed = set()
            for sid in incidents:
                i = self.graph._i(sid) if isinstance(sid, str) else None
                if i is None:
                    raise ModelError("UNKNOWN_SEGMENT", "ไม่รู้จักรหัสช่วงถนนที่ปิด")
                closed.add(i)
        src = self._snap(a, "ต้นทาง")
        dst = self._snap(b, "ปลายทาง")
        net = self._net_of()
        paths = routing.candidate_paths_with_closures(net, src, dst, k, closed)
        if not paths:
            raise ModelError("NO_ROUTE", "หาเส้นทางระหว่างสองจุดนี้ไม่พบ")
        overlaps = routing.overlap_pcts(net, paths)
        return [routing.build_route(self.graph, net, p, f"r{n + 1}", overlaps[n], closed) for n, p in enumerate(paths)]


_city = None
_city_lock = threading.Lock()


def get_city() -> City:
    """โหลดครั้งเดียวต่อโปรเซส ถ้ายังไม่ได้สร้างกราฟจะ raise MAP_NOT_BUILT (และลองใหม่ครั้งหน้า)"""
    global _city
    with _city_lock:
        if _city is None:
            _city = City.load()
        return _city
