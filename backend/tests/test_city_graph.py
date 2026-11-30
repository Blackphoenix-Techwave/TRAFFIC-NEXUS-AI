import pytest

from tn.city import in_service_area
from tn.city.graph import CityGraph, build_graph
from tn.schema import ModelError

X0, Y0 = 100.50, 13.70
D = 0.001  # ~110 ม.


def way(wid, pts, **tags):
    """pts: [(nodeId, dx, dy)]"""
    tags.setdefault("highway", "residential")
    return {"id": wid, "nodes": [p[0] for p in pts], "coords": [(X0 + p[1] * D, Y0 + p[2] * D) for p in pts], "tags": tags}


def small():
    return [
        # ถนนสองทิศ แนวนอน 1-2-3 ตัดที่โหนด 2
        way(10, [(1, 0, 0), (2, 1, 0), (3, 2, 0)], name="ถนนหลัก"),
        # ถนนทางเดียวจาก 2 ขึ้นไป 4 แล้ววนกลับ 5 -> 3 (สร้างวงให้เชื่อมแบบสองทาง)
        way(11, [(2, 1, 0), (4, 1, 1), (5, 2, 1), (3, 2, 0)], oneway="yes", name="ถนนทางเดียว"),
        # ส่วนที่ไม่เชื่อมกับอะไร
        way(12, [(20, 10, 10), (21, 11, 10)], name="เกาะ"),
        # service ต้องไม่ถูกนับ
        way(13, [(1, 0, 0), (30, 0, -1)], highway="service"),
        # ห้ามรถ
        way(14, [(3, 2, 0), (31, 3, 0)], motor_vehicle="no"),
    ]


def test_service_area():
    assert in_service_area(100.5, 13.7)
    assert not in_service_area(101.5, 13.7)
    assert not in_service_area(100.5, 14.5)


def test_oneway_split_and_reverse():
    g = build_graph(small(), bbox=None)
    ids = set(g.ids())
    # ทาง 10 ถูกตัดที่โหนด 2 เป็น 2 ช่วง สองทิศ
    assert {"w10.0f", "w10.0r", "w10.1f", "w10.1r"} <= ids
    # ทาง 11 ตัดที่ 2 และ 3 เป็นทางเดียว มีเฉพาะ f
    assert "w11.0f" in ids and "w11.0r" not in ids
    assert g.segment("w11.0f")["reverseId"] is None
    s = g.segment("w10.0f")
    assert s["reverseId"] == "w10.0r"
    assert g.segment("w10.0r")["reverseId"] == "w10.0f"
    assert s["labels"] == ["GENERIC_ASSUMPTION"]
    assert s["name"] == "ถนนหลัก" and s["lengthM"] > 90
    # ทิศ: f ของ w10.0 ออกจากโหนด 1 ไปโหนด 2
    assert g.node_lonlat(s["fromNode"]) == pytest.approx([X0, Y0])
    assert g.node_lonlat(s["toNode"]) == pytest.approx([X0 + D, Y0])


def test_unconnected_and_excluded_dropped():
    g = build_graph(small(), bbox=None)
    ways = {g.segment(i)["wayId"] for i in g.ids()}
    assert ways == {10, 11}  # 12 ไม่เชื่อม, 13 service, 14 ห้ามรถ


def test_one_way_dead_end_is_dropped():
    # ถนนทางเดียวออกจากโหนด 3 ไปปลายตัน เข้าแล้วออกไม่ได้ ต้องไม่อยู่ในส่วนที่เชื่อมถึงกัน
    ws = small() + [way(15, [(3, 2, 0), (40, 3, -1)], oneway="yes")]
    g = build_graph(ws, bbox=None)
    assert 15 not in {g.segment(i)["wayId"] for i in g.ids()}


def test_roundabout_is_oneway():
    ring = [(50, 0, 0), (51, 1, 0), (52, 1, 1), (53, 0, 1), (50, 0, 0)]
    g = build_graph([way(20, ring, junction="roundabout", highway="primary")], bbox=None)
    assert g.segment_count and all(g.segment(i)["reverseId"] is None for i in g.ids())


def test_bbox_clip():
    ws = [way(10, [(1, 0, 0), (2, 1, 0), (3, 2, 0)]), way(11, [(3, 2, 0), (4, 3, 0), (1, 0, 0)])]
    inside = (X0 - D, Y0 - D, X0 + 2.5 * D, Y0 + D)
    g = build_graph(ws, bbox=inside)
    assert g.segment_count > 0
    for sid in g.ids():
        for lon, lat in g.segment(sid)["geometry"]:
            assert inside[0] <= lon <= inside[2]


def test_speed_and_defaults():
    g = build_graph([way(10, [(1, 0, 0), (2, 1, 0)], maxspeed="40"), way(11, [(2, 1, 0), (3, 2, 0)], highway="primary")], bbox=None)
    assert g.segment("w10.0f")["speedKmh"] == 40
    p = g.segment("w11.0f")
    assert p["speedKmh"] == 60 and p["lanes"] == 2 and p["capacityVph"] == 2400
    assert p["freeFlowS"] == pytest.approx(p["lengthM"] / (60 / 3.6))


def test_nearby_segments():
    g = build_graph(small(), bbox=None)
    near = g.segments_near([X0 + 0.5 * D, Y0 + 0.0002], 30)
    assert set(near[:2]) == {"w10.0f", "w10.0r"}
    assert g.segments_near([X0 + 0.5 * D, Y0 + 5 * D], 30) == []
    hit = dict(g.nearest_segments([X0 + 0.5 * D, Y0 + 0.0002], 30))
    assert hit["w10.0f"] == pytest.approx(22, abs=3)


def test_stable_ids_when_rebuilt():
    assert build_graph(small(), bbox=None).ids() == build_graph(list(reversed(small())), bbox=None).ids()


def test_save_and_load_same(tmp_path):
    g = build_graph(small(), bbox=None)
    g.save(tmp_path)
    h = CityGraph.load(tmp_path)
    assert h.ids() == g.ids()
    assert h.node_count == g.node_count
    for i in g.ids():
        assert h.segment(i) == g.segment(i)
    assert h.segments_near([X0 + 0.5 * D, Y0], 30) == g.segments_near([X0 + 0.5 * D, Y0], 30)


def test_not_built(tmp_path):
    with pytest.raises(ModelError) as e:
        CityGraph.load(tmp_path / "none")
    assert e.value.code == "MAP_NOT_BUILT"
