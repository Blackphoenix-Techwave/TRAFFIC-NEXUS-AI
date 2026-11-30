import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Candidate, Policy, Route, Trip } from "@/api/app";
import { TripRouteLayers, tripRoutes } from "..";
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  return {
    Source: ({ id, children }: { id: string; children?: React.ReactNode }) =>
      React.createElement("div", { "data-testid": `source-${id}` }, children),
    Layer: () => null,
    Marker: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  };
});
// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์ ตามชนิดใน src/api/app.ts
const geometry = (n: number): Route["geometry"] => ({
  type: "LineString",
  coordinates: [[100.5 + n / 100, 13.7], [100.52 + n / 100, 13.75]],
});
const route = (id: string, n = 0): Route => ({
  id, geometry: geometry(n), distanceM: 12000, freeFlowS: 1200, roadNames: [`__TN_FIXTURE__ ${id}`], overlapPct: 0,
});
const cand = (id: string, extra: Partial<Candidate> = {}): Candidate => ({
  ...route(id, Number(id.slice(1))), evidenceIds: ["e1"], activeTrips: { user: 2, simulated: 3 },
  delayFactor: 1.2, estimatedS: 1440, share: 50, appliedShare: 50, ...extra,
});
const trip = (extra: Partial<Trip> = {}): Trip => ({
  id: "t1", source: "user", status: "active", distributed: true, policyId: "p1", route: route("r1"),
  reasonTh: "__TN_FIXTURE__", labels: ["SIMULATED"], createdAt: "2026-11-30T05:00:00Z",
  expiresAt: "2026-11-30T06:00:00Z", suggestion: null, ...extra,
});
const policy = (candidates: Candidate[]): Policy => ({
  id: "p1", corridorId: "c1", createdAt: "2026-11-30T05:00:00Z", validUntil: "2026-11-30T06:00:00Z", by: "ai",
  candidates, summaryTh: "", adjustments: [], evidence: [], sources: [], trigger: null,
});
describe("tripRoutes", () => {
  it("ใช้ผู้สมัครของ policy และนับทริปผู้ใช้รวมจำลอง", () => {
    const r = tripRoutes(trip(), policy([cand("r1"), cand("r2", { share: 30 })]));
    expect(r.candidates.map((c) => c.id)).toEqual(["r1", "r2"]);
    expect(r.candidates[0].activeTrips).toBe(5);
    expect(r).toMatchObject({ assignedId: "r1", distributed: true });
  });
  it("activeTrips ตัวเลขเดียวใช้ตามนั้น (สัญญารุ่นเก่า)", () => {
    expect(tripRoutes(trip(), policy([cand("r1", { activeTrips: 4 })])).candidates[0].activeTrips).toBe(4);
  });
  it("ไม่มี policy (AI ใช้ไม่ได้) ใช้เส้นเดียวของทริป ไม่มีสัดส่วนที่แต่งขึ้น", () => {
    const r = tripRoutes(trip({ distributed: false, policyId: null }), null);
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]).toMatchObject({ id: "r1", evidenceIds: [], activeTrips: 0 });
    expect(r.candidates[0].share).toBeUndefined();
    expect(r.candidates[0].appliedShare).toBeUndefined();
    expect(r.distributed).toBe(false);
  });
  it("เส้นที่ระบบจัดไม่อยู่ใน policy: เติมเส้นของทริปไว้หน้าสุด", () => {
    const r = tripRoutes(trip({ route: route("r3", 3) }), policy([cand("r1"), cand("r2")]));
    expect(r.candidates.map((c) => c.id)).toEqual(["r3", "r1", "r2"]);
  });
  it("ทิ้งเส้นที่วาดไม่ได้ (จุดน้อย พิกัดเสีย) ไม่ทำให้พัง", () => {
    const bad1 = cand("r2", { geometry: { type: "LineString", coordinates: [[100.5, 13.7]] } });
    const bad2 = cand("r3", { geometry: { type: "LineString", coordinates: [[Number.NaN, 1], [2, 3]] } });
    const bad3 = { ...cand("r4"), geometry: undefined } as unknown as Candidate;
    const r = tripRoutes(trip(), policy([cand("r1"), bad1, bad2, bad3]));
    expect(r.candidates.map((c) => c.id)).toEqual(["r1"]);
  });
  it("ไม่มีเส้นให้วาดเลยก็คืนรายการว่าง", () => {
    const broken = { ...route("r1"), geometry: { type: "LineString", coordinates: [] } } as Route;
    expect(tripRoutes(trip({ route: broken }), null).candidates).toEqual([]);
  });
});
describe("TripRouteLayers", () => {
  it("วาดทุกเส้นของ policy พร้อมป้ายสัดส่วนที่จัดจริง", () => {
    render(
      <TripRouteLayers
        trip={trip()}
        policy={policy([cand("r1", { appliedShare: 60 }), cand("r2", { appliedShare: 40 })])}
        selectedId="r2"
      />,
    );
    expect(screen.getByTestId("source-route-r1")).toBeInTheDocument();
    expect(screen.getByTestId("source-route-r2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ดูเส้น r1 60%" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ดูเส้น r2 40%" })).toHaveAttribute("aria-pressed", "true");
  });
  it("AI ใช้ไม่ได้: ป้ายมีแต่รหัส ไม่มีสัดส่วน แม้ policy จะมีค่ามา", () => {
    render(<TripRouteLayers trip={trip({ distributed: false })} policy={policy([cand("r1")])} />);
    expect(screen.getByRole("button", { name: "ดูเส้น r1" })).toHaveTextContent(/^r1$/);
  });
});
