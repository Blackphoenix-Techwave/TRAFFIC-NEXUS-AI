import heapq
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tn.city import routing
from tn.city.graph import build_graph
from tn.city.routes import router
from tn.schema import ModelError

X0, Y0 = 100.50, 13.70
D = 0.001  # ~110 ม.
N = 6


# ไม่ import tn.city.core ตอนเก็บเทส: test_city_incidents ตรวจว่า core ยังไม่ถูกโหลด
def _core():
    import tn.city.core as core
    return core


@pytest.fixture(scope="module", autouse=True)
def _unload_core():
    """เทสไฟล์นี้โหลด tn.city.core จบแล้วถอนออก ไม่ให้กระทบเทสอื่นที่ตรวจว่ายังไม่ถูกโหลด"""
    yield
    import sys
    import tn.city
    sys.modules.pop("tn.city.core", None)
    tn.city.__dict__.pop("core", None)


def City(*a, **kw):
    return _core().City(*a, **kw)


City.load = lambda *a, **kw: _core().City.load(*a, **kw)


def ll(c, r):
    return [X0 + c * D, Y0 + r * D]


def grid_ways():
    """ตาราง 6x6 สองทิศ แถว 0 เป็น primary (เร็วกว่า) ที่เหลือ residential"""
    ways, wid = [], 100
    for r in range(N):
        wid += 1
        ways.append({"id": wid, "nodes": [r * 10 + c for c in range(N)], "coords": [tuple(ll(c, r)) for c in range(N)],
                     "tags": {"highway": "primary" if r == 0 else "residential", "name": f"ถนนแถว{r}"}})
    for c in range(N):
        wid += 1
        ways.append({"id": wid, "nodes": [r * 10 + c for r in range(N)], "coords": [tuple(ll(c, r)) for r in range(N)],
                     "tags": {"highway": "residential", "name": f"ถนนหลัก{c}"}})
    return ways


@pytest.fixture(scope="module")
def city():
    g = build_graph(grid_ways(), bbox=None)
    return City(g, [{"id": "p1", "name": "สยาม", "nameEn": "Siam", "kind": "place", "lonlat": ll(2, 2)}])


class FakeIndex:
    def __init__(self):
        self.calls = []

    def search(self, q, limit=8, near=None):
        self.calls.append((q, limit, near))
        return [{"id": "p1", "name": q, "nameEn": None, "kind": "place", "lonlat": ll(1, 1)}]


ROUTE_KEYS = {"id", "geometry", "distanceM", "freeFlowS", "roadNames", "overlapPct", "segmentIds",
              "closedSegmentIds", "steps", "labels"}


def code_of(fn, *a, **kw):
    with pytest.raises(ModelError) as ei:
        fn(*a, **kw)
    return ei.value.code


# ------------------------------------------------------------------ เส้นทาง
def test_alternatives_shape_and_order(city):
    routes = city.alternatives(ll(0, 0), ll(5, 5), k=4)
    assert 2 <= len(routes) <= 4
    assert [r["id"] for r in routes] == [f"r{i + 1}" for i in range(len(routes))]
    for r in routes:
        assert set(r) == ROUTE_KEYS
        assert r["closedSegmentIds"] == []
        assert r["steps"][0]["maneuver"] == "depart" and r["steps"][-1]["maneuver"] == "arrive"
        assert r["geometry"]["type"] == "LineString" and len(r["geometry"]["coordinates"]) >= 2
        assert r["geometry"]["coordinates"][0] == ll(0, 0) and r["geometry"]["coordinates"][-1] == ll(5, 5)
        assert r["distanceM"] > 0 and r["freeFlowS"] > 0
        assert r["segmentIds"] and all(isinstance(s, str) for s in r["segmentIds"])
        assert r["roadNames"] and r["labels"] == ["GENERIC_ASSUMPTION"]
        assert 0 <= r["overlapPct"] <= 70
        json.dumps(r)
    assert routes[0]["overlapPct"] == 0
    times = [r["freeFlowS"] for r in routes]
    assert times == sorted(times)
    assert routes[0]["distanceM"] > 0
    assert all(r["distanceM"] <= 1.4 * routes[0]["distanceM"] + 0.1 for r in routes)
    assert len({tuple(r["segmentIds"]) for r in routes}) == len(routes)


def test_k_limits_count(city):
    assert len(city.alternatives(ll(0, 0), ll(5, 5), k=1)) == 1
    assert len(city.alternatives(ll(0, 0), ll(5, 5), k=2)) <= 2


def test_segment_ids_chain_and_no_node_repeat(city):
    g = city.graph
    for r in city.alternatives(ll(0, 0), ll(5, 5), k=4):
        idx = [g._i(s) for s in r["segmentIds"]]
        for a, b in zip(idx, idx[1:]):
            assert g.a["to"][a] == g.a["frm"][b]
        nodes = [int(g.a["frm"][idx[0]])] + [int(g.a["to"][i]) for i in idx]
        assert len(nodes) == len(set(nodes))  # ไม่วนกลับ ไม่มีการกลับรถ


def test_astar_matches_dijkstra(city):
    net = routing.Net(city.graph)
    g = city.graph
    nn = g.node_count

    def dijkstra(src, dst):
        dist = {src: 0.0}
        heap = [(0.0, src)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == dst:
                return d
            if d > dist[u]:
                continue
            for p in range(net.start[u], net.start[u + 1]):
                v, nd = net.head[p], d + net.cost[p]
                if nd < dist.get(v, 1e18):
                    dist[v] = nd
                    heapq.heappush(heap, (nd, v))
    for src in range(0, nn, 5):
        for dst in range(1, nn, 7):
            if src == dst:
                continue
            assert routing.path_time(net, routing.astar(net, src, dst)) == pytest.approx(dijkstra(src, dst))


def test_fastest_prefers_fast_row(city):
    r1 = city.alternatives(ll(0, 0), ll(5, 0), k=1)[0]
    assert r1["roadNames"] == ["ถนนแถว0"]


def test_incidents_closed_marked_and_avoidable(city):
    base = city.alternatives(ll(0, 0), ll(5, 5), k=4)
    closed = base[0]["segmentIds"][len(base[0]["segmentIds"]) // 2]
    routes = city.alternatives(ll(0, 0), ll(5, 5), k=4, incidents=[closed])
    assert routes and len(routes) <= 4
    for r in routes:
        assert r["closedSegmentIds"] == ([closed] if closed in r["segmentIds"] else [])
    assert any(closed not in r["segmentIds"] for r in routes)
    assert [r["id"] for r in routes] == [f"r{i + 1}" for i in range(len(routes))]
    times = [r["freeFlowS"] for r in routes]
    assert times == sorted(times)


def test_incidents_all_candidates_closed_adds_avoiding_route(city):
    # ปิดช่วงที่ทุกเส้นผู้สมัครของ k=1 ใช้ แต่มีทางเลี่ยง: ต้องได้เส้นที่เลี่ยงแม้ k=1
    only = city.alternatives(ll(0, 0), ll(5, 5), k=1)[0]
    closed = only["segmentIds"][1]
    routes = city.alternatives(ll(0, 0), ll(5, 5), k=1, incidents=[closed])
    assert len(routes) == 1 and routes[0]["closedSegmentIds"] == [] and closed not in routes[0]["segmentIds"]


def test_incidents_no_way_around_keeps_routes_marked(city):
    # ปิดทุกช่วง: ไม่มีทางเลี่ยง ได้เส้นที่ผ่านพร้อมระบุช่วงปิดครบ
    routes = city.alternatives(ll(0, 0), ll(5, 5), 4, city.graph.ids())
    assert routes and all(r["closedSegmentIds"] == r["segmentIds"] for r in routes)
    # incidents ว่าง = ไม่มีช่วงปิด
    assert city.alternatives(ll(0, 0), ll(5, 5), 4, [])[0]["closedSegmentIds"] == []


def test_steps_content(city):
    r = city.alternatives(ll(0, 0), ll(5, 0), k=1)[0]
    st = r["steps"]
    assert [x["maneuver"] for x in st] == ["depart", "arrive"]
    assert st[0]["roadName"] == "ถนนแถว0" and "ถนนแถว0" in st[0]["instructionTh"]
    assert st[0]["distanceM"] == pytest.approx(r["distanceM"], abs=0.2)
    assert st[-1]["instructionTh"] == "ถึงปลายทาง"
    assert st[0]["location"] == ll(0, 0) and st[-1]["location"] == ll(5, 0)
    json.dumps(st)


def test_steps_turns(city):
    # (0,0) -> (3,0) ตามแถว 0 (ไปทางตะวันออก) แล้ว -> (3,3) ขึ้นเหนือ = เลี้ยวซ้าย
    g = city.graph
    net = routing.Net(g)
    def seg(c0, r0, c1, r1):
        for sid in g.ids():
            s = g.segment(sid)
            if g.node_lonlat(s["fromNode"]) == pytest.approx(ll(c0, r0)) and g.node_lonlat(s["toNode"]) == pytest.approx(ll(c1, r1)):
                return g._i(sid)
    path = [seg(0, 0, 1, 0), seg(1, 0, 2, 0), seg(2, 0, 2, 1), seg(2, 1, 3, 1), seg(3, 1, 3, 2)]
    steps = routing.build_steps(g, net, path)
    assert [x["maneuver"] for x in steps] == ["depart", "left", "right", "left", "arrive"]
    assert steps[1]["instructionTh"] == "เลี้ยวซ้ายเข้าถนนหลัก2"
    assert steps[2]["instructionTh"] == "เลี้ยวขวาเข้าถนนแถว1"
    assert steps[0]["distanceM"] == pytest.approx(2 * steps[1]["distanceM"], rel=0.05)
    assert routing.build_steps(g, net, []) == []


def test_steps_straight_change_of_name_and_u_turn_angles():
    assert routing._maneuver(10) == "straight" and routing._maneuver(-45) == "slight_left"
    assert routing._maneuver(90) == "right" and routing._maneuver(-170) == "sharp_left"
    assert routing._turn([[0, 0], [0, 1]], [[0, 1], [1, 1]]) == pytest.approx(90)
    assert routing._turn([[0, 0], [0, 0]], [[0, 0], [1, 1]]) is None


def test_errors(city):
    assert code_of(city.alternatives, "x", ll(5, 5)) == "BAD_POINT"
    assert code_of(city.alternatives, [1], ll(5, 5)) == "BAD_POINT"
    assert code_of(city.alternatives, [float("nan"), 13.7], ll(5, 5)) == "BAD_POINT"
    assert code_of(city.alternatives, [True, False], ll(5, 5)) == "BAD_POINT"
    assert code_of(city.alternatives, [101.5, 13.7], ll(5, 5)) == "OUT_OF_AREA"
    assert code_of(city.alternatives, [100.80, 13.90], ll(5, 5)) == "NO_ROAD_NEARBY"
    assert code_of(city.alternatives, ll(0, 0), ll(0, 0)) == "NO_ROUTE"
    for k in (0, 5, "2", None, True):
        assert code_of(city.alternatives, ll(0, 0), ll(5, 5), k) == "BAD_REQUEST"
    assert code_of(city.alternatives, ll(0, 0), ll(5, 5), 4, ["nope"]) == "UNKNOWN_SEGMENT"
    assert code_of(city.alternatives, ll(0, 0), ll(5, 5), 4, "w101.0f") == "BAD_REQUEST"
    assert code_of(city.alternatives, ll(0, 0), ll(5, 5), 4, [5]) == "UNKNOWN_SEGMENT"


def test_snap_within_500m(city):
    near = [X0 + 0.0, Y0 - 0.003]  # ~330 ม. ใต้มุมตาราง
    r = city.alternatives(near, ll(5, 5), k=1)
    assert r
    far = [X0, Y0 - 0.006]  # ~660 ม.
    assert code_of(city.alternatives, far, ll(5, 5)) == "NO_ROAD_NEARBY"


# ------------------------------------------------------------------ ช่วงถนน
def test_segment_shape(city):
    sid = city.alternatives(ll(0, 0), ll(5, 0), k=1)[0]["segmentIds"][0]
    s = city.segment(sid)
    assert set(s) == {"segmentId", "reverseId", "name", "highway", "lengthM", "lanes", "capacityVehiclesPerHour",
                      "labels", "geometry"}
    assert s["segmentId"] == sid and s["highway"] == "primary" and s["name"] == "ถนนแถว0"
    assert city.segment(s["reverseId"])["reverseId"] == sid
    assert s["lengthM"] > 0 and s["lanes"] == 2 and s["capacityVehiclesPerHour"] == 2400
    assert s["geometry"]["type"] == "LineString"
    assert code_of(city.segment, "nope") == "UNKNOWN_SEGMENT"
    assert code_of(city.segment, None) == "UNKNOWN_SEGMENT"


def test_segments_near_both_directions(city):
    res = city.segments_near([X0 + 0.5 * D, Y0], radius_m=30)
    assert res and set(res[0]) == {"segmentId", "name", "distanceM"}
    ds = [x["distanceM"] for x in res]
    assert ds == sorted(ds) and ds[-1] <= 30
    ids = {x["segmentId"] for x in res[:2]}
    assert len(ids) == 2 and city.segment(res[0]["segmentId"])["reverseId"] in ids
    assert city.segments_near([X0 + 0.5 * D, Y0 + 0.00002], 5)[0]["distanceM"] <= 5
    assert city.segments_near([100.9, 13.9], 60) == []
    assert code_of(city.segments_near, [101.5, 13.7]) == "OUT_OF_AREA"
    assert code_of(city.segments_near, "x") == "BAD_POINT"
    assert code_of(city.segments_near, ll(1, 1), 0) == "BAD_REQUEST"


# ------------------------------------------------------------------ ค้นหา / โหลด
def test_search_delegates_and_validates():
    g = build_graph(grid_ways(), bbox=None)
    idx = FakeIndex()
    c = City(g, [], search_index=idx)
    assert c.search("สยาม")[0]["name"] == "สยาม"
    assert c.search("a", limit=3, near=ll(1, 1)) and idx.calls[-1] == ("a", 3, ll(1, 1))
    assert code_of(c.search, "") == "BAD_REQUEST"
    assert code_of(c.search, "  ") == "BAD_REQUEST"
    assert code_of(c.search, 5) == "BAD_REQUEST"
    assert code_of(c.search, "a", 0) == "BAD_REQUEST"
    assert code_of(c.search, "a", 8, "x") == "BAD_POINT"
    assert code_of(c.search, "a", 8, [101.5, 13.7]) == "OUT_OF_AREA"


def test_load_and_get_city(tmp_path, monkeypatch):
    g = build_graph(grid_ways(), bbox=None)
    g.save(tmp_path)
    assert code_of(City.load, tmp_path) == "MAP_NOT_BUILT"  # ไม่มี places.json
    (tmp_path / "places.json").write_text(json.dumps([{"id": "p", "name": "x"}], ensure_ascii=False), encoding="utf-8")
    c = City.load(tmp_path)
    assert c.places[0]["id"] == "p" and len(c.alternatives(ll(0, 0), ll(5, 5))) >= 1
    assert code_of(City.load, tmp_path / "none") == "MAP_NOT_BUILT"

    core = _core()
    calls = []
    monkeypatch.setattr(core, "_city", None)
    monkeypatch.setattr(core.City, "load", classmethod(lambda cls, directory=None: calls.append(1) or c))
    from tn.city import get_city
    assert get_city() is get_city() is c and len(calls) == 1


# ------------------------------------------------------------------ HTTP
def make_client(city_obj=None):
    app = FastAPI()
    app.include_router(router, prefix="/api")
    if city_obj is not None:
        app.state.city = city_obj
    return TestClient(app)


def test_http_search_ok():
    g = build_graph(grid_ways(), bbox=None)
    cl = make_client(City(g, [], search_index=FakeIndex()))
    r = cl.post("/api/search", json={"q": "สยาม"})
    assert r.status_code == 200 and r.json()["places"][0]["name"] == "สยาม"


def test_http_search_errors():
    g = build_graph(grid_ways(), bbox=None)
    cl = make_client(City(g, [], search_index=FakeIndex()))
    for body in ({}, {"q": 5}, [], {"q": ""}, {"q": "   "}):
        r = cl.post("/api/search", json=body)
        assert r.status_code == 400 and r.json()["error"]["code"] == "BAD_REQUEST"
        assert r.json()["error"]["message"]
    r = cl.post("/api/search", content=b"{not json", headers={"content-type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "BAD_REQUEST"


def test_http_search_map_not_built(monkeypatch):
    def boom():
        raise ModelError("MAP_NOT_BUILT", "ยังไม่ได้สร้างกราฟถนน")
    import tn.city
    monkeypatch.setattr(tn.city, "get_city", boom)
    r = make_client().post("/api/search", json={"q": "x"})
    assert r.status_code == 503 and r.json() == {"error": {"code": "MAP_NOT_BUILT", "message": "ยังไม่ได้สร้างกราฟถนน"}}


def test_http_search_unexpected_error_hides_detail():
    class Bad:
        def search(self, *a, **k):
            raise RuntimeError("secret 100.5,13.7")
    r = make_client(Bad()).post("/api/search", json={"q": "x"})
    assert r.status_code == 500 and r.json()["error"]["code"] == "INTERNAL" and "secret" not in r.text


def test_incident_endpoints_still_present():
    paths = {(m, r.path) for r in router.routes for m in getattr(r, "methods", ())}
    assert ("GET", "/incidents") in paths and ("POST", "/incidents") in paths and ("POST", "/search") in paths
