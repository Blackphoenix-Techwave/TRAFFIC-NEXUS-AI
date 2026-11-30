# ข้อตัดสินใจและจุดต่อของ BE

เอกสาร spec ที่เตรียมก่อนวันแข่ง (ช่วยร่างด้วย Claude Code) โค้ดทั้งหมดตั้งแต่ BE1 เขียนในวันแข่งด้วย Kiro
ถ้าการ์ดขัดกับหัวข้อ 3.1 ยึดหัวข้อ 3.1 · ถ้าขัดกับ `docs/contract/API.md` ยึดสัญญา แล้วบอก Head

## 3. จุดต่อและข้อตัดสินใจ

### 3.1 ข้อตัดสินใจ (pluem เคาะ 29 พ.ย.)

| # | เรื่อง | ตกลง |
|---|---|---|
| A1 | `routing()` ปิดถนนจากเหตุไหน | เฉพาะ iTIC `icon = roadclosed` ที่ `startsAt` ไม่เกิน 7 วัน ยังไม่ถึง `stopsAt` และไม่ถูก `dismissed` · ปิดช่วงถนนใกล้สุดภายใน 30 ม. ทั้ง 2 ทิศ (`segments_near(lonlat, 30)[0]` และ `reverseId` จาก `city.segment`) · ใช้ feed ล่าสุดที่เข้า `merged()` · รายงานผู้ใช้ปิดถนนไม่ได้ · `IncidentStore` รับ `city` เพิ่มแบบ keyword |
| A2 | เหตุ iTIC เริ่มเกิน 7 วัน | 6B ไม่ใส่ในหลักฐาน (AI ไม่เห็น) แต่ยังอยู่ใน `GET /incidents` |
| A3 | AI คัดกรองเหตุไหน | เฉพาะรายงานผู้ใช้ |
| A4 | อายุรายงานผู้ใช้ | 1 ชม. คงที่ |
| A5 | `tn/triage.py` | ต้องมี `router = APIRouter()` แม้ยังว่าง · ส่วน POST อยู่ใน `routes.py` |
| A10 | อากาศ | สุ่มจุดต้น กลาง ปลายเส้น พยากรณ์ล่วงหน้า 1 ชม. |
| A10 | AI คัดกรอง | `timeout_s = 20` ซ่อมคำตอบ 1 ครั้ง |
| A10 | ค่า `type` | `accident roadclosed diversion flood construction brokendown checkpoint jam event warning information other` |

### 3.2 ข้อเสนอฝั่ง BE ที่รอ Head ยืนยัน (ทำตามนี้จนกว่า Head จะเปลี่ยน)

| # | เรื่อง | ข้อเสนอ |
|---|---|---|
| B1 | ของที่แอปส่งให้ router | `app.state.city`, `app.state.store`, `app.state.model` · `store` ตัวเดียวกับที่ `ContextService` ใช้ · ไม่ตั้งก็สร้างของจริงเอง |
| B2 | `POST /incidents` | ตอบทันทีด้วย `pending_triage` แล้วคัดกรองเบื้องหลัง |
| B3 | ใครเรียก `routing()` | ฝั่ง Head เรียกหลัง `merged()` แล้วส่งเข้า `alternatives(incidents=...)` |
| B4 | รูป Incident | ตามการ์ด BE5 เพิ่ม `kind` (iTIC = `icon`, รายงานผู้ใช้ = `triage.type` หรือ `null`) · FE4 แปลงให้เข้ากับหน้าเว็บ |
| B5 | เหตุ `dismissed` | อยู่ใน `GET` หน้าเว็บซ่อนเอง |

### 3.3 รูปข้อมูล

★ = รูปที่กำหนดเพิ่มจากการ์ด

```text
Incident = {id, source: itic|user, status, kind, lonlat, textTh, observedAt, ageS,
            roadName, unconfirmed, labels, triage|null}
status   = pending_triage | triaged | dismissed
เหตุจาก iTIC เริ่มที่ pending_triage, unconfirmed = false · รายงานผู้ใช้ unconfirmed = true เสมอ
เหตุ dismissed ยังอยู่ในผลของ merged() ผู้ใช้ผลต้องกรองเอง
confidence ของ triage = 0 ถึง 1 · Source = {kind, status, note}
★ observedAt = ข้อความ ISO 8601 +07:00 · ageS = จำนวนเต็มวินาที · labels = list[str]

IncidentStore.add(lonlat, text)         ★ -> Incident
IncidentStore.merged(itic)              ★ -> list[Incident]    (itic = ผลของ live)
IncidentStore.apply_triage(id, triage)  ★ -> Incident
IncidentStore.routing()                    -> list[segmentId]

★ live.fetch() -> {"status": "live"|"unavailable", "asOf", "stale": bool, "events": [...], "attribution"}
  itic_fn ของ BE6 = live.fetch

model(messages, timeout_s) -> str                    (ของ Head, HD3)
★ triage.classify(text, model, timeout_s) -> dict | None   (None = คง pending_triage)
  dict = {relevant, type, lanesClosed, durationMin, severity, confidence, reasonTh}

ContextService(city, store, itic_fn, vision_fn, load_fn).collect(candidates)
  -> {"evidence": [Evidence], "perCandidate": {"r1": [id]}, "sources": [Source], "fingerprint": str}
load_fn(segment_ids) -> {"user": n, "simulated": n}  (ของ Head, HD5)
```
