# BE5: ที่เก็บเหตุและ iTIC สด (แผน 20 นาที)

**ไฟล์:** `tn/city/incidents.py`, `tn/city/live.py`, เพิ่มใน `tn/city/routes.py` · เทส `tests/test_city_incidents.py`
**เสร็จเมื่อ:** iTIC ล่มแล้วแอปไม่พัง · **คนรอ:** BE6, BE8, FE4, UX5, HD6

## A. IncidentStore (`incidents.py`)

- `add(lonlat, text)` · `merged(itic)` · `apply_triage(id, triage)` · `routing()`
- เก็บในหน่วยความจำ มี lock ตรวจช่วงค่า มีวันหมดอายุ สถานะ `pending_triage / triaged / dismissed`
- รหัสต้องคงที่ เช่น `itic-<id จาก feed>`, `u-<สุ่ม>`
- ข้อความผู้แจ้ง: ตัดอักขระควบคุมและจำกัดความยาว ใช้ `tn.modules.ai._clean(text, cap)` ได้
- พิกัดตรวจด้วย `tn.city.geo.in_service_area(lon, lat)`
- ดูแนวทางหมดอายุได้ที่ `tn/modules/crowd.py` แต่ใช้ตรง ๆ ไม่ได้ (เก็บลงไฟล์ และต้องมี voterId)

## B. iTIC สด (`live.py`)

- `tn.modules.itic.events()` → `{events, stale, attribution, license, fetchedAt}`
- เหตุหนึ่งรายการ: `id, icon, kind_th, emoji, title, title_en, description, severity, lat, lon, startsAt, stopsAt, contributor, simFactor` เวลา ISO `+07:00`
- มี cache 60 วินาทีในตัว คืนเฉพาะเหตุที่ยังไม่หมดเวลา ล่มหลังเคยดึงได้ → ชุดเก่า + `stale: true` · ไม่เคยดึงได้ → `ModelError("UPSTREAM_ERROR")`
- ผลของ `live.py`: `{status: live|unavailable, asOf, events}` (stale ให้บอกด้วย)

**กับดัก**
- `events(bbox)` รับกว้างไม่เกิน 0.5 องศา พื้นที่บริการกว้างกว่า จะโยน `SCENARIO_INVALID` → เรียกแบบไม่ใส่ bbox แล้วกรองเอง
- timeout ในโมดูล 20 วินาที ปรับไม่ได้ และถือ lock ระหว่างดึง → ครอบ timeout เอง
- เหตุจำนวนมากเก่าเป็นเดือน และมีชนิดนอกตาราง เช่น `fire` → ติดป้ายอายุ
- `simFactor` เป็นค่าสมมติ ไม่ใช่ข้อมูลจาก feed
- HTTPS ใช้ได้กับ Python ของ `uv` บนเครื่อง BE

## C. จับเหตุเข้าถนน

- `city.segments_near([lon, lat], 60)` → `[{segmentId, name, distanceM}]` ใกล้สุดก่อน ทั้งสองทิศ
- นอกพื้นที่โยน `OUT_OF_AREA` · ไม่มีถนนในรัศมีได้รายการว่าง
- อาจจับผิดฝั่งหรือเข้าซอยข้าง ให้ใช้คำว่า "ใกล้"
- `routing()` คืนเฉพาะรหัสช่วงถนนที่**ปิดจากเหตุที่ยืนยันแล้ว** สำหรับ `city.alternatives(incidents=...)` รหัสที่ไม่รู้จักจะ error

## D. HTTP (ใน `routes.py` ที่มีอยู่)

- ใช้ `city_of(request)`, `error_response(code, message)` และเพิ่มรหัสใหม่ในตาราง `STATUS`
- ข้อเสนอรูปข้อมูล (**ตกลงกับ Head/FE/UX ก่อน**):

```text
GET  /incidents  -> {"incidents": [Incident], "itic": {"status", "asOf"}, "attribution"}
POST /incidents  {lonlat, text} -> {"incident": Incident}
Incident = {id, source: itic|user, status, lonlat, textTh, observedAt, ageS, roadName, unconfirmed, labels, triage|null}
```

- ห้าม log body (มีพิกัดและข้อความ)

## เทส

feed ล่ม · ข้อมูลผิดรูป · หมดอายุ (ฉีดฟังก์ชันดึงปลอมและเวลาเอง)

## ตรวจกับแอปจริง (หลัง HD2 รันได้)

```bash
curl -s http://127.0.0.1:8765/api/incidents | head -c 600
curl -s -X POST http://127.0.0.1:8765/api/incidents -H 'Content-Type: application/json' \
  -d '{"lonlat":[100.538285,13.76493],"text":"รถชนกัน ปิดหนึ่งเลน"}'
```

## prompt

```text
อ่าน AGENTS.md, docs/plan/plan-BE.md หัวข้อ BE5 และ backend/tools/dayof/BE5.md แล้วทำ BE5 เริ่มได้เลย
ทำทีละชิ้น A, B, C, D จบชิ้นแล้วรันเทสของชิ้นนั้นก่อนไปต่อ
```
