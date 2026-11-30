# Contract Summary — TRAFFIC NEXUS AI (MVP)

อ้างอิง: `inception/units-generation/unit-of-work.md`, `inception/units-generation/unit-of-work-dependency.md`, `inception/domain-design/components.md`, `inception/requirements-analysis/requirements.md`, `contract-design-questions.md` (CD-Q1–Q5)

## หลักการรวม

- **ภายใน backend:** ใช้ Python Protocol และ Pydantic model ร่วมกัน ซึ่งอยู่ใน U2 (`traffic_nexus.contracts`) และเรียกฟังก์ชันกันตรงๆ ในโปรเซสเดียว (CD-Q1)
- **หน้าเว็บกับ backend (U13 ↔ U12):** ใช้ REST/JSON ภายใต้ `/api/v1` ตาม OpenAPI ซึ่งเปิดดูได้ที่ `/docs` (CD-Q2, CD-Q3)
- **ข้อผิดพลาด:** ทุก endpoint ใช้รูปแบบ `ErrorBody` เดียวกันคู่กับ HTTP status มาตรฐาน (CD-Q4)
- **งานยาว (จำลอง, AI):** ตอบ `202 Accepted` พร้อม `job_id` ผู้เรียก poll ที่ `GET /api/v1/jobs/{id}` งานมี timeout และยกเลิกได้ (CD-Q4)
- **แหล่งข้อมูลภายนอก:** timeout 10 วินาที ลองใหม่ 2 ครั้งแบบ backoff (1 และ 2 วินาที) แล้ว fallback ไปข้อมูลสำรอง พร้อมป้าย DEMO DATA (CD-Q4, FR2.9)
- **ข้อมูลที่ผู้ใช้เห็น:** ทุกผลลัพธ์มี `status_label` และ `as_of` (FR11.1, project.md Mandated)

## Contracts

| # | Provider Unit | Consumer | Mechanism | Owner |
|---|---|---|---|---|
| C1 | U12 u12-api-gateway | External: public web (U13 u13-webapp) | REST/JSON OpenAPI `/api/v1` | Head (U2) |
| C2 | U12 u12-api-gateway | External: team CLI (U11 `serve`) | Python app factory `create_app(settings)` | Head |
| C3 | U2 u2-api-contracts | ทุก Unit | shared schema: StatusLabel, ErrorBody, Job, Attribution | Head |
| C4 | U4 u4-road-network | U5, U6, U8, U12, U11 | Python Protocol `RoadNetworkPort` | Head |
| C5 | U5 u5-live-data | U6, U7, U8, U9, U12, U11 | Python Protocol `LiveDataPort` | Head |
| C6 | U6 u6-route-planner | U7, U9, U12 | Python Protocol `RoutePlannerPort` | BE |
| C7 | U8 u8-simulation-engine | U7, U9, U11, U12 | Python Protocol `SimulationPort` (async job) | BE |
| C8 | U7 u7-navigation | U12 | Python Protocol `NavigationPort` | Head |
| C9 | U10 u10-camera-catalog | U9, U12 | Python Protocol `CameraPort` | Head |
| C10 | U9 u9-ai-analyst | U12 | Python Protocol `AiAnalystPort` + `EvidenceBuilder` | Head |
| C11 | U12 u12-api-gateway | U11 u11-reporting-cli | Python Protocol `ModuleRegistry` (ลงทะเบียน endpoint รายงาน) | Head (U2) |
| C12 | U1 u1-walking-skeleton | U4, U5, U8, U12, U13 | โครงแพ็กเกจ + endpoint ต้องตรง C1/C3 (Unit ปลายทางแทนที่ส่วนบาง) | Head |

## C3 — Shared schema (U2)

```yaml
# shared-schema: traffic_nexus.contracts (Pydantic) — mirrored to TypeScript for U13
StatusLabel:
  enum: [SIMULATED, DEMO_DATA, GENERIC_ASSUMPTION, LIVE, VERIFIED]
Labelled:
  status_label: StatusLabel      # required on every user-facing result
  as_of: datetime (ISO-8601, UTC)
  source: string | null          # e.g. "itic", "open-meteo", "tomtom", "osm", "simulation"
ErrorBody:
  code: string                   # stable, e.g. "E-SCENARIO-MISSING-FIELD"
  message_th: string
  message_en: string
  field: string | null           # name of the offending field when applicable
Job:
  job_id: string (uuid)
  kind: enum [simulation, ai]
  state: enum [queued, running, succeeded, failed, cancelled, timed_out]
  progress: number (0..1) | null
  result_ref: string | null
  error: ErrorBody | null
Attribution:
  source: string
  text: string                   # e.g. "© OpenStreetMap contributors (ODbL)"
  licence: string
  url: string | null
SourceStatus:
  source_id: string
  state: enum [ok, degraded, down]
  last_success_at: datetime | null
  using_fallback: boolean
GeoPoint: { lat: number, lng: number }
BBox: { south: number, west: number, north: number, east: number }   # ≤ 3×3 km for simulation
rules:
  - consumers MUST ignore unknown fields (additive changes are non-breaking)
  - GeoPoint of a user is never logged and never sent to AI (project.md Forbidden, FR8.2)
```

## C1 — Public REST API (U12 → U13)

```yaml
openapi: 3.1.0
info: { title: TRAFFIC NEXUS AI API, version: 1.0.0 }
servers: [{ url: /api/v1 }]
components:
  schemas:
    ErrorBody: { $ref: "contracts#/ErrorBody" }
    Job: { $ref: "contracts#/Job" }
    RouteRequest:
      type: object
      required: [origin, destination]
      properties:
        origin: { $ref: "contracts#/GeoPoint" }
        destination: { $ref: "contracts#/GeoPoint" }
        depart_at: { type: string, format: date-time }
        allow_external_routing: { type: boolean, default: false }   # OSRM consent (FR3.2)
    RouteOption:
      type: object
      required: [option_id, label, kind, duration_min, base_min, factors, status_label, as_of]
      properties:
        option_id: { type: string }
        label: { enum: [A, B, C] }
        kind: { enum: [fastest, avoid_incident] }
        duration_min: { type: number }
        base_min: { type: number }
        factors: { type: array, items: { type: object, properties: { name: { type: string }, minutes: { type: number }, source: { type: string }, status_label: { type: string } } } }
        steps: { type: array, items: { type: object } }
        geometry: { type: object, description: GeoJSON LineString }
        status_label: { type: string }
        as_of: { type: string, format: date-time }
    Scenario:
      type: object
      required: [bbox, incident_ref, demand, experiment, seed]
      properties:
        bbox: { $ref: "contracts#/BBox" }
        incident_ref: { type: string }
        demand: { type: object }
        experiment: { type: object, properties: { duration_min: { type: number }, replications: { type: integer, default: 1 }, adoption: { type: number, default: 0.3 } } }
        weights: { type: object }
        seed: { type: integer }
paths:
  /health:
    get: { summary: สถานะระบบและแหล่งข้อมูล, responses: { "200": { description: "{ status, sources: SourceStatus[] }" } } }
  /attribution:
    get: { summary: รายการ attribution ทุกแหล่ง, responses: { "200": { description: Attribution[] } } }
  /routes/compare:
    post:
      summary: เทียบเส้นทางเร็วสุดกับเลี่ยงเหตุ (FR3.3)
      requestBody: { content: { application/json: { schema: { $ref: "#/components/schemas/RouteRequest" } } } }
      responses:
        "200": { description: "{ plan_id, options: RouteOption[] }" }
        "409": { description: "ต้องยืนยันการส่งพิกัดไป OSRM (E-ROUTE-EXTERNAL-CONSENT)" }
        "422": { description: ErrorBody }
  /routes/{plan_id}/departures:
    get: { summary: เทียบเวลาออก 0..180 นาที (FR3.4), parameters: [{ name: arrive_by, in: query, schema: { type: string, format: date-time } }], responses: { "200": { description: DepartureComparison } } }
  /routes/{plan_id}/whatif:
    post: { summary: what-if ถนนช้าลง (FR3.6), responses: { "200": { description: RouteOption[] } } }
  /incidents:
    get: { summary: เหตุในกรอบ (iTIC + ผู้ใช้), parameters: [{ name: bbox, in: query }], responses: { "200": { description: Incident[] (Labelled) } } }
    post: { summary: ผู้ใช้ปักเหตุ (status=suspected) (FR2.10), responses: { "201": { description: Incident }, "422": { description: ErrorBody } } }
  /live/weather:
    get: { responses: { "200": { description: WeatherObservation[] (Labelled) } } }
  /cameras:
    get: { summary: รายการกล้อง ค้นหา/กรอง (FR7.1), responses: { "200": { description: Camera[] with freshness live|delayed|stale } } }
  /navigation/sessions:
    post: { summary: เริ่มนำทาง (watch_enabled opt-in), responses: { "201": { description: NavigationSession } } }
  /navigation/sessions/{id}/position:
    post: { summary: ส่งตำแหน่ง (ไม่เก็บถาวร ไม่ log), responses: { "200": { description: "{ hud, alerts[], reroute?, suggestion? }" } } }
  /navigation/sessions/{id}/watch/check:
    post: { summary: ตรวจซ้ำ watch mode (rate limited), responses: { "200": { description: "{ decision: stay|consider|switch, consecutive, suggestion? }" }, "429": { description: ErrorBody } } }
  /navigation/suggestions/{id}:
    post: { summary: "ผู้ใช้ตอบคำแนะนำ { decision: accept|keep }", responses: { "200": { description: NavigationSession } } }
  /scenarios/validate:
    post: { requestBody: { content: { application/json: { schema: { $ref: "#/components/schemas/Scenario" } } } }, responses: { "200": { description: ok }, "422": { description: "ErrorBody[] (ฟิลด์ที่ขาด)" } } }
  /simulation-runs:
    post:
      summary: เริ่มจำลอง 5 แผน (FR1.2) รองรับ Idempotency-Key
      parameters: [{ name: Idempotency-Key, in: header, schema: { type: string } }]
      responses: { "202": { description: Job }, "413": { description: ErrorBody }, "422": { description: ErrorBody }, "429": { description: ErrorBody } }
  /simulation-runs/{run_id}:
    get: { responses: { "200": { description: "{ run, results: PlanResult[], sensitivity, zone_impact }" } } }
  /simulation-runs/{run_id}/compare:
    get: { parameters: [{ name: a, in: query }, { name: b, in: query }], responses: { "200": { description: diff ของทุก metric } } }
  /simulation-runs/{run_id}/snapshots:
    get: { parameters: [{ name: plan, in: query }, { name: t_min, in: query }], responses: { "200": { description: Snapshot } } }
  /simulation-runs/{run_id}/vehicles:
    get: { responses: { "200": { description: วิถีรถ } } }
  /simulation-runs/{run_id}/butterfly:
    post: { summary: +5/+10/+15 นาที, responses: { "202": { description: Job } } }
  /ai/summary:
    post: { summary: การ์ดสรุป (ต้องมี consent ถ้า hosted), responses: { "202": { description: Job }, "403": { description: "E-AI-CONSENT-REQUIRED" } } }
  /ai/chat:
    post: { summary: ถาม AI (tool-loop อ่านอย่างเดียว), responses: { "202": { description: Job }, "429": { description: ErrorBody } } }
  /jobs/{job_id}:
    get: { responses: { "200": { description: Job } } }
    delete: { summary: ยกเลิกงาน, responses: { "204": { description: cancelled } } }
  /modules/{module}/{action}:
    post: { summary: เรียกโมดูลที่ลงทะเบียน (FR10.2) รวม reports/html, reports/md, responses: { "200": { description: ผลตาม module }, "404": { description: ErrorBody } } }
x-cross-cutting:
  rate_limit: "ต่อ IP ทุก endpoint; เข้มกว่าที่ /navigation/*/watch/check, /ai/*, /osm/* → 429 + Retry-After"
  body_limit: "2 MB → 413"
  bind: "127.0.0.1 ค่าเริ่มต้น; LAN ต้องตั้งค่า + HTTPS self-signed"
  logging: "structured JSON; ห้ามพิกัดผู้ใช้ ข้อความผู้ใช้ และ key"
```

## C2 / C11 — App factory และ Module registry (U12 ↔ U11)

```yaml
# shared-schema: Python Protocols in traffic_nexus.contracts
create_app:
  signature: "create_app(settings: Settings, modules: Sequence[ModuleSpec] = ()) -> FastAPI"
  owner: U12
ModuleSpec:
  name: string            # e.g. "reports"
  actions: map[string, Callable[[dict], dict]]   # action -> handler; handler raises ModelError
ModuleRegistry:
  register(spec: ModuleSpec) -> None   # duplicate name -> ModelError("E-MODULE-DUPLICATE")
  dispatch(module, action, payload) -> dict   # unknown -> 404 E-MODULE-NOT-FOUND
rules:
  - U11 registers module "reports" with actions html, md (FR9.2)
  - U11 `serve` calls create_app(settings, modules=[reports_module]); U12 never imports U11
  - U12 serves U13 build at "/" and owns the end-to-end test that drives U13 against a real U12
```

## C4–C10 — Internal ports (Python Protocol)

```yaml
RoadNetworkPort:            # U4
  load_graph(bbox) -> RoadGraph                       # Overpass mirrors → cache fallback
  check_connectivity(graph) -> list[Component]
  shortest_path(graph, a: GeoPoint, b: GeoPoint, weight="time") -> Path
  subgraph(graph, bbox) -> RoadGraph                  # bbox > 3x3 km -> ModelError E-BBOX-TOO-LARGE
LiveDataPort:               # U5
  incidents(bbox) -> list[Incident]                   # Labelled
  add_user_incident(data) -> Incident                 # status=suspected
  weather(cells) -> list[WeatherObservation]
  flow(segments) -> list[FlowObservation]             # TomTom, TTL 300 s
  capacity(segment, hour, day_type) -> CapacityProfile
  source_status() -> list[SourceStatus]
  attribution() -> list[Attribution]
  summary_for_ai(bbox) -> dict                        # numbers only, no raw TomTom, no user coords
RoutePlannerPort:           # U6
  compare(req: RouteRequest) -> RoutePlan
  departures(plan_id, window_min=180, arrive_by=None) -> DepartureComparison
  whatif(plan_id, segment_ref, slowdown_pct) -> list[RouteOption]
SimulationPort:             # U8 (async)
  validate(scenario) -> list[ErrorBody]
  submit(scenario, idempotency_key=None) -> Job       # queue, concurrency cap, timeout, cancel
  result(run_id) -> SimulationRunResult
  snapshot(run_id, plan, t_min) -> Snapshot
  compare(run_id, a, b) -> dict
  butterfly(run_id, delays=[5,10,15]) -> Job
NavigationPort:             # U7
  start(plan_id, watch_enabled: bool, simulated: bool) -> NavigationSession
  update_position(session_id, point: GeoPoint) -> NavUpdate   # point kept in memory only
  watch_check(session_id) -> WatchDecision                    # 2 consecutive votes before suggestion
  answer_suggestion(suggestion_id, decision: accept|keep) -> NavigationSession   # timeout 30 s -> keep
CameraPort:                 # U10
  list(query=None, district=None) -> list[Camera]     # freshness live ≤60s, delayed ≤300s, stale >300s
  stream_url(camera_id) -> str                        # must match allow-list or ModelError E-CAMERA-URL
AiAnalystPort:              # U9
  summary(context, consent: bool) -> Job
  chat(question, context, consent: bool) -> Job
  tools: [compare, sensitivity, breakeven, hour_scan, reliability, arrive_by]   # read-only, run by system
EvidenceBuilder:            # U9
  build(tool_result) -> list[EvidenceItem]            # strips user coords + raw TomTom; enforced by test
failure_behaviour:
  - external call timeout 10 s, retry 2 (backoff 1 s, 2 s), then fallback + SourceStatus.degraded
  - domain errors raise ModelError(code, message_th, message_en, field) → U12 maps to ErrorBody + HTTP status
```

## C12 — Walking skeleton (U1)

U1 ส่งมอบ endpoint `/api/v1/health`, `/api/v1/routes/compare` (หนึ่งเส้นทาง), `/api/v1/incidents` และ `/api/v1/simulation-runs` (เฉพาะแผน `no_action`) โดยใช้ schema จาก C1 และ C3 ตั้งแต่แรก จากนั้น Unit เจ้าของ (U4, U5, U8, U12 และ U13) จะแทนที่ส่วนบางนี้ด้วยของจริงโดยไม่ต้องเปลี่ยนรูปของสัญญา

## Contract ownership rules

- U2 (Head) เป็นเจ้าของ C1 และ C3 ส่วน provider ของแต่ละ port เป็นเจ้าของ C4–C11 ตามตาราง
- เปลี่ยนแบบเพิ่ม (additive) ได้โดยไม่ต้องขึ้นเวอร์ชัน เช่น เพิ่มฟิลด์ เพิ่ม endpoint หรือเพิ่มค่าใน enum ที่ผู้ใช้เพิกเฉยได้ ผู้ใช้สัญญาต้องไม่ล้มเมื่อเจอฟิลด์ที่ไม่รู้จัก (CD-Q3)
- เปลี่ยนแบบที่ทำให้ของเดิมพัง (ลบฟิลด์ เปลี่ยนชนิด หรือเปลี่ยนความหมาย) ต้องให้ Head อนุมัติ และแก้ U2 กับ U13 ใน PR เดียวกัน ถ้าเป็น port ภายใน ต้องแก้ผู้ใช้ทุก Unit ใน PR เดียวกัน
- type ของ TypeScript ที่ U13 ใช้ต้องสร้างจาก OpenAPI ของ U2 ห้ามเขียนเอง

## Open questions

| Contract | Question | Blocks |
|---|---|---|
| C1 | กำหนดค่า rate limit ต่อ IP (ต่อนาที) ของแต่ละกลุ่ม endpoint | U12 |
| C5 | รูปแบบ OD สำหรับ demand (ไฟล์ CSV หรือ JSON และหน่วย) | U8 |
| C7 | เพดานงานจำลองพร้อมกันและค่า timeout ต่องาน | U8, U12 |
| C10 | เพดานรอบ tool-loop ต่อคำถาม เพื่อให้อยู่ในเป้า 20 วินาที | U9 |

