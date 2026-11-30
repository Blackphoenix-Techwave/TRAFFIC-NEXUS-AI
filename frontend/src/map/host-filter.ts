// ตัวกรองคำขอแผนที่: อนุญาตเฉพาะผู้ให้ไทล์สองโฮสต์และต้นทางของระบบ
// MapLibre ไม่มีค่าคืนสำหรับปฏิเสธ (คืนค่าว่างแล้วจะขอ URL เดิม) จึงคืนโปรโตคอลภายในเสมอ ไม่มีส่วนใดของ URL เดิม
import { logger } from "./logger";

import { MAP_HOSTS } from "./styles";

export const BLOCKED_PROTOCOL = "tn-blocked";
export const BLOCKED_URL = `${BLOCKED_PROTOCOL}://rejected`;

export function isAllowedMapUrl(url: string, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "blob:") {
    return false;
  }
  if (parsed.origin === origin) return true;
  return parsed.protocol === "https:" && parsed.port === "" && MAP_HOSTS.includes(parsed.hostname);
}

export function createMapHostFilter(origin: string = window.location.origin) {
  return (url: string): { url: string } => {
    if (isAllowedMapUrl(url, origin)) return { url };
    logger.warn("map.blocked-request", "E-UI-MAP-BLOCKED-HOST");
    return { url: BLOCKED_URL };
  };
}

type Registry = { addProtocol(name: string, handler: () => Promise<never>): void };

/** ตัวรับของโปรโตคอลภายใน: ล้มทันทีด้วยรหัส ไม่ออกเครือข่าย */
export function registerBlockedProtocol(maplibre: Registry): void {
  maplibre.addProtocol(BLOCKED_PROTOCOL, () => Promise.reject(new Error("E-UI-MAP-BLOCKED-HOST")));
}
