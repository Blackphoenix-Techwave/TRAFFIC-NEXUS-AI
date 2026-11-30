# Units of Work — TRAFFIC NEXUS AI (MVP)

อ้างอิง: `inception/domain-design/components.md`, `inception/domain-design/decisions.md`, `inception/requirements-analysis/requirements.md`, `inception/user-stories/stories.md`, `units-generation-questions.md` (UG-Q1 ถึง UG-Q5)

## รูปแบบการ deploy (UG-Q2)

- Backend เป็น FastAPI โปรเซสเดียว ส่วนธุรกิจทุกส่วนเป็นแพ็กเกจ Python ภายใน (library)
- Frontend เป็น SPA ที่ build ด้วย Vite แล้วให้ backend เสิร์ฟ
- ทั้งระบบรันด้วยคำสั่งเดียว (team.md Deployment)

## ตาราง Unit

| Unit ID | Directory | Kind | ส่วนประกอบ (components.md) | ผู้รับผิดชอบหลัก | ขนาด |
|---|---|---|---|---|---|
| U1 | u1-walking-skeleton | service | ApiGateway, RoadNetwork, LiveData, SimulationEngine และ WebApp แบบบาง | Head | M |
| U2 | u2-api-contracts | spec | สัญญา API ร่วม (ApiGateway) | Head | S |
| U3 | u3-design-system | ui | WebApp (design tokens และคอมโพเนนต์ร่วม) | UX/UI | M |
| U4 | u4-road-network | library | RoadNetwork | Head | M |
| U5 | u5-live-data | library | LiveData | Head | L |
| U6 | u6-route-planner | library | RoutePlanner | BE | L |
| U7 | u7-navigation | library | Navigation | Head | M |
| U8 | u8-simulation-engine | library | SimulationEngine | BE | XL |
| U9 | u9-ai-analyst | library | AiAnalyst | Head | L |
| U10 | u10-camera-catalog | library | CameraCatalog | Head | S |
| U11 | u11-reporting-cli | library | Reporting, Cli | BE | M |
| U12 | u12-api-gateway | service | ApiGateway | Head | L |
| U13 | u13-webapp | ui | WebApp (หน้าจอทั้งหมด) | FE | XL |

**ภาระงานต่อคน (UG-Q3):**
- **UX/UI:** U3 และตรวจหน้าจอของ U13
- **FE:** U13
- **BE:** U6, U8, U11
- **Head:** U1, U2, U4, U5, U7, U9, U10, U12 และรีวิว PR ทุกตัว ภาระนี้หนักที่สุดในทีม ผู้ใช้รับทราบแล้ว

## รายละเอียด Unit

### U1 — u1-walking-skeleton
- **ขอบเขต:** ชิ้นบางที่ผ่านทุกชั้น ได้แก่ คำสั่งรันเดียว, FastAPI + `/health`, กราฟ OSM จากแคช, เส้นทางหนึ่งเส้น, adapter iTIC, การจำลองแผน `no_action` ในกรอบเล็ก และหน้าแผนที่ MapLibre ที่แสดงเส้นทาง เหตุ และสีคิว พร้อมป้ายสถานะ
- **ส่งมอบ:** โครงโปรเจกต์ (`pyproject.toml`, `package.json`, Makefile/docker compose, `.env.example`), โครงแพ็กเกจที่ Unit อื่นใช้ต่อ และชุดเทสต์ end-to-end ขั้นต้น
- **เงื่อนไข:** ต้องรันได้เองก่อน Unit อื่นเริ่ม Unit อื่นแทนที่ส่วนที่บางด้วยของจริง
- **Deployment:** standalone (เป็นตัวตั้งต้นของ backend โปรเซสเดียว)

### U2 — u2-api-contracts
- **ขอบเขต:** OpenAPI ของทุก endpoint, schema ร่วมของป้ายสถานะ (`StatusLabel`), attribution, ตารางรหัสข้อผิดพลาดภาษาไทยและอังกฤษ, และรูปแบบ `POST /modules/<module>/<action>`
- **ส่งมอบ:** ไฟล์สัญญาและ type ที่สร้างจากสัญญาสำหรับ FE เพื่อให้ FE ทำงานกับ mock ได้ก่อน backend เสร็จ
- **Deployment:** embedded (ใช้งานอยู่ใน repo)

### U3 — u3-design-system
- **ขอบเขต:** design tokens, shadcn/ui + Tailwind, ห่อ DataGrid, และคอมโพเนนต์ร่วม StatusBadge, RouteCard, TimeSlider, QueueLegend, AttributionBar, CameraTile และ AiAnswerCard ตาม `refined-mockups/interaction-spec.md`
- **ส่งมอบ:** ไลบรารีคอมโพเนนต์พร้อมเทสต์ Vitest และ axe
- **Deployment:** embedded ใน SPA

### U4 — u4-road-network
- **ขอบเขต:** ดึง OSM แบบหลาย mirror พร้อม fallback ไปแคช, สร้างกราฟ, ตรวจ connectivity, shortest path และตัดกราฟย่อยตามกรอบ ใช้ต่อจาก `osm`, `maps` และแก้ path ข้อมูลให้ชี้ในโปรเจกต์
- **Deployment:** embedded

### U5 — u5-live-data
- **ขอบเขต:** adapter iTIC, Open-Meteo, TomTom (TTL 300 วินาที), OTP และปฏิทินวันหยุด, เจ้าของ Incident และ SourceStatus, fallback ไป demo data, ป้ายสถานะ และ attribution ใช้ต่อจาก `itic`, `weather`, `tomtom`, `otp`, `calendar_th`, `hourprior`
- **Deployment:** embedded

### U6 — u6-route-planner
- **ขอบเขต:** เทียบเส้นทางเร็วสุดกับเลี่ยงเหตุ, แจกแจงปัจจัย (ผลรวมต้องเท่ากับเวลารวม), เวลาออก, arrive-by, what-if, OSRM ข้ามจังหวัดพร้อมการยืนยัน และลิงก์ Google Maps ใช้ต่อจาก `plan`, `trip`, `depart`
- **Deployment:** embedded

### U7 — u7-navigation
- **ขอบเขต:** session การนำทาง, คำสั่งเลี้ยว, เตือนเหตุที่ 1,000/300 ม., reroute (ห่าง > 50 ม. นาน 5 วินาที), watch mode (ทุก 120 วินาที, ยืนยัน 2 ครั้ง), คำแนะนำเปลี่ยนเส้นทาง (หมดเวลา 30 วินาที), จำลองการขับ และกรอบจำลองที่เลื่อนตาม GPS ใช้ต่อจาก `nav`, `watch`
- **Deployment:** embedded

### U8 — u8-simulation-engine
- **ขอบเขต:** scenario + validation, 5 แผน, คิว FIFO ที่ทำซ้ำได้, metrics, คะแนน, ข้อจำกัดไฟสัญญาณ, sensitivity, zone impact, เปรียบเทียบ, Time Machine/snapshot, Butterfly, หลาย replication, demand จาก OD และคิวงาน/timeout เขียนใหม่ทั้งหมด (ADR-005)
- **Deployment:** embedded

### U9 — u9-ai-analyst
- **ขอบเขต:** client OpenAI-compatible, tool-loop อ่านอย่างเดียว, EvidenceBuilder, grounding check, การ์ดสรุป/แชท, reliability stress test, background job และ log ที่ไม่มีข้อมูลผู้ใช้ ใช้ต่อจาก `ai`, `agent` (ADR-004)
- **Deployment:** embedded

### U10 — u10-camera-catalog
- **ขอบเขต:** รายการกล้อง iTIC, ค้นหาและกรอง, สถานะ live/delayed/stale, ป้ายสถานะ และ allow-list ของ URL สตรีม ใช้ต่อจาก `itic` ส่วนกล้อง
- **Deployment:** embedded

### U11 — u11-reporting-cli
- **ขอบเขต:** รายงาน HTML/MD ภาษาไทยที่พิมพ์ A4 ได้ และ CLI 9 คำสั่ง Reporting ลงทะเบียน endpoint รายงานผ่าน module registry ของ ApiGateway ส่วนคำสั่ง `serve` เรียก app factory ของ U12
- **Deployment:** embedded

### U12 — u12-api-gateway
- **ขอบเขต:** router ของทุก endpoint ตาม U2, module registry, rate limit ต่อ IP, body limit 2 MB, idempotency, bind 127.0.0.1 (เปิด LAN ได้ด้วย config) และ HTTPS self-signed, log แบบมีโครงสร้างที่ไม่มีพิกัด, health/attribution และเสิร์ฟ SPA
- **Deployment:** standalone (backend โปรเซสเดียว)

### U13 — u13-webapp
- **ขอบเขต:** หน้าจอทั้งหมดใน `refined-mockups/mockups.md` (M1–M8) ได้แก่ แผนที่ 2D/3D, เทียบเส้นทาง, นำทาง (มีขนาดกลาง 640–1023px), กล้อง, แชท AI, ศูนย์วิเคราะห์เหตุ (≥ 640px), ความยินยอม, เสียงเตือน และ fallback เมื่ออ่าน GPS ไม่ได้
- **Deployment:** embedded (SPA ที่ U12 เสิร์ฟ)
