# สัญญา API (ล็อกใน 20 นาทีแรก แก้ได้เมื่อบอกทีม)

พิกัดเป็น `[lon, lat]` พื้นที่บริการกรุงเทพฯ `[100.32, 13.49, 100.94, 13.96]`

## Core flow
```
ผู้ใช้ขอเดินทาง B → C
→ หาเส้นทางผู้สมัครไม่เกิน 4 เส้น
→ รวมข้อมูลของแต่ละเส้น (เหตุ, อากาศ, กิจกรรม, สถิติย้อนหลัง, กล้อง, ภาระจากผู้ใช้ของเรา)
→ มีนโยบายของเส้นทางช่วงนี้ที่ยังใช้ได้: จัดเส้นทันทีตามสัดส่วนของ AI
  ไม่มี: AI กำหนดตัวคูณเวลา สัดส่วนการกระจาย และเหตุผล
→ ตัวคำนวณตรวจกรอบ จัดเส้น และบันทึกภาระ
→ ข้อมูลหรือภาระเปลี่ยน: AI ตัดสินใหม่ และเสนอเส้นใหม่ให้ผู้ได้รับผล
```
AI ใช้ไม่ได้: ให้เส้นเร็วสุด ระบุ `distributed: false` และบอกผู้ใช้ ห้ามแต่งสัดส่วนแทน

## ใครตัดสิน
| AI | ตัวคำนวณ |
|---|---|
| `delayFactor` 1.0–3.0, `share` (จำนวนเต็ม รวม 100), เหตุผล, หลักฐานที่ใช้ | เส้นผู้สมัคร, เวลาเดินทาง, การจัดเส้น, บัญชีภาระ, กรอบ |

กรอบที่บังคับ (รายงานทุกการปรับ):
- เส้นที่ช้ากว่าเส้นดีสุดเกิน 25% ได้สัดส่วน 0
- เส้นที่มีถนนปิดจากเหตุที่ยืนยันแล้วได้ 0
- รายงานจากผู้ใช้ที่ยังไม่ยืนยันอย่างเดียว ใช้ตั้งตัวคูณเกิน 1.5 ไม่ได้
- ตัดแล้วปรับสัดส่วนให้รวม 100

## HTTP (นำหน้าด้วย `/api`)
| Endpoint | เข้า | ออก |
|---|---|---|
| `GET /config` | — | สถานะ AI, พื้นที่บริการ, attribution |
| `POST /search` | `{q}` | `{places}` |
| `POST /trips` | `{from, to}` | `{jobId}` หรือ `{trip}` |
| `GET /trips/{id}` | — | `{trip, policy}` |
| `POST /trips/{id}/accept-suggestion` · `dismiss-suggestion` · `arrive` · `cancel` | — | `{trip}` |
| `GET /jobs/{id}` | — | `{status, kind, trace, mode, tripId, policyId, error?}` |
| `GET /incidents`, `POST /incidents` `{lonlat, text}` | | เหตุ และการคัดกรองโดย AI |
| `GET /distribution` | เจ้าหน้าที่ | สัดส่วนเทียบกับที่จัดจริง จำนวนผู้ใช้ หลักฐาน สถานะแหล่งข้อมูล |
| `POST /distribution/enabled` | `{enabled}` | หยุดหรือเปิดการกระจาย |
| `POST /distribution/corridors/{id}/refresh` | — | `{jobId}` |
| `POST /testload` | `{from, to, count 1–100}` | สร้างคำขอทดสอบผ่านเส้นทางจริง ติดป้าย `SIMULATED` |
| `DELETE /testload` | — | `{removed}` |

## รูปแบบข้อมูล
```
Evidence  = {id, kind: incident|weather|event|history|camera|report|load, textTh, observedAt, ageS, source, labels, unconfirmed}
Candidate = {id: r1..r4, geometry, distanceM, freeFlowS, roadNames, overlapPct, evidenceIds, activeTrips}
Policy    = {id, corridorId, createdAt, validUntil, by: "ai", candidates (+ delayFactor, estimatedS, share, appliedShare, reasonTh),
             summaryTh, adjustments, evidence, sources: [{kind, status: ok|unavailable|stale|none_nearby}], trigger}
Trip      = {id, source: user|simulated, status: active|arrived|cancelled|expired, distributed, policyId, route, reasonTh,
             labels, createdAt, expiresAt, suggestion}
```

## รายละเอียดที่ล็อกใน HD1 (รวบรวมจากแผนรายคน)
```
Place     = {id, name, nameEn, kind: road|district|place, lonlat}                       # BE3
Route     = {id: r1..r4, geometry, distanceM, freeFlowS, roadNames, overlapPct, segmentIds, steps}  # BE4
Job       = {status: queued|running|done|failed, kind: decide|refresh|testload, trace: [{step, status, atS}],
             mode, tripId, policyId, error?}
Suggestion= {policyId, route, reasonTh, savedS (ลบหรือ null ได้), createdAt}             # HD6
Config    = {ai: {configured, model}, serviceArea: [minLon, minLat, maxLon, maxLat], attribution: [...],
             distributionEnabled, operatorPinRequired}
```
- ข้อผิดพลาดทุก endpoint: `{"error": {"code", "message"}}` โดย `message` เป็นภาษาไทย
- รหัสที่หน้าเว็บต้องรองรับ: `BAD_REQUEST` (400), `OUT_OF_AREA` (400), `NOT_FOUND` (404), `STALE` (409),
  `RATE_LIMITED` (429), `PIN_REQUIRED` / `PIN_INVALID` (401), `AI_UNAVAILABLE` (503), `INTERNAL` (500)
- คำขอที่มีพิกัดใช้ POST เท่านั้น (ไม่ให้พิกัดไปอยู่ใน URL หรือ log)
- endpoint ของเจ้าหน้าที่ (`/distribution*`, `/testload`) รับ PIN ทาง header `x-operator-pin` เมื่อ `operatorPinRequired`
- `trace[].step` ตามลำดับ: `context` (รวมข้อมูล) → `ai` (ถาม AI) → `bounds` (บังคับกรอบ) → `assign` (จัดเส้น)

## Interface ภายใน backend (ใช้ทำงานคู่ขนาน)
```python
City.search(q, limit=8, near=None) -> list[Place]                                  # BE3
City.alternatives(from_lonlat, to_lonlat, k=4, incidents=None) -> list[Route]      # BE4: เร็วสุดก่อน มีรหัสช่วงถนน
IncidentStore.add(lonlat, text) / merged(itic) / apply_triage(id, triage)          # BE5
ContextService(...).collect(candidates)                                            # BE6
    -> {"evidence": [Evidence], "perCandidate": {id: [evidenceId]}, "sources": [...], "fingerprint": str}
load_fn(segment_ids) -> {"user": int, "simulated": int}                            # HD5 ส่งให้ BE6
model(messages, timeout_s) -> str                                                  # HD3 ส่งให้ HD4 และ BE8
```

## กติกาข้อมูล
- ห้ามส่งพิกัดให้ AI และห้าม log พิกัด ไม่เก็บบัญชีหรือรหัสอุปกรณ์ การเดินทางหมดอายุเอง
- หน้าเจ้าหน้าที่เห็นเฉพาะเส้นผู้สมัครและจำนวน ไม่เห็นตำแหน่งรายคน
- **ห้ามส่งข้อมูล TomTom ให้ AI** (เงื่อนไขสัญญาอนุญาตตามที่โมดูลเดิมระบุ)
- แหล่งที่ไม่มีข้อมูลต้องขึ้นว่าไม่มี ห้ามเติมค่าเอง
- กล้อง: ใช้เฉพาะผลที่อายุไม่เกิน 10 นาที เก็บเฉพาะจำนวนรถ ไม่เก็บภาพ กล้อง iTIC ต้องมีสิทธิ์ประมวลผลภาพและสตรีมต้องสด
- วิดีโอใน `data/video` ถ่ายที่ชิคาโก ใช้ทดสอบเท่านั้น
- คำขอทดสอบไม่เรียกโมเดลรายคำขอ และต้องติดป้าย `SIMULATED` ทุกที่
