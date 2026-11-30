// รูปแบบของ GET /distribution จาก HD5 (backend/tn/allocator.py: AIPlanner.view)
// src/api/app.ts คืน unknown สำหรับ endpoint นี้ จึงประกาศชนิดของหน้าจอไว้ที่นี่
// เมื่อ Head เพิ่มชนิดใน app.ts แล้วให้ใช้จากที่นั่นแทน
import type { Evidence, Policy } from "@/api/app";

export interface Counts {
  user: number;
  simulated: number;
}

export interface CorridorCandidate {
  id: string;
  share: number;
  appliedShare: number;
  delayFactor?: number;
  estimatedS?: number;
  reasonTh?: string | null;
  reasonHidden?: boolean;
  roadNames?: string[] | null;
  distanceM?: number | null;
  freeFlowS?: number | null;
  assigned: Counts;
  active: Counts;
}

export interface CorridorView {
  id: string;
  policyId: string | null;
  decidedAt: string | null;
  validUntil: string | null;
  expired: boolean;
  trigger: string | null;
  summaryTh: string | null;
  summaryHidden?: boolean;
  adjustments: string[];
  evidence: Evidence[];
  sources: Policy["sources"];
  candidates: CorridorCandidate[];
  activeTrips: Counts;
  lastError: string | null;
  deciding: boolean;
}

export interface DistributionView {
  enabled: boolean;
  modelCalls: number;
  corridors: CorridorView[];
  noteTh?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** ตรวจรูปแบบขั้นต่ำ: ผิดรูปแบบไม่แสดงค่าเดา */
export function parseDistribution(data: unknown): DistributionView | null {
  if (!isObj(data) || typeof data.enabled !== "boolean" || !Array.isArray(data.corridors)) {
    return null;
  }
  const corridors = data.corridors.filter(
    (c): c is CorridorView =>
      isObj(c) && typeof c.id === "string" && Array.isArray(c.candidates) && isObj(c.activeTrips),
  );
  return {
    enabled: data.enabled,
    modelCalls: typeof data.modelCalls === "number" ? data.modelCalls : 0,
    corridors: corridors.map((c) => ({
      ...c,
      adjustments: Array.isArray(c.adjustments) ? c.adjustments : [],
      evidence: Array.isArray(c.evidence) ? c.evidence : [],
      sources: Array.isArray(c.sources) ? c.sources : [],
    })),
    noteTh: typeof data.noteTh === "string" ? data.noteTh : undefined,
  };
}
