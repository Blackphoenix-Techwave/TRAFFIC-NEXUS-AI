# Architecture Decision Records — Domain Design

อ้างอิง: `components.md`, `domain-design-questions.md`, `inception/requirements-analysis/requirements.md`, `codekb/kiro/component-inventory.md`

## ADR-001: แยก RoutePlanner ออกจาก Navigation

- **Context:** การคำนวณเส้นทาง (Epic 2–3) ไม่มีสถานะ ส่วนการนำทาง (Epic 4) มีสถานะต่อ session มีตัวจับเวลา (watch ทุก 120 วินาที, timeout 30 วินาที) และกฎการลงคะแนน 2 ครั้ง โค้ดเดิมก็แยกเป็น `plan`/`trip`/`depart` กับ `nav`/`watch` อยู่แล้ว
- **Decision:** แยกเป็นสองส่วน Navigation เรียก RoutePlanner เมื่อต้องการเส้นทางใหม่ (DD-Q1 A)
- **Consequences:**
  - (+) ทดสอบการคำนวณเส้นทางได้โดยไม่ต้องมี session
  - (+) แบ่งงานกันทำได้
  - (−) Navigation ต้องเรียกข้ามส่วนทุกครั้งที่ reroute
- **Alternatives Rejected:** รวมเป็นส่วนเดียวชื่อ Routing ไม่เลือกเพราะส่วนจะใหญ่และถูกแก้บ่อย
- **Security/Compliance:** ตำแหน่งผู้ใช้อยู่ใน Navigation เท่านั้น ใช้ในหน่วยความจำ ไม่เก็บถาวร และไม่ log พิกัด (NFR5)

## ADR-002: LiveData เป็นส่วนเดียวที่มี adapter ต่อแหล่ง

- **Context:** มีแหล่งข้อมูลสด 5 แหล่ง แต่ละแหล่งมีใบอนุญาต TTL และวิธีล่มต่างกัน แต่ทุกค่าต้องมีป้ายสถานะ เวลาข้อมูล และ attribution ในรูปแบบเดียวกัน (FR2.9, FR11)
- **Decision:** รวมเป็นส่วนเดียวชื่อ LiveData ภายในมี adapter ต่อแหล่ง และเป็นเจ้าของ SourceStatus, TTL และ attribution (DD-Q2 A)
- **Consequences:**
  - (+) นโยบายป้าย สถานะ และ fallback อยู่ที่เดียว
  - (+) เพิ่มแหล่งใหม่ได้ด้วย adapter ใหม่
  - (−) ส่วนนี้มีหลายแหล่งที่ต้องดูแล ต้องจัดโครงสร้างภายในให้ดี
- **Alternatives Rejected:** แยกส่วนตามแหล่ง ไม่เลือกเพราะนโยบายป้ายและ fallback จะกระจายและซ้ำกัน
- **Security/Compliance:** key อยู่ใน `.env` ไม่ถูก log และไม่ถูกส่งไปเบราว์เซอร์ (NFR4) ข้อมูล TomTom ถูกลบเมื่อครบ TTL 300 วินาที

## ADR-003: LiveData เป็นเจ้าของ Incident ทุกที่มา

- **Context:** เหตุมาจาก iTIC และจากผู้ใช้ปักเอง และถูกใช้ทั้งในเส้นทาง การนำทาง และการจำลอง
- **Decision:** LiveData เป็นเจ้าของ Incident โดยแยกด้วยฟิลด์ `source` เหตุจากผู้ใช้เริ่มที่สถานะ suspected ส่วน SimulationEngine อ้างอิงเหตุผ่าน `incidentRef` (DD-Q3 A)
- **Consequences:**
  - (+) เหตุที่ผู้ใช้ปักเองจะเห็นในเส้นทางและการนำทางด้วย
  - (+) มีเจ้าของเพียงหนึ่งเดียว
  - (−) การจำลองพึ่ง LiveData แม้เหตุจะมาจากผู้ใช้
- **Alternatives Rejected:** ให้ SimulationEngine เป็นเจ้าของเหตุที่ผู้ใช้ปัก ไม่เลือกเพราะจะมีเหตุสองชนิดที่ต้องรวมกันตอนแสดงผล
- **Security/Compliance:** เหตุจากผู้ใช้เก็บเฉพาะตำแหน่งของเหตุ ไม่เก็บตำแหน่งของผู้ใช้

## ADR-004: AI เรียกเครื่องมืออ่านอย่างเดียวผ่าน EvidenceBuilder

- **Context:**
  - FR8.3 และ US5.3 ต้องการให้แชทคำนวณใหม่ตามคำถามได้
  - FR8.2 ห้ามส่งพิกัดผู้ใช้และข้อมูลดิบของ TomTom ให้ AI
  - FR8.5 ต้องตรวจว่าทุกตัวเลขในคำตอบมีหลักฐาน
  - ในตอนแรกผู้ใช้เลือกให้ AI ไม่เรียกเครื่องมือ แล้วเปลี่ยนเป็นให้เรียกได้ หลังเห็นว่าขัดกับข้อกำหนด (DD-Q4, DD-Q5)
- **Decision:**
  - AI เลือกได้เฉพาะเครื่องมือในรายการตายตัว ได้แก่ compare, sensitivity, breakeven, hour_scan, reliability และ arrive_by
  - ระบบเป็นผู้รันเครื่องมือ แล้วส่งผลผ่าน EvidenceBuilder ซึ่งตัดพิกัดผู้ใช้และข้อมูลดิบของ TomTom ออกก่อนถึง AI
  - grounding check ซ่อนคำตอบที่มีตัวเลขไม่ตรงกับหลักฐาน
- **Consequences:**
  - (+) แชทตอบคำถามเชิงคำนวณได้
  - (+) มีจุดกรองข้อมูลเพียงจุดเดียวและทดสอบได้
  - (−) AiAnalyst พึ่งพา 4 ส่วน
  - (−) เวลาตอบรวมเวลารันเครื่องมือ ซึ่งต้องอยู่ในเป้า 20 วินาที (NFR1)
- **Alternatives Rejected:** ให้ส่วนอื่นส่งข้อมูลสรุปให้ AI และไม่มี tool-loop ไม่เลือกเพราะต้องตัด FR8.3, FR8.6, US5.3 และ US5.5
- **Security/Compliance:** ข้อความจากภายนอกถูกส่งให้ AI ในฐานะข้อมูล ไม่ใช่คำสั่ง (NFR6) log ของ AI เก็บเฉพาะ id ลำดับ โมเดล และ latency (FR8.7) การ์ดสรุปที่ใช้ AI แบบ hosted รันได้เมื่อผู้ใช้ยินยอมเท่านั้น

## ADR-005: แกนจำลองเขียนใหม่และแยกเป็นส่วนเดียว

- **Context:** แพ็กเกจ `sim` และ `schema` เดิมไม่มีใน workspace และผู้ใช้ตัดสินใจให้เขียนแกนใหม่ (ตอนอนุมัติขั้น Reverse Engineering)
- **Decision:** SimulationEngine เป็นโค้ดใหม่ทั้งหมด เป็นเจ้าของ Scenario, SimulationRun, PlanResult และ Snapshot และรับข้อมูลจาก RoadNetwork และ LiveData ผ่าน interface ที่ชัดเจน
- **Consequences:**
  - (+) ทดสอบได้แบบ deterministic
  - (+) ไม่ผูกกับรูปแบบข้อมูลเดิมที่หายไป
  - (−) โมดูลเดิมที่ import `sim.shortest_path` ต้องปรับไปใช้ RoadNetwork
- **Alternatives Rejected:** สร้าง `sim` เดิมขึ้นใหม่ให้เข้ากับโมดูลเดิมทุกตัว ไม่เลือกเพราะไม่มีต้นฉบับให้ยึด
- **Security/Compliance:** มีเพดานขนาดกรอบ เพดานงานพร้อมกัน และ timeout เพื่อป้องกันการใช้ทรัพยากรเกิน (NFR3)

## ADR-006: ApiGateway รวมนโยบายข้ามทุกส่วน

- **Context:**
  - ต้องมี rate limit ต่อ IP, body limit, idempotency, ป้ายสถานะในทุก response และ log ที่ไม่มีพิกัด
  - เมื่อเปิดในวง LAN ต้องใช้ HTTPS แบบ self-signed เพราะเบราว์เซอร์อ่านตำแหน่งบน http ไม่ได้ (RF-Q4)
- **Decision:** ApiGateway เป็นทางเข้า HTTP เพียงทางเดียว และส่วนธุรกิจไม่รู้จัก HTTP
- **Consequences:**
  - (+) นโยบายด้านความปลอดภัยอยู่ที่เดียว
  - (+) ส่วนธุรกิจทดสอบได้โดยไม่ต้องมีเซิร์ฟเวอร์
  - (−) ApiGateway พึ่งพา 8 ส่วน
- **Alternatives Rejected:** ให้แต่ละส่วนเปิด endpoint ของตัวเอง ไม่เลือกเพราะนโยบายความปลอดภัยจะกระจายไปหลายที่
- **Security/Compliance:** ค่าเริ่มต้น bind 127.0.0.1 และเปิด LAN ได้ด้วยการตั้งค่าที่ชัดเจนเท่านั้น (NFR2)
