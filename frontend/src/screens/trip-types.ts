// ชนิดของสัญญามาจาก src/api/app.ts (HD2) ไฟล์นี้มีเฉพาะชนิดของหน้าจอ
import type { LonLat, Place } from "@/api/app";

export type { LonLat, Place };

/** จุดต้นทางหรือปลายทางที่เลือกแล้ว: label ใช้แสดง lonlat อยู่ในหน่วยความจำเท่านั้น */
export interface Endpoint {
  label: string;
  lonlat: LonLat;
}

export type TripRequestResult = { kind: "trip"; tripId: string } | { kind: "job"; jobId: string };

/** ต้นทางและปลายทางของคำขอเดินทาง อยู่ในหน่วยความจำของ App เท่านั้น */
export interface TripEndpoints {
  from: Endpoint | null;
  to: Endpoint | null;
}
