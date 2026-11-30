// ข้อมูลปลอมสำหรับเทสต์เท่านั้น (AGENTS.md: ข้อมูลปลอมใช้ได้เฉพาะในไฟล์เทสต์)
import { vi } from "vitest";
import type { Job, Policy, Route, Trip } from "@/api/app";

// jsdom ไม่มี ResizeObserver ซึ่ง RadioGroup ของ Radix ใช้
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const line = { type: "LineString" as const, coordinates: [[100.5, 13.7], [100.6, 13.8]] as [number, number][] };

export const ROUTE_R1: Route = {
  id: "r1",
  geometry: line,
  distanceM: 14200,
  freeFlowS: 1560,
  roadNames: ["ทางด่วน"],
  overlapPct: 0,
};

export function makeTrip(over: Partial<Trip> = {}): Trip {
  return {
    id: "trip-1",
    source: "user",
    status: "active",
    distributed: true,
    policyId: "pol-1",
    route: ROUTE_R1,
    reasonTh: "ทางด่วนเร็วกว่าและ ถ.สายกลางมีอุบัติเหตุ",
    labels: ["LIVE"],
    createdAt: "2026-11-30T05:00:00Z",
    expiresAt: "2026-11-30T06:00:00Z",
    suggestion: null,
    ...over,
  };
}

export function makePolicy(over: Partial<Policy> = {}): Policy {
  return {
    id: "pol-1",
    corridorId: "c1",
    createdAt: "2026-11-30T05:00:00Z",
    validUntil: "2026-11-30T05:10:00Z",
    by: "ai",
    candidates: [
      { ...ROUTE_R1, evidenceIds: ["e1"], activeTrips: 3, delayFactor: 1.1, estimatedS: 1700, share: 70, appliedShare: 70 },
      {
        ...ROUTE_R1,
        id: "r2",
        roadNames: ["ถ.สายกลาง"],
        distanceM: 11800,
        evidenceIds: ["e1"],
        activeTrips: { user: 1, simulated: 2 },
        delayFactor: 1.6,
        estimatedS: 2800,
        share: 30,
        appliedShare: 30,
      },
    ],
    summaryTh: "กระจายไปทางด่วนมากกว่า",
    adjustments: ["r3 ช้ากว่าเส้นดีสุดเกิน 25% จึงได้สัดส่วน 0"],
    evidence: [
      {
        id: "e1",
        kind: "incident",
        textTh: "อุบัติเหตุ ถ.สายกลาง",
        observedAt: "2026-11-30T04:55:00Z",
        ageS: 300,
        source: "iTIC",
        labels: ["LIVE"],
        unconfirmed: false,
      },
      {
        id: "e2",
        kind: "report",
        textTh: "ผู้ใช้แจ้งน้ำท่วม",
        observedAt: null,
        ageS: null,
        source: "ผู้ใช้",
        labels: [],
        unconfirmed: true,
      },
    ],
    sources: [
      { kind: "incident", status: "ok" },
      { kind: "camera", status: "unavailable", noteTh: "ไม่มีสิทธิ์ประมวลผลภาพ" },
      { kind: "weather", status: "stale" },
      { kind: "event", status: "none_nearby" },
    ],
    trigger: null,
    ...over,
  };
}

export function makeJob(over: Partial<Job> = {}): Job {
  return {
    id: "job-1",
    status: "done",
    kind: "decide",
    trace: [
      { step: "context", status: "done", atS: 0.1 },
      { step: "ai", status: "done", atS: 1.2 },
      { step: "bounds", status: "done", atS: 1.3 },
      { step: "assign", status: "done", atS: 1.4 },
    ],
    mode: "ai",
    tripId: "trip-1",
    policyId: "pol-1",
    ...over,
  };
}

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

/** fetch ปลอมตาม "METHOD /path" path ที่ไม่มีใน routes ตอบ 404 */
export function mockFetch(routes: Record<string, Handler>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const h = routes[key];
    return h
      ? h(init)
      : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
