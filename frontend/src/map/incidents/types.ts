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
  /** ถนนใกล้สุดภายใน 60 ม. จาก BE5 อาจผิดฝั่งหรือเป็นซอยข้าง จึงแสดงว่า "ใกล้" เสมอ null = ไม่ทราบ */
  roadName: string | null;
}
/**
 * เหตุหนึ่งรายการจาก `GET /api/incidents` (backend/tn/city/incidents.py) รับเป็น unknown แล้วตรวจเอง
 * Incident = {id, source: itic|user, status, kind, lonlat, textTh, observedAt, ageS, roadName, unconfirmed, labels, triage}
 */
const KIND_TH: Record<string, string> = {
  accident: "อุบัติเหตุ",
  roadclosed: "ปิดถนน",
  diversion: "เบี่ยงจราจร",
  flood: "น้ำท่วม",
  construction: "ก่อสร้าง",
  brokendown: "รถเสีย",
  checkpoint: "ด่านตรวจ",
  jam: "รถติด",
  event: "จัดงาน/กิจกรรม",
  warning: "ระวัง",
  information: "ข่าวสารจราจร",
  other: "เหตุอื่น ๆ",
};
/** ชนิดที่ `IncidentPin` ของคลังมี 4 แบบ ชนิดอื่นใช้ jam ตามที่คลังทำกับ other */
const PIN_KIND: Record<string, PinKind> = {
  accident: "accident",
  flood: "flood",
  construction: "construction",
  roadclosed: "construction",
  diversion: "construction",
};
/** ข้อความเมื่อยังไม่รู้ชนิด (รายงานผู้ใช้ที่ AI ยังไม่คัดกรอง) */
export const UNKNOWN_KIND_TH = "รายงานจากผู้ใช้";
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
/**
 * แปลงเหตุจาก API เป็นหมุด คืน null เมื่อข้อมูลผิดรูปหรือผู้ใช้ถูกคัดกรองทิ้ง (status = dismissed)
 * BE5 ส่ง dismissed มาด้วยและให้ฝั่งแสดงผลกรองเอง
 */
export function fromApiIncident(raw: unknown): MapIncident | null {
  if (!isObject(raw)) return null;
  const { id, source, status, kind, lonlat, textTh, observedAt, unconfirmed, roadName } = raw;
  if (typeof id !== "string" || id === "") return null;
  if (source !== "itic" && source !== "user") return null;
  if (status === "dismissed") return null;
  if (!Array.isArray(lonlat) || lonlat.length !== 2) return null;
  const [lon, lat] = lonlat;
  if (!finite(lon) || !finite(lat)) return null;
  const code = typeof kind === "string" ? kind : "";
  return {
    id,
    source,
    kind: PIN_KIND[code] ?? "jam",
    // iTIC ส่งชนิดนอกตารางมาได้ (เช่น fire) ไม่แต่งชื่อชนิดให้ แสดงเป็นเหตุอื่น ๆ
    kindTh: KIND_TH[code] ?? (source === "itic" ? KIND_TH.other : UNKNOWN_KIND_TH),
    title: typeof textTh === "string" ? textTh : "",
    at: [lon, lat],
    observedAt: typeof observedAt === "string" ? observedAt : "",
    confirmed: unconfirmed === false,
    roadName: typeof roadName === "string" && roadName.trim() !== "" ? roadName.trim() : null,
  };
}
export function fromApiIncidents(raw: unknown): MapIncident[] {
  return (Array.isArray(raw) ? raw : []).map(fromApiIncident).filter((i): i is MapIncident => i !== null);
}
