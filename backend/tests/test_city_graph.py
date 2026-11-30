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


# ---------------------------------------------------------------- ข้อมูลปกครอง (tools/build_city.py)

def _sq(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]


def _admin_fixture():
    def rel(level, name, outer=(), sub=(), iso="", label=None):
        return {"level": level, "name": name, "nameEn": "", "iso": iso, "sub": list(sub), "outer": list(outer),
                "centre": {"label": label} if label else {}}
    rels = {
        1: rel("4", "จังหวัดก", [11], [2], "TH-12"),
        2: rel("6", "อำเภอลิงก์", [], [], label=102),                    # โยงด้วย subarea มีจุดป้าย
        3: rel("6", "อำเภอในพื้นที่", [13]),                              # ไม่ลิงก์ ไม่มีป้าย ใช้เส้นขอบ
        4: rel("8", "ตำบลนอกจังหวัด", [14]),                              # ไม่ลิงก์ และอยู่นอกจังหวัด
        5: rel("6", "อำเภอไม่มีอะไร"),                                    # ไม่มีทั้งจุดและเส้นขอบ และไม่ลิงก์
        6: rel("4", "จังหวัดนอกชุด", [15], [], "TH-99"),
    }
    xy = {102: (100.2, 13.2)}
    geom = {11: _sq(100.0, 13.0, 101.0, 14.0), 13: _sq(100.4, 13.4, 100.6, 13.6),
            14: _sq(105.0, 5.0, 105.2, 5.2), 15: _sq(99.0, 12.0, 99.5, 12.5)}
    return rels, xy, geom


def test_admin_province_subareas_and_containment():
    from tools.build_city import admin_places
    rels, xy, geom = _admin_fixture()
    out, st = admin_places(rels, xy, geom, ["TH-12"])
    got = {p["name"]: p for p in out}
    assert set(got) == {"จังหวัดก", "อำเภอลิงก์", "อำเภอในพื้นที่"}
    assert got["อำเภอลิงก์"]["lonlat"] == [100.2, 13.2]
    lon, lat = got["อำเภอในพื้นที่"]["lonlat"]
    assert 100.4 <= lon <= 100.6 and 13.4 <= lat <= 13.6  # จุดจากเส้นขอบอยู่ในอำเภอ
    assert st["notInRegion"] == 1 and st["missingProvince"] == 0


def test_admin_reports_missing_province():
    from tools.build_city import admin_places
    rels, xy, geom = _admin_fixture()
    _, st = admin_places(rels, xy, geom, ["TH-12", "TH-77"])
    assert st["missingProvince"] == 1


def test_assemble_rings_and_interior_point():
    from tools.build_city import assemble_rings, interior_point, point_in_rings
    # สี่เหลี่ยมแบ่งเป็น 3 เส้น เรียงสลับทิศ
    ways = [[(0, 0), (2, 0)], [(2, 2), (2, 0)], [(2, 2), (0, 2), (0, 0)]]
    rings = assemble_rings(ways)
    assert len(rings) == 1 and rings[0][0] == rings[0][-1]
    assert point_in_rings((1, 1), rings) and not point_in_rings((3, 1), rings)
    # รูปตัว L ที่จุดกึ่งกลางกรอบตกนอกพื้นที่ ต้องได้จุดข้างในอยู่ดี
    ell = [[(0, 0), (4, 0), (4, 1), (1, 1), (1, 4), (0, 4), (0, 0)]]
    ip = interior_point(assemble_rings(ell))
    assert point_in_rings(ip, assemble_rings(ell))


def test_admin_merge_drops_same_name_nearby_only():
    from tools.build_city import merge_admin
    admin = [{"id": "r1", "name": "แขวงบางรัก", "nameEn": None, "aliases": [], "kind": "subdistrict", "lonlat": [100.5, 13.7]}]
    near = {"id": "n1", "name": "บางรัก", "nameEn": None, "aliases": [], "kind": "subdistrict", "lonlat": [100.501, 13.701]}
    far = dict(near, id="n2", lonlat=[100.9, 13.9])
    other = dict(near, id="n3", kind="area")
    ids = {p["id"] for p in merge_admin([near, far, other], admin)}
    assert ids == {"r1", "n2", "n3"}


def test_admin_kind_by_prefix_and_level():
    from tools.build_city import _admin_kind
    assert _admin_kind("6", "อำเภอข") == "district" and _admin_kind("6", "เขตบางรัก") == "district"
    assert _admin_kind("8", "ตำบลค") == "subdistrict" and _admin_kind("9", "แขวงง") == "subdistrict"
    assert _admin_kind("8", "ท้ายดง") == "subdistrict"      # ไม่มีคำนำหน้า แต่ระดับ 8 ภาษาไทย
    assert _admin_kind("8", "ສີມມະໂນ") is None              # ไม่ใช่อักษรไทย
    assert _admin_kind("6", "วัฒนา") == "district"           # ระดับ 6 อักษรไทยไม่มีคำนำหน้า
    assert _admin_kind("6", "ເມືອງບໍ່ແຕນ") is None


def _thai_fixture():
    nm = lambda th, en: {"th": th, "en": en}
    provinces = [{"id": 1, "name": nm("ก", "Ko")}]
    districts = [{"id": 11, "province_id": 1, "name": nm("ข", "Kho"), "prefix": nm("อำเภอ", "Amphoe")},
                 {"id": 12, "province_id": 1, "name": nm("ไม่มีที่ไหน", "Nowhere"), "prefix": nm("อำเภอ", "Amphoe")}]
    sub = lambda i, d, name, lat, lon: {"id": i, "district_id": d, "name": nm(name, name), "prefix": nm("ตำบล", "Tambon"),
                                        "lat": lat, "long": lon}
    subs = [sub(1101, 11, "ค", 13.0, 100.0), sub(1102, 11, "ค", 13.5, 100.5),  # ชื่อซ้ำในอำเภอเดียวกัน
            sub(1103, 11, "ง", None, None),                                  # ไม่มีพิกัดในชุดข้อมูล แต่ OSM มี
            sub(1104, 11, "จ", None, None),                                  # ไม่มีพิกัดจากที่ไหนเลย
            sub(1201, 12, "ฉ", None, None)]
    osm = [{"id": "r1", "name": "ตำบลค", "kind": "subdistrict", "lonlat": [100.01, 13.01]},
           {"id": "r2", "name": "ตำบลง", "kind": "subdistrict", "lonlat": [100.2, 13.2]},
           {"id": "r3", "name": "อำเภอข", "kind": "district", "lonlat": [100.1, 13.1]},
           {"id": "r4", "name": "จังหวัดก", "kind": "province", "lonlat": [100.3, 13.3]},
           {"id": "r5", "name": "ตำบลนอกชุดข้อมูล", "kind": "subdistrict", "lonlat": [100.4, 13.4]}]
    return provinces, districts, subs, osm


def test_thai_admin_uses_dataset_list_and_never_guesses():
    from tools.build_city import thai_admin_places
    out, st = thai_admin_places(*_thai_fixture())
    got = {p["id"]: p for p in out}
    assert got["th-p1"]["name"] == "จังหวัดก" and got["th-p1"]["lonlat"] == [100.3, 13.3]
    assert got["th-d11"]["lonlat"] == [100.1, 13.1] and got["th-d11"]["nameEn"] == "Amphoe Kho"
    assert got["th-s1101"]["lonlat"] == [100.01, 13.01]       # จับคู่กับ OSM ที่ใกล้สุด
    assert got["th-s1102"]["lonlat"] == [100.5, 13.5]         # คู่ OSM ถูกใช้แล้ว ใช้พิกัดของชุดข้อมูล
    assert got["th-s1103"]["lonlat"] == [100.2, 13.2]         # ไม่มี lat/long ใช้ OSM ที่ชื่อตรงในอำเภอเดียวกัน
    assert "th-s1104" not in got and "th-s1201" not in got    # ไม่มีพิกัดจากที่ไหนเลย ข้าม
    assert "th-d12" not in got                                # อำเภอที่ไม่มีตำบลมีพิกัดและไม่มี OSM ก็ข้าม
    assert st["noPoint"] == 3 and st["osmUnmatched"] == 1
    assert got["th-s1101"]["aliases"] == ["ค"]
    assert len({p["id"] for p in out}) == len(out)
