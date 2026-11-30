// ชนิดข้อมูลตามสัญญา docs/contract/API.md (Candidate และ Policy.candidates)
// src/api/app.ts ยังไม่มี จึงประกาศไว้ที่นี่ เมื่อมีแล้วให้ใช้ type จากที่นั่นแทน
/** พิกัด [lon, lat] */
export type LonLat = [number, number];
export interface RouteGeometry {
  type: "LineString";
  coordinates: LonLat[];
}
/** รหัสผู้สมัครตามสัญญา: r1..r4 (ฝั่ง API ประกาศเป็น string) */
export type CandidateId = "r1" | "r2" | "r3" | "r4";
/** ผู้สมัครหนึ่งเส้นใน `policy.candidates` ฟิลด์จากการตัดสินของ AI เป็น optional เพราะ AI อาจใช้ไม่ได้ */
export interface PolicyCandidate {
  id: string;
  geometry: RouteGeometry;
  distanceM: number;
  freeFlowS: number;
  roadNames: string[];
  overlapPct: number;
  evidenceIds: string[];
  activeTrips: number;
  delayFactor?: number;
  estimatedS?: number;
  /** สัดส่วนที่ AI กำหนด (เปอร์เซ็นต์ จำนวนเต็ม) */
  share?: number;
  /** สัดส่วนที่ตัวคำนวณจัดจริงหลังตรวจกรอบ */
  appliedShare?: number;
  reasonTh?: string;
}
