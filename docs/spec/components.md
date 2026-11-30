# Component Catalogue — TRAFFIC NEXUS AI (MVP)

อ้างอิง: `inception/requirements-analysis/requirements.md`, `inception/user-stories/stories.md`, `codekb/kiro/architecture.md`, `codekb/kiro/component-inventory.md`, `inception/practices-discovery/team-practices.md`, `domain-design-questions.md` (DD-Q1–Q5)

เอกสารนี้ระบุเฉพาะส่วนประกอบที่ต้องเขียนโค้ด ฐานข้อมูล แคช และบริการภายนอกอยู่ในหัวข้อ external_dependencies การเลือกรูปแบบ deploy จะตัดสินใน Units Generation

```yaml
components:
  - name: RoadNetwork
    summary: กราฟถนนจาก OpenStreetMap และการหาเส้นทางสั้นสุดบนกราฟของระบบเอง
    behaviour: >
      ดึงถนนผ่าน Overpass หลาย mirror ถ้าทุก mirror ล่มให้ใช้แคชใน data/data/osm-cache.
      แปลง GeoJSON/OSM เป็นกราฟ ตรวจการเชื่อมต่อ และรายงานส่วนที่แยกออก.
      หาเส้นทางสั้นสุดได้โดยไม่เรียกบริการภายนอก. ต้องแสดง attribution ODbL.
      ใช้ต่อจาก osm และ maps.
    responsibilities:
      - ดึงและแคชข้อมูลถนน OSM
      - สร้างกราฟและตรวจ connectivity
      - shortest path บนกราฟของระบบ
    depends_on: []
    dependents:
      - component: LiveData
        interaction: จับคู่เหตุและกล้อง OTP เข้ากับช่วงถนน
      - component: RoutePlanner
        interaction: หาเส้นทางใน กทม. และปริมณฑล
      - component: SimulationEngine
        interaction: ตัดกราฟย่อยในกรอบจำลอง
      - component: ApiGateway
        interaction: เปิด endpoint network และ validate
      - component: Cli
        interaction: คำสั่ง map และ build
    external_dependencies:
      - name: Overpass API (หลาย mirror)
        kind: third-party-api
        purpose: ข้อมูลถนน OSM
      - name: OSM cache (ไฟล์ใน data/data/osm-cache)
        kind: object-store
        purpose: fallback และแคช
    entities:
      - name: RoadGraph
        identifier: graphId
        attributes: [graphId, bbox, builtAt, source, attribution]
      - name: RoadSegment
        identifier: segmentId
        attributes: [segmentId, graphId, fromNode, toNode, lengthM, speedLimit, roadClass, isExpressway]
        references:
          - entity: RoadGraph
            owned_by: RoadNetwork
            relationship: แต่ละช่วงถนนอยู่ในกราฟเดียว

  - name: LiveData
    summary: รวมข้อมูลสดจากทุกแหล่ง และเป็นเจ้าของเหตุ สถานะแหล่ง TTL ป้ายสถานะ และ attribution
    behaviour: >
      มี adapter ต่อแหล่ง ได้แก่ iTIC (ไม่มี key), Open-Meteo (ไม่มี key เป็นค่าเริ่มต้น หรือใช้ key ใน .env), TomTom (key ใน .env, TTL 300 วินาที),
      OTP (CSV 176 กล้อง) และปฏิทินวันหยุดไทย. แหล่งใดล่ม ให้บันทึกสถานะและใช้ demo data หรือแหล่งอื่นแทน โดยระบบไม่ล่มตาม.
      เป็นเจ้าของ Incident ทั้งจาก iTIC และจากผู้ใช้ (แยกด้วย source) เหตุใหม่จากผู้ใช้เริ่มที่สถานะ suspected.
      ทุกค่าที่ส่งออกมีป้ายสถานะและเวลาข้อมูล. key ไม่ถูก log และไม่ถูกส่งไปเบราว์เซอร์.
      ใช้ต่อจาก itic, weather, tomtom, otp, calendar_th และ hourprior.
    responsibilities:
      - adapter ต่อแหล่งข้อมูลสด
      - เจ้าของ Incident และ SourceStatus
      - TTL และการลบข้อมูล TomTom
      - ป้ายสถานะและ attribution ของข้อมูลภายนอก
    depends_on:
      - component: RoadNetwork
        interaction: จับคู่เหตุและกล้อง OTP เข้ากับช่วงถนน
        style: sync
    dependents:
      - component: RoutePlanner
        interaction: ปัจจัยเหตุ อากาศ OTP TomTom และค่าปกติรายชั่วโมง
      - component: Navigation
        interaction: เหตุข้างหน้าสำหรับการเตือน
      - component: SimulationEngine
        interaction: เหตุ capacity และอัตราการไหล
      - component: AiAnalyst
        interaction: ตัวเลขสรุปของข้อมูลสด
      - component: ApiGateway
        interaction: endpoint ข้อมูลสด attribution และ health
      - component: Cli
        interaction: คำสั่ง incident และ demand
    external_dependencies:
      - name: iTIC API
        kind: third-party-api
        purpose: เหตุจราจร (CC-BY 4.0)
      - name: Open-Meteo API
        kind: third-party-api
        purpose: สภาพอากาศ
      - name: TomTom Traffic API
        kind: third-party-api
        purpose: flow และ incident
      - name: In-memory TTL cache
        kind: cache
        purpose: เก็บข้อมูล TomTom และข้อมูลสดชั่วคราว
      - name: OTP CSV และ th-extra.json
        kind: object-store
        purpose: สถิติกล้องและวันหยุด
    entities:
      - name: Incident
        identifier: incidentId
        attributes: [incidentId, source, kind, severity, status, location, startedAt, expectedDurationMin, statusLabel, asOf]
        references:
          - entity: RoadSegment
            owned_by: RoadNetwork
            relationship: เหตุแต่ละเหตุอยู่บนช่วงถนนหนึ่งช่วงหรือมากกว่า
      - name: SourceStatus
        identifier: sourceId
        attributes: [sourceId, state, lastSuccessAt, lastError, attribution, licence]
      - name: WeatherObservation
        identifier: observationId
        attributes: [observationId, cell, precipitationMm, slowdownPct, asOf]
      - name: FlowObservation
        identifier: observationId
        attributes: [observationId, segmentRef, speedKph, freeFlowKph, source, expiresAt]
        references:
          - entity: RoadSegment
            owned_by: RoadNetwork
            relationship: ค่าการไหลแต่ละค่าผูกกับช่วงถนนหนึ่งช่วง
      - name: CapacityProfile
        identifier: profileId
        attributes: [profileId, segmentRef, hour, dayType, capacityVph, flowVph]
        references:
          - entity: RoadSegment
            owned_by: RoadNetwork
            relationship: โปรไฟล์ capacity ต่อช่วงถนน

  - name: RoutePlanner
    summary: เทียบและจัดอันดับเส้นทาง แจกแจงปัจจัยที่ทำให้ช้า เทียบเวลาออก arrive-by และ what-if
    behaviour: >
      คำนวณเส้นทาง "เร็วสุด" และ "เลี่ยงเหตุ" บนกราฟของระบบสำหรับ กทม. และปริมณฑล.
      เส้นทางข้ามจังหวัดใช้ OSRM ได้หลังผู้ใช้ยืนยันการส่งพิกัดเท่านั้น.
      แจกแจงปัจจัยเป็นนาที โดยผลรวมของปัจจัยกับเวลาฐานต้องเท่ากับเวลารวม.
      เทียบเวลาออกได้ตั้งแต่ตอนนี้ถึง +180 นาที. arrive-by หาเวลาออกช้าสุดที่ยังทันกำหนด. ทุกผลลัพธ์มีป้าย SIMULATED.
      ใช้ต่อจาก plan, trip และ depart.
    responsibilities:
      - จัดอันดับเส้นทางและแจกแจงปัจจัย
      - เวลาออกและ arrive-by
      - what-if และลิงก์ไป Google Maps
      - เส้นทางข้ามจังหวัดผ่าน OSRM
    depends_on:
      - component: RoadNetwork
        interaction: หาเส้นทาง
        style: sync
      - component: LiveData
        interaction: ปัจจัยสด
        style: sync
    dependents:
      - component: Navigation
        interaction: ขอเส้นทางใหม่ตอน reroute และ watch
      - component: AiAnalyst
        interaction: เครื่องมือ compare, hour_scan, arrive_by, breakeven
      - component: ApiGateway
        interaction: endpoint เส้นทาง
    external_dependencies:
      - name: OSRM public server
        kind: third-party-api
        purpose: เส้นทางข้ามจังหวัด
    entities:
      - name: RoutePlan
        identifier: planId
        attributes: [planId, origin, destination, departAt, options, statusLabel, asOf]
        references:
          - entity: RoadGraph
            owned_by: RoadNetwork
            relationship: แผนเส้นทางคำนวณบนกราฟหนึ่งกราฟ
      - name: RouteOption
        identifier: optionId
        attributes: [optionId, planId, label, kind, durationMin, baseMin, factors, steps, geometry]
        references:
          - entity: RoutePlan
            owned_by: RoutePlanner
            relationship: แต่ละตัวเลือกเป็นส่วนหนึ่งของแผนเดียว
      - name: DepartureComparison
        identifier: comparisonId
        attributes: [comparisonId, planId, slots, latestDepartAt, arriveBy]
        references:
          - entity: RoutePlan
            owned_by: RoutePlanner
            relationship: การเทียบเวลาออกเป็นของแผนเดียว

  - name: Navigation
    summary: สถานะระหว่างนำทาง ได้แก่ HUD คำสั่งเลี้ยว เตือนเหตุ reroute watch mode และคำแนะนำเปลี่ยนเส้นทาง
    behaviour: >
      เตือนเหตุที่ระยะ 1,000 ม. และ 300 ม. ถือว่าหลุดเส้นทางเมื่อห่างเกิน 50 ม. ต่อเนื่อง 5 วินาที แล้ว reroute.
      watch mode เปิดเมื่อผู้ใช้เลือกเท่านั้น ตรวจทุก 120 วินาที และต้องได้ผลตรงกัน 2 ครั้งติดก่อนแนะนำ.
      คำแนะนำมีเหตุผลและจำนวนนาทีที่ประหยัด ผู้ใช้เป็นคนเลือก ถ้าไม่ตอบภายใน 30 วินาทีให้คงเส้นเดิม.
      ระบบไม่สลับเส้นทางเอง. ตำแหน่งที่ได้รับใช้ในหน่วยความจำเท่านั้น ไม่เก็บถาวรและไม่ log พิกัด.
      ขอกรอบจำลองใหม่เมื่อผู้ใช้ออกจากกรอบเดิม. มีโหมดจำลองการขับ.
      ใช้ต่อจาก nav และ watch.
    responsibilities:
      - session การนำทางและคำสั่งเลี้ยว
      - เตือนเหตุข้างหน้า
      - reroute และ watch mode
      - คำแนะนำเปลี่ยนเส้นทาง
      - จำลองการขับ
    depends_on:
      - component: RoutePlanner
        interaction: คำนวณเส้นทางใหม่
        style: sync
      - component: LiveData
        interaction: เหตุข้างหน้า
        style: sync
      - component: SimulationEngine
        interaction: จำลองกรอบที่เลื่อนตาม GPS
        style: async
    dependents:
      - component: ApiGateway
        interaction: endpoint นำทางและ watch/check
    external_dependencies: []
    entities:
      - name: NavigationSession
        identifier: sessionId
        attributes: [sessionId, planRef, activeOptionRef, watchEnabled, lastCheckAt, consecutiveSwitchVotes, simulated]
        references:
          - entity: RoutePlan
            owned_by: RoutePlanner
            relationship: แต่ละ session นำทางตามแผนเส้นทางหนึ่งแผน
      - name: RerouteSuggestion
        identifier: suggestionId
        attributes: [suggestionId, sessionId, savedMinutes, reasons, expiresAt, decision]
        references:
          - entity: RouteOption
            owned_by: RoutePlanner
            relationship: คำแนะนำชี้ไปที่ตัวเลือกเส้นทางใหม่หนึ่งเส้น

  - name: SimulationEngine
    summary: แกนจำลองเหตุที่ทำซ้ำได้ ประกอบด้วย 5 แผน คิว FIFO metrics คะแนน sensitivity zone impact และ snapshot
    behaviour: >
      ตรวจ scenario และปฏิเสธเมื่อฟิลด์ไม่ครบ พร้อมรหัสข้อผิดพลาด ระบบไม่เดาค่าแทน.
      กรอบจำลองต้องไม่เกิน 3×3 กม. จำลอง no_action, shortest_path_baseline, reroute_only, signal_only และ combined.
      seed เดียวกันต้องได้ผลเดียวกัน และรองรับหลาย replication.
      บังคับข้อจำกัดไฟสัญญาณ (เฟสขัดกัน, เขียวต่ำสุด/สูงสุด, เหลืองและแดงทุกทิศ).
      คะแนนถ่วงน้ำหนักปรับได้ และผลรวมขององค์ประกอบต้องเท่ากับคะแนนรวม.
      มี sensitivity ที่ adoption 10/30/50%, zone impact, การเปรียบเทียบสองแผน, Time Machine และ Butterfly (+5/+10/+15 นาที).
      งานเข้าคิว มีเพดานงานพร้อมกัน มี timeout และยกเลิกได้. เป็นโค้ดใหม่ทั้งหมด.
    responsibilities:
      - scenario และ validation
      - จำลองคิวและคำนวณ metrics
      - คะแนนพร้อมคำอธิบาย
      - sensitivity, zone impact, การเปรียบเทียบ, butterfly
      - snapshot และวิถีรถ
    depends_on:
      - component: RoadNetwork
        interaction: กราฟย่อยของกรอบ
        style: sync
      - component: LiveData
        interaction: เหตุ capacity และ demand
        style: sync
    dependents:
      - component: Navigation
        interaction: กรอบที่เลื่อนตาม GPS
      - component: AiAnalyst
        interaction: เครื่องมือ sensitivity และ reliability
      - component: Reporting
        interaction: ผลจำลองสำหรับรายงาน
      - component: ApiGateway
        interaction: endpoint simulation-runs, snapshots, vehicles
      - component: Cli
        interaction: คำสั่ง validate และ run
    external_dependencies:
      - name: In-memory job queue
        kind: queue
        purpose: คิวงานจำลอง
    entities:
      - name: Scenario
        identifier: scenarioId
        attributes: [scenarioId, bbox, incidentRef, demand, experiment, weights, seed, replications, adoption]
        references:
          - entity: Incident
            owned_by: LiveData
            relationship: scenario หนึ่งตัวจำลองเหตุหนึ่งเหตุ
          - entity: RoadGraph
            owned_by: RoadNetwork
            relationship: scenario ใช้กราฟย่อยของกราฟหนึ่ง
      - name: SimulationRun
        identifier: runId
        attributes: [runId, scenarioId, idempotencyKey, state, startedAt, finishedAt, warnings, statusLabel]
        references:
          - entity: Scenario
            owned_by: SimulationEngine
            relationship: run แต่ละครั้งมาจาก scenario เดียว
      - name: PlanResult
        identifier: resultId
        attributes: [resultId, runId, planKind, metrics, score, scoreComponents, explanation, sensitivity, zoneImpact]
        references:
          - entity: SimulationRun
            owned_by: SimulationEngine
            relationship: ผลแต่ละแผนอยู่ใน run เดียว
      - name: Snapshot
        identifier: snapshotId
        attributes: [snapshotId, runId, planKind, tMin, queueBySegment, vehicles]
        references:
          - entity: SimulationRun
            owned_by: SimulationEngine
            relationship: snapshot เป็นของ run เดียว

  - name: AiAnalyst
    summary: AI สรุปและตอบคำถามเป็นภาษาไทยจากหลักฐานที่ผ่านการกรองแล้วเท่านั้น
    behaviour: >
      ใช้ endpoint แบบ OpenAI-compatible (โมเดลในเครื่องหรือ hosted) ตั้งค่าใน .env.
      AI เรียกเครื่องมือได้เฉพาะรายการตายตัวแบบอ่านอย่างเดียว ได้แก่ compare, sensitivity, breakeven, hour_scan, reliability และ arrive_by.
      ระบบเป็นผู้รันเครื่องมือ และทุกผลต้องผ่าน EvidenceBuilder ซึ่งตัดพิกัดผู้ใช้และข้อมูลดิบ TomTom ออกก่อนถึง AI.
      ข้อความจากภายนอกถูกส่งในฐานะข้อมูล ไม่ใช่คำสั่ง.
      grounding check ซ่อนคำตอบที่มีตัวเลขไม่อยู่ในหลักฐาน. การ์ดสรุปรันเองได้เฉพาะเมื่อใช้โมเดลในเครื่อง/host ส่วนตัว หรือเมื่อผู้ใช้ยินยอม.
      log เก็บเฉพาะ id ลำดับ โมเดล และ latency. งานรันเป็น background job มี trace.
      ใช้ต่อจาก ai และ agent.
    responsibilities:
      - การ์ดสรุปและแชท
      - tool-loop แบบอ่านอย่างเดียว
      - EvidenceBuilder และ grounding check
      - reliability stress test
    depends_on:
      - component: RoutePlanner
        interaction: เครื่องมือ compare, hour_scan, arrive_by, breakeven
        style: sync
      - component: SimulationEngine
        interaction: เครื่องมือ sensitivity และ reliability
        style: async
      - component: LiveData
        interaction: ตัวเลขสรุปข้อมูลสด
        style: sync
      - component: CameraCatalog
        interaction: สรุปสถานะกล้อง
        style: sync
    dependents:
      - component: ApiGateway
        interaction: endpoint ai/*
    external_dependencies:
      - name: OpenAI-compatible LLM endpoint (Ollama หรือ hosted)
        kind: third-party-api
        purpose: สร้างข้อความภาษาไทย
    entities:
      - name: AnalysisJob
        identifier: jobId
        attributes: [jobId, kind, state, model, trace, latencyMs, consentGiven]
      - name: AiAnswer
        identifier: answerId
        attributes: [answerId, jobId, text, grounded, assumptions, rejectedAlternatives, statusLabel]
        references:
          - entity: AnalysisJob
            owned_by: AiAnalyst
            relationship: คำตอบแต่ละคำตอบมาจากงานเดียว
      - name: EvidenceItem
        identifier: evidenceId
        attributes: [evidenceId, jobId, tool, numbers, source, statusLabel, asOf]
        references:
          - entity: AnalysisJob
            owned_by: AiAnalyst
            relationship: หลักฐานเป็นของงานเดียว

  - name: CameraCatalog
    summary: รายการกล้อง iTIC สถานะความสดของภาพ และ allow-list ของ URL สตรีม
    behaviour: >
      ให้รายการกล้องที่ค้นหาและกรองได้ พร้อมสถานะ live (≤ 60 วินาที), delayed (≤ 300 วินาที) และ stale (> 300 วินาที).
      URL สตรีมต้องอยู่ใน allow-list (โฮสต์ iTIC) เพื่อกัน SSRF. เซิร์ฟเวอร์ไม่เก็บภาพหรือเฟรม เบราว์เซอร์เล่นวิดีโอเอง.
      ใช้ต่อจาก itic ส่วนกล้อง.
    responsibilities:
      - รายการกล้องและสถานะ
      - allow-list ของสตรีม
    depends_on: []
    dependents:
      - component: AiAnalyst
        interaction: สรุปสถานะกล้อง
      - component: ApiGateway
        interaction: endpoint กล้อง
    external_dependencies:
      - name: iTIC camera API / HLS
        kind: third-party-api
        purpose: รายการกล้องและสตรีม
    entities:
      - name: Camera
        identifier: cameraId
        attributes: [cameraId, name, district, location, streamUrl, freshness, lastFrameAt, attribution]

  - name: Reporting
    summary: สร้างรายงานภาษาไทยเป็น HTML และ MD ที่พิมพ์ลงกระดาษ A4 ได้
    behaviour: >
      รายงานมีสรุป ตารางจัดอันดับ องค์ประกอบคะแนน คำอธิบาย ข้อสมมติ ป้ายสถานะ และ attribution.
      แบ่งหน้าได้เฉพาะระหว่าง section. ใช้ต่อจาก report.
    responsibilities:
      - รายงาน HTML และ MD
    depends_on:
      - component: SimulationEngine
        interaction: อ่านผลจำลอง
        style: sync
    dependents:
      - component: ApiGateway
        interaction: endpoint ดาวน์โหลดรายงาน
      - component: Cli
        interaction: คำสั่ง report
    external_dependencies: []
    entities:
      - name: Report
        identifier: reportId
        attributes: [reportId, runRef, format, generatedAt]
        references:
          - entity: SimulationRun
            owned_by: SimulationEngine
            relationship: รายงานหนึ่งฉบับสรุป run หนึ่งครั้ง

  - name: ApiGateway
    summary: REST API และ OpenAPI รวมถึงการป้องกันระบบ (rate limit, body limit, idempotency) health และ attribution
    behaviour: >
      ค่าเริ่มต้น bind 127.0.0.1 เปิด LAN ได้เมื่อตั้งค่าชัดเจน และใช้ HTTPS แบบ self-signed เมื่อเปิด LAN.
      rate limit ต่อ IP ทุก endpoint (เข้มกว่าที่ watch/check, ai/* และ osm/*) คืน 429. body เกิน 2 MB คืน 413.
      simulation-runs รองรับ idempotency key. ทุก response มีป้ายสถานะ. ตารางรหัสข้อผิดพลาดมีภาษาไทยและอังกฤษ.
      log มีโครงสร้าง ไม่มีพิกัด ข้อความผู้ใช้ หรือ key. ให้บริการ POST /modules/<module>/<action>. เป็นโค้ดใหม่.
    responsibilities:
      - REST API และ OpenAPI
      - rate limit, body limit, idempotency
      - health, attribution, ตารางรหัสข้อผิดพลาด
      - ให้บริการไฟล์ของ WebApp
    depends_on:
      - component: RoadNetwork
        interaction: endpoint network
        style: sync
      - component: LiveData
        interaction: ข้อมูลสด health attribution
        style: sync
      - component: RoutePlanner
        interaction: endpoint เส้นทาง
        style: sync
      - component: Navigation
        interaction: endpoint นำทาง
        style: sync
      - component: SimulationEngine
        interaction: endpoint จำลอง
        style: async
      - component: AiAnalyst
        interaction: endpoint AI
        style: async
      - component: CameraCatalog
        interaction: endpoint กล้อง
        style: sync
      - component: Reporting
        interaction: endpoint รายงาน
        style: sync
    dependents:
      - component: WebApp
        interaction: เรียก API ทั้งหมด
      - component: Cli
        interaction: คำสั่ง serve
    external_dependencies:
      - name: TLS certificate (self-signed)
        kind: other
        purpose: HTTPS ใน LAN
    entities:
      - name: IdempotencyRecord
        identifier: idempotencyKey
        attributes: [idempotencyKey, runRef, createdAt]
        references:
          - entity: SimulationRun
            owned_by: SimulationEngine
            relationship: key หนึ่งตัวชี้ไปที่ run เดียว
      - name: RateLimitBucket
        identifier: clientKey
        attributes: [clientKey, routeGroup, tokens, refilledAt]

  - name: WebApp
    summary: หน้าเว็บ React + MapLibre สำหรับผู้ขับขี่และศูนย์วิเคราะห์เหตุ
    behaviour: >
      หน้าแรกเป็นแผนที่เต็มจอ มี 2D/3D อาคาร OSM และโมเดลเฉพาะย่าน มีเทียบเส้นทาง นำทาง กล้อง แชท AI และศูนย์วิเคราะห์เหตุ (จอ ≥ 640px).
      ขอความยินยอมก่อนอ่านตำแหน่ง ความยินยอมเก็บในเบราว์เซอร์. ถ้าอ่านตำแหน่งไม่ได้ให้ใช้การปักหมุดหรือจำลองการขับ.
      ผ่าน WCAG 2.1 AA. ใช้ shadcn/ui + Tailwind และใช้ MUI DataGrid เฉพาะตาราง. เป็นโค้ดใหม่.
    responsibilities:
      - หน้าจอทั้งหมดตาม mockups
      - ความยินยอมตำแหน่งและ AI
      - เล่นวิดีโอ HLS และเสียงเตือน
    depends_on:
      - component: ApiGateway
        interaction: เรียก API
        style: sync
    dependents: []
    external_dependencies:
      - name: Nominatim
        kind: third-party-api
        purpose: ค้นหาสถานที่
      - name: Map tile provider
        kind: third-party-api
        purpose: พื้นหลังแผนที่
    entities:
      - name: LocationConsent
        identifier: consentId
        attributes: [consentId, granted, grantedAt, aiAutoSummaryConsent]
      - name: UserPreferences
        identifier: preferencesId
        attributes: [preferencesId, mapMode, weights, voiceAlerts]

  - name: Cli
    summary: คำสั่ง command line validate, run, serve, map, demand, cctv, incident, build และ report
    behaviour: >
      ทุกคำสั่งคืน exit code 0 เมื่อสำเร็จ และไม่ใช่ 0 พร้อมรหัสข้อผิดพลาดเมื่อล้มเหลว. serve เริ่ม ApiGateway. เป็นโค้ดใหม่.
    responsibilities:
      - คำสั่ง CLI ทั้ง 9 คำสั่ง
    depends_on:
      - component: ApiGateway
        interaction: คำสั่ง serve
        style: sync
      - component: SimulationEngine
        interaction: validate และ run
        style: sync
      - component: RoadNetwork
        interaction: map และ build
        style: sync
      - component: LiveData
        interaction: incident, demand และ cctv
        style: sync
      - component: Reporting
        interaction: report
        style: sync
    dependents: []
    external_dependencies: []
    entities: []
```

## Component Diagram

```mermaid
graph TD
    WebApp -->|เรียก API| ApiGateway
    Cli -->|serve| ApiGateway
    Cli -->|validate/run| SimulationEngine
    Cli -->|map/build| RoadNetwork
    Cli -->|incident/demand| LiveData
    Cli -->|report| Reporting
    ApiGateway --> RoadNetwork
    ApiGateway --> LiveData
    ApiGateway --> RoutePlanner
    ApiGateway --> Navigation
    ApiGateway --> SimulationEngine
    ApiGateway --> AiAnalyst
    ApiGateway --> CameraCatalog
    ApiGateway --> Reporting
    Navigation -->|reroute| RoutePlanner
    Navigation -->|เหตุข้างหน้า| LiveData
    Navigation -->|กรอบเลื่อนตาม GPS| SimulationEngine
    AiAnalyst -->|tools| RoutePlanner
    AiAnalyst -->|tools| SimulationEngine
    AiAnalyst -->|สรุปข้อมูลสด| LiveData
    AiAnalyst -->|สถานะกล้อง| CameraCatalog
    Reporting -->|ผลจำลอง| SimulationEngine
    RoutePlanner -->|หาเส้นทาง| RoadNetwork
    RoutePlanner -->|ปัจจัยสด| LiveData
    SimulationEngine -->|กราฟย่อย| RoadNetwork
    SimulationEngine -->|เหตุ/capacity| LiveData
    LiveData -->|จับคู่ช่วงถนน| RoadNetwork
```

ข้อความสำรอง: WebApp และ Cli เรียก ApiGateway ส่วน ApiGateway เรียกทุกส่วนธุรกิจ Navigation เรียก RoutePlanner, LiveData และ SimulationEngine ส่วน AiAnalyst เรียก RoutePlanner, SimulationEngine, LiveData และ CameraCatalog ส่วน Reporting เรียก SimulationEngine ทั้ง RoutePlanner และ SimulationEngine เรียก RoadNetwork และ LiveData และ LiveData เรียก RoadNetwork กราฟนี้ไม่มีวงวน

## Component Summary

| Component | Purpose | Depends On | Dependents | Entities Owned |
|---|---|---|---|---|
| RoadNetwork | กราฟถนน OSM และ shortest path | — | LiveData, RoutePlanner, SimulationEngine, ApiGateway, Cli | RoadGraph, RoadSegment |
| LiveData | ข้อมูลสด เหตุ สถานะแหล่ง TTL | RoadNetwork | RoutePlanner, Navigation, SimulationEngine, AiAnalyst, ApiGateway, Cli | Incident, SourceStatus, WeatherObservation, FlowObservation, CapacityProfile |
| RoutePlanner | เทียบเส้นทาง ปัจจัย เวลาออก | RoadNetwork, LiveData | Navigation, AiAnalyst, ApiGateway | RoutePlan, RouteOption, DepartureComparison |
| Navigation | นำทาง watch reroute คำแนะนำ | RoutePlanner, LiveData, SimulationEngine | ApiGateway | NavigationSession, RerouteSuggestion |
| SimulationEngine | จำลอง 5 แผน คะแนน sensitivity | RoadNetwork, LiveData | Navigation, AiAnalyst, Reporting, ApiGateway, Cli | Scenario, SimulationRun, PlanResult, Snapshot |
| AiAnalyst | AI สรุปและแชทแบบมีหลักฐาน | RoutePlanner, SimulationEngine, LiveData, CameraCatalog | ApiGateway | AnalysisJob, AiAnswer, EvidenceItem |
| CameraCatalog | รายการกล้องและสถานะ | — | AiAnalyst, ApiGateway | Camera |
| Reporting | รายงาน HTML/MD | SimulationEngine | ApiGateway, Cli | Report |
| ApiGateway | REST API และการป้องกันระบบ | ทุกส่วนธุรกิจ (8 ส่วน) | WebApp, Cli | IdempotencyRecord, RateLimitBucket |
| WebApp | หน้าเว็บ | ApiGateway | — | LocationConsent, UserPreferences |
| Cli | command line | ApiGateway, SimulationEngine, RoadNetwork, LiveData, Reporting | — | — |

## Entity Ownership

| Entity | Owning Component | Identifier | Attributes | References |
|---|---|---|---|---|
| RoadGraph | RoadNetwork | graphId | graphId, bbox, builtAt, source, attribution | — |
| RoadSegment | RoadNetwork | segmentId | segmentId, graphId, fromNode, toNode, lengthM, speedLimit, roadClass, isExpressway | RoadGraph |
| Incident | LiveData | incidentId | incidentId, source, kind, severity, status, location, startedAt, expectedDurationMin, statusLabel, asOf | RoadSegment |
| SourceStatus | LiveData | sourceId | sourceId, state, lastSuccessAt, lastError, attribution, licence | — |
| WeatherObservation | LiveData | observationId | observationId, cell, precipitationMm, slowdownPct, asOf | — |
| FlowObservation | LiveData | observationId | observationId, segmentRef, speedKph, freeFlowKph, source, expiresAt | RoadSegment |
| CapacityProfile | LiveData | profileId | profileId, segmentRef, hour, dayType, capacityVph, flowVph | RoadSegment |
| RoutePlan | RoutePlanner | planId | planId, origin, destination, departAt, options, statusLabel, asOf | RoadGraph |
| RouteOption | RoutePlanner | optionId | optionId, planId, label, kind, durationMin, baseMin, factors, steps, geometry | RoutePlan |
| DepartureComparison | RoutePlanner | comparisonId | comparisonId, planId, slots, latestDepartAt, arriveBy | RoutePlan |
| NavigationSession | Navigation | sessionId | sessionId, planRef, activeOptionRef, watchEnabled, lastCheckAt, consecutiveSwitchVotes, simulated | RoutePlan |
| RerouteSuggestion | Navigation | suggestionId | suggestionId, sessionId, savedMinutes, reasons, expiresAt, decision | RouteOption |
| Scenario | SimulationEngine | scenarioId | scenarioId, bbox, incidentRef, demand, experiment, weights, seed, replications, adoption | Incident, RoadGraph |
| SimulationRun | SimulationEngine | runId | runId, scenarioId, idempotencyKey, state, startedAt, finishedAt, warnings, statusLabel | Scenario |
| PlanResult | SimulationEngine | resultId | resultId, runId, planKind, metrics, score, scoreComponents, explanation, sensitivity, zoneImpact | SimulationRun |
| Snapshot | SimulationEngine | snapshotId | snapshotId, runId, planKind, tMin, queueBySegment, vehicles | SimulationRun |
| AnalysisJob | AiAnalyst | jobId | jobId, kind, state, model, trace, latencyMs, consentGiven | — |
| AiAnswer | AiAnalyst | answerId | answerId, jobId, text, grounded, assumptions, rejectedAlternatives, statusLabel | AnalysisJob |
| EvidenceItem | AiAnalyst | evidenceId | evidenceId, jobId, tool, numbers, source, statusLabel, asOf | AnalysisJob |
| Camera | CameraCatalog | cameraId | cameraId, name, district, location, streamUrl, freshness, lastFrameAt, attribution | — |
| Report | Reporting | reportId | reportId, runRef, format, generatedAt | SimulationRun |
| IdempotencyRecord | ApiGateway | idempotencyKey | idempotencyKey, runRef, createdAt | SimulationRun |
| RateLimitBucket | ApiGateway | clientKey | clientKey, routeGroup, tokens, refilledAt | — |
| LocationConsent | WebApp | consentId | consentId, granted, grantedAt, aiAutoSummaryConsent | — |
| UserPreferences | WebApp | preferencesId | preferencesId, mapMode, weights, voiceAlerts | — |

## External Dependencies

| Component | Dependency | Kind | Purpose |
|---|---|---|---|
| RoadNetwork | Overpass API | third-party-api | ข้อมูลถนน OSM |
| RoadNetwork | OSM cache | object-store | fallback และแคช |
| LiveData | iTIC API | third-party-api | เหตุจราจร |
| LiveData | Open-Meteo API | third-party-api | สภาพอากาศ |
| LiveData | TomTom Traffic API | third-party-api | flow และ incident |
| LiveData | In-memory TTL cache | cache | ข้อมูลสดชั่วคราว |
| LiveData | OTP CSV และ th-extra.json | object-store | สถิติกล้องและวันหยุด |
| RoutePlanner | OSRM public server | third-party-api | เส้นทางข้ามจังหวัด |
| SimulationEngine | In-memory job queue | queue | คิวงานจำลอง |
| AiAnalyst | OpenAI-compatible LLM | third-party-api | ข้อความภาษาไทย |
| CameraCatalog | iTIC camera API / HLS | third-party-api | กล้อง |
| ApiGateway | TLS certificate (self-signed) | other | HTTPS ใน LAN |
| WebApp | Nominatim | third-party-api | ค้นหาสถานที่ |
| WebApp | Map tile provider | third-party-api | พื้นหลังแผนที่ |

## Rationale

| Component | เหตุผลที่แยกเป็นส่วนของตัวเอง |
|---|---|
| RoadNetwork | ข้อมูลกราฟเปลี่ยนช้าและหลายส่วนใช้ร่วมกัน จึงแยกจากข้อมูลสดที่เปลี่ยนทุกนาที |
| LiveData | เป็นเจ้าของสถานะแหล่ง TTL ใบอนุญาต และป้ายสถานะไว้ที่เดียว (DD-Q2) และเป็นเจ้าของเหตุทุกชนิด (DD-Q3) |
| RoutePlanner | การคำนวณเส้นทางไม่มีสถานะ และเป็นแกนของ Epic 2–3 (DD-Q1) |
| Navigation | มีสถานะต่อ session และกฎเวลา (watch, timeout) ซึ่งเปลี่ยนบ่อยกว่าการคำนวณ (DD-Q1) |
| SimulationEngine | ตรรกะซับซ้อนที่สุด เขียนใหม่ทั้งหมด ต้องทำซ้ำได้ และทดสอบแยกได้ |
| AiAnalyst | มีขอบเขตความปลอดภัยของข้อมูลเฉพาะ (EvidenceBuilder, grounding) และพึ่งบริการภายนอกที่ไม่แน่นอน (DD-Q4, DD-Q5) |
| CameraCatalog | กฎ allow-list และความสดของภาพเฉพาะตัว เป็นงานที่ทำขนานกับส่วนอื่นได้ |
| Reporting | รูปแบบเอกสารเปลี่ยนตามผู้ใช้ ไม่กระทบตรรกะจำลอง |
| ApiGateway | รวมนโยบายข้ามทุกส่วน (rate limit, ป้าย, log) ไว้ที่เดียว |
| WebApp | ทีม FE และ UX/UI เป็นเจ้าของ ใช้ภาษาและวงจรการเปลี่ยนต่างจาก BE |
| Cli | ทางเข้าสำหรับทีมผู้ดูแลระบบที่ไม่ผ่าน HTTP |

**Alternatives Rejected:**
- รวม RoutePlanner กับ Navigation เป็นส่วนเดียว (DD-Q1 B)
- แยกส่วนข้อมูลสดตามแหล่ง (DD-Q2 B)
- ให้แกนจำลองเป็นเจ้าของเหตุที่ผู้ใช้ปักเอง (DD-Q3 B)
- ให้ส่วนอื่นส่งข้อมูลสรุปให้ AI โดย AI ไม่เรียกเครื่องมือ (DD-Q4 B, DD-Q5 B)

ดูรายละเอียดใน `decisions.md`
