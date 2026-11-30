# BE4: หาเส้นทางและเส้นผู้สมัคร (40 นาที)

**ไฟล์:** `tn/city/routing.py`, `tn/city/core.py`, `tn/city/routes.py` · เทส `tests/test_city_routing.py`
**ต้องรอ:** BE2 · **เสร็จเมื่อ:** เส้นผู้สมัครตอบภายใน 3 วินาที · **คนรอ:** BE5, BE6, FE3

## interface (core.py)
```text
City(graph, places) · City.load(directory=None) · get_city()  (โหลดครั้งเดียว) · from tn.city import City, get_city
City.search(q, limit=8, near=None)                      ใช้ SearchIndex ของ BE3
City.alternatives(from_lonlat, to_lonlat, k=4, incidents=None) -> list[Route]   เร็วสุดก่อน
City.segment(segment_id) -> {segmentId, reverseId, name, highway, lengthM, lanes, capacityVehiclesPerHour, labels, geometry}
City.segments_near(lonlat, radius_m=60) -> [{segmentId, name, distanceM}]       ทั้งสองทิศ ใกล้สุดก่อน
Route = {id: r1.., geometry (GeoJSON LineString), distanceM, freeFlowS, roadNames, overlapPct,
         segmentIds, closedSegmentIds, steps, labels}
```

## ต้องทำ
- A* บนกราฟ (ใช้ landmark ช่วยได้) พร้อมคำสั่งเลี้ยวภาษาไทยใน `steps`
- เส้นต่าง: เพิ่มโทษช่วงที่ใช้แล้วหาใหม่ · ตัดเส้นซ้อนเกิน 70% หรืออ้อมเกิน 1.4 เท่า · ห้ามเพิ่มการกลับรถแปลก ๆ
- `incidents` = รหัสช่วงถนนที่ปิด เส้นที่ผ่านให้ระบุใน `closedSegmentIds` ถ้าทุกเส้นผ่าน ต้องมีทางเลือกที่เลี่ยง (ถ้ามี) · รหัสไม่รู้จัก = `UNKNOWN_SEGMENT`
- จุดต้นทางปลายทางจับถนนใกล้สุดภายใน 500 ม.
- รหัสข้อผิดพลาด: `BAD_POINT`, `OUT_OF_AREA`, `NO_ROAD_NEARBY`, `NO_ROUTE`, `BAD_REQUEST`, `UNKNOWN_SEGMENT`, `MAP_NOT_BUILT`

## HTTP (routes.py)
- `router` · `POST /search {q}` → `{places}` · `city_of(request)` ใช้ `app.state.city` ถ้าไม่มีใช้ `get_city()`
- `error_response(code, message)` รูป `{"error": {"code", "message"}}` · ตาราง `STATUS`: BAD_POINT, BAD_REQUEST, OUT_OF_AREA = 400 · NO_ROAD_NEARBY, NO_ROUTE, UNKNOWN_SEGMENT = 404 · MAP_NOT_BUILT = 503
- ห้าม log body

## ตรวจ
สุ่ม 20 คู่ จดเวลาและจำนวนเส้น · ข้อจำกัด: ไม่มีข้อมูลห้ามเลี้ยว บางคู่มีเส้นเดียว
