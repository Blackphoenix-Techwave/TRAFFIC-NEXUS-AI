// ชนิดข้อมูลเหตุของแผนที่ รูปแบบข้อมูลจาก BE5 ยังปรับอยู่ ให้แก้เฉพาะไฟล์นี้เมื่อ BE5 เปลี่ยน
import type { LonLat } from "../routes/types";
export type IncidentSource = "itic" | "user";
export type PinKind = "accident" | "flood" | "construction" | "jam";
/** เหตุหนึ่งรายการที่ชั้นแผนที่ใช้ (ผ่านตัวแปลงจากข้อมูล API แล้ว) */
export interface MapIncident {
  id: string;
  source: IncidentSource;
  kind: PinKind;
  /** ชื่อประเภทเหตุภาษาไทย เช่น "อุบัติเหตุ" */
  kindTh: string;
  title: string;
  at: LonLat;
  /** เวลาเริ่มหรือเวลาที่รายงาน (ISO) ใช้คำนวณอายุ */
  observedAt: string;
  /** ผู้ใช้รายงานที่ยังไม่ยืนยัน = หมุดขอบประ */
  confirmed: boolean;
}
/** เหตุจาก iTIC ตาม `itic.events()` ใน backend/tn/modules/itic.py */
export interface IticEvent {
  id: string;
  icon: string;
  kind_th: string;
  title: string;
  lat: number;
  lon: number;
  startsAt: string;
}
/** การแจ้งของผู้ใช้ ตามสัญญา `POST /incidents {lonlat, text}` ฟิลด์ id/createdAt/confirmed เป็นสมมติฐาน รอ BE5 */
export interface UserReport {
  id: string;
  lonlat: LonLat;
  text: string;
  createdAt: string;
  confirmed?: boolean;
}
const ITIC_KIND: Record<string, PinKind> = {
  accident: "accident",
  flood: "flood",
  construction: "construction",
  roadclosed: "construction",
  diversion: "construction",
  jam: "jam",
};
const finite = (n: number) => Number.isFinite(n);
export function fromIticEvent(e: IticEvent): MapIncident | null {
  if (!finite(e.lat) || !finite(e.lon)) return null;
  return {
    id: `itic-${e.id}`,
    source: "itic",
    kind: ITIC_KIND[e.icon] ?? "jam",
    kindTh: e.kind_th,
    title: e.title,
    at: [e.lon, e.lat],
    observedAt: e.startsAt,
    // iTIC เป็นข้อมูลจากหน่วยงาน ไม่ใช่รายงานที่รอยืนยัน
    confirmed: true,
  };
}
export function fromUserReport(r: UserReport, kindTh: string): MapIncident | null {
  const [lon, lat] = r.lonlat;
  if (!finite(lon) || !finite(lat)) return null;
  return {
    id: `user-${r.id}`,
    source: "user",
    kind: "jam",
    kindTh,
    title: r.text,
    at: [lon, lat],
    observedAt: r.createdAt,
    confirmed: r.confirmed === true,
  };
}
