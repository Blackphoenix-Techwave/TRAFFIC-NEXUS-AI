// __TN_FIXTURE__ ข้อมูลปลอมของเทสต์เท่านั้น ห้าม import จากโค้ดจริง
import type { PolicyCandidate } from "../routes/types";
const line = (n: number): PolicyCandidate["geometry"] => ({
  type: "LineString",
  coordinates: [
    [100.5 + n * 0.01, 13.7],
    [100.52 + n * 0.01, 13.72],
    [100.54 + n * 0.01, 13.75],
  ],
});
export function candidate(id: PolicyCandidate["id"], extra: Partial<PolicyCandidate> = {}): PolicyCandidate {
  const n = Number(id.slice(1));
  return {
    id,
    geometry: line(n),
    distanceM: 12300 + n * 100,
    freeFlowS: 1200,
    roadNames: [`__TN_FIXTURE__ ถนน ${id}`],
    overlapPct: 0,
    evidenceIds: [],
    activeTrips: 0,
    delayFactor: 1.2,
    estimatedS: 1440,
    share: 50,
    appliedShare: 50,
    ...extra,
  };
}
export const FIXTURE_CANDIDATES: PolicyCandidate[] = [
  candidate("r1", { share: 50, appliedShare: 50 }),
  candidate("r2", { share: 30, appliedShare: 40, estimatedS: 1500 }),
  candidate("r3", { share: 20, appliedShare: 10 }),
  candidate("r4", { share: 0, appliedShare: 0, estimatedS: 2000 }),
];
