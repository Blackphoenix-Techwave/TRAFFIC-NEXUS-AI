# BE6: รวมข้อมูลเป็นหลักฐานต่อเส้น (แผน 45 นาที)

**ไฟล์:** `tn/context/**` · เทส `tests/test_context*.py`
**เสร็จเมื่อ:** ได้หลักฐานต่อเส้นภายใน 6 วินาที · **คนรอ:** HD4, HD6 (fingerprint), UX3, UX4

## A. โครงและรูปข้อมูล (ทำก่อน)

```text
ContextService(city, store, itic_fn, vision_fn, load_fn).collect(candidates)
  -> {"evidence": [Evidence], "perCandidate": {"r1": [evidenceId]}, "sources": [Source], "fingerprint": str}
Evidence = {id, kind: incident|weather|event|history|camera|report|load, textTh, observedAt, ageS, source, labels, unconfirmed}
Source   = {kind, status: ok|unavailable|stale|none_nearby, หมายเหตุ}
candidate = {id, geometry{coordinates:[[lon,lat]]}, distanceM, freeFlowS, roadNames, overlapPct, segmentIds, closedSegmentIds, steps, labels}
```

- แต่ละแหล่งเป็นฟังก์ชันแยก รับของที่ฉีดเข้ามา เพื่อเพิ่มหรือตัดทีละแหล่ง
- เพิ่มพารามิเตอร์ฉีดสำหรับอากาศและปฏิทินได้ (ค่าเริ่มต้นเป็นของจริง) จะได้เทสโดยไม่ต่อเน็ต
- แต่ละแหล่งมี timeout ของตัวเอง รวมไม่เกินราว 6 วินาที เรียกที่ช้าอยู่แล้วให้รอผลเดิม ไม่ยิงซ้ำ
- แหล่งที่ยังไม่ทำหรือ `vision_fn` ไม่มี → `unavailable`
- id คงที่ · จำกัดราว 10 ชิ้นต่อเส้น ยืนยันแล้วมาก่อน · ข้อความสั้น ตัดลิงก์และตัวเลขที่เหมือนพิกัด
- `fingerprint` ไม่รวมเวลา อายุ และภาระ จัดค่าเป็นช่วง · แหล่งล่มชั่วคราวคงข้อเท็จจริงล่าสุด
- **ห้าม** TomTom และค่าที่เติมเอง

## B. เหตุและรายงาน

- `store.merged(itic)` จาก BE5 (`itic_fn` ให้ผลของ `live.py`)
- ผูกกับเส้น: ช่วงถนนของเหตุ (`city.segments_near`) ตรงกับ `candidate["segmentIds"]`
- รายงานผู้ใช้ที่ยังไม่ยืนยัน: `unconfirmed: true`

## C. อากาศ

| เรียก | ได้ |
|---|---|
| `weather.forecast([(lat, lon)], timeout=...)` | list ของ `{time[], precipitation[], weather_code[], visibility[], wind_gusts_10m[]}` เวลา unix UTC 72 ชั่วโมง |
| `weather.assess(code, precip, vis, gust)` | `(label_th, emoji, slowdown)` |

- พิกัดเป็น **`(lat, lon)` กลับด้าน** กับโปรเจกต์ · โมดูลปัดเหลือ 1 ตำแหน่งและ cache 15 นาที
- `weather.along()` ใช้ไม่ได้ (ต้องการ `route["path"]`) → สุ่มจุดจาก `geometry` เอง
- **ห้ามส่ง `slowdown` ให้ AI**

## D. ภาระ

- `load_fn(segment_ids) -> {"user": n, "simulated": n}` จาก HD5 · แยกสองค่าในข้อความ
- ยังไม่มีของจริง: ฉีดของปลอมในเทสต์เท่านั้น ในแอปให้เป็น `unavailable`

**จุดส่งให้ Head:** จบ A–D แล้ว push ทันที

## E. ปฏิทิน

- `calendar_th.context_for_ai(now)` → `{dayType, date}` และอาจมี `holiday_th, tomorrowHoliday_th, longWeekend, events_th, calendarGap_th`
- ไม่มีวันหยุดหรือกิจกรรม → `none_nearby` ห้ามเติมเอง

## F. สถิติย้อนหลัง (**ถามกรรมการก่อนใช้**)

- `rows = otp.load()["rows"]` · `otp.cameras(rows)` → `{cameraId, name, org, lat, lon}`
- `otp.profile(rows, camera_id, date_type)["hours"]` → list ของ `{hour, days, volumePcuPerHour, speedKmh, capacityPerHour}`
- `date_type` คือ `working` / `holiday` ตรงกับ `dayType` ของปฏิทิน
- `otp.snap`, `otp.cameras_near` ใช้กับกราฟเมืองไม่ได้ → `city.segments_near([lon, lat], 60)` กรองกล้องนอกพื้นที่ก่อน
- ติดป้ายว่าเป็นข้อมูล 5–11 ก.ย. 2022 · บางชั่วโมงไม่มีข้อมูล

## เทส

ฉีด fetcher ปลอม: ช้า · ล่ม · cache เก่า · ไม่มีข้อมูล

## prompt

รอบหลัก (A–D):

```text
อ่าน AGENTS.md, docs/plan/plan-BE.md หัวข้อ BE6 และ backend/tools/dayof/BE6.md แล้วทำ BE6 เริ่มได้เลย
รอบนี้ทำชิ้น A, B, C, D ตามลำดับ จบชิ้นแล้วรันเทสก่อนไปต่อ ชิ้น E, F ให้รายงาน unavailable
```

รอบหลัง (E–F):

```text
อ่าน backend/tools/dayof/BE6.md ชิ้น E แล้วเพิ่มใน ContextService แก้เฉพาะ backend/tn/context/** และ backend/tests/test_context*.py
ชิ้น F ทำต่อเมื่อฉันยืนยันว่ากรรมการอนุญาตให้ใช้สถิติ OTP
```
