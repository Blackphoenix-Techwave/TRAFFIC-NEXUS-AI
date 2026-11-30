# BE2: กราฟถนนกรุงเทพฯ (30 นาที)

**ไฟล์:** `tn/city/__init__.py`, `tn/city/graph.py`, `tn/city/geo.py`, `tools/build_city.py` · เทส `tests/test_city_graph.py`
**เสร็จเมื่อ:** โหลดกราฟได้ จดจำนวนช่วงถนนและเวลา · **คนรอ:** BE3, BE4, BE5

## ต้องทำ
- อ่าน `data/city/download/thailand-latest.osm.pbf` ด้วย `osmium` ตัดเฉพาะ bbox `[100.32, 13.49, 100.94, 13.96]` (west, south, east, north)
- เฉพาะถนนรถวิ่งได้ ไม่รวม `service` · เคารพ oneway, วงเวียน, access · ตัดช่วงที่ทางแยก
- เก็บเฉพาะส่วนที่เชื่อมถึงกันใหญ่สุด
- ความเร็วจาก `maxspeed` หรือชนิดถนน · เลนและความจุจากชนิดถนน ติดป้าย `GENERIC_ASSUMPTION`
- ทุกช่วงถนนมีทิศ มีรหัสข้อความที่คงที่เมื่อสร้างซ้ำ และรู้ว่าช่วงทิศตรงข้ามคือช่วงไหน
- หาช่วงถนนใกล้จุดได้เร็ว (มีดัชนีเชิงพื้นที่)
- บันทึกลง `data/city/graph/` แบบกระชับ (ห้าม commit) พร้อม `places.json`: `{id, name, nameEn, aliases, kind, lonlat}` ของถนน เขต แขวง ย่าน สถานที่ สถานี สนามบิน
- `geo.py`: พิกัดเป็น `[lon, lat]` เสมอ · `in_service_area(lon, lat) -> bool` · ระยะทางใช้ `tn.modules.maps.haversine_m`
- ข้อผิดพลาดใช้ `tn.schema.ModelError(code, ข้อความไทย)` ไม่มีกราฟใช้รหัส `MAP_NOT_BUILT`

## กับดัก
- `tn.modules.maps.from_geojson` ตรวจ id ซ้ำแบบ O(n²) ใช้ทั้งเมืองไม่ได้ เขียนตัวสร้างเอง
- สร้างกราฟใช้ RAM หลาย GB ได้ ปิดโปรแกรมที่ไม่ใช้

## เทส
กราฟเล็กที่สร้างในเทส: oneway, ตัดที่ทางแยก, ส่วนที่ไม่เชื่อมถูกตัด, บันทึกแล้วโหลดได้ค่าเดิม
