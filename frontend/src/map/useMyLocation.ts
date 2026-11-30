import { useCallback, useRef, useState } from "react";

import { logger } from "./logger";

import { requestLocation, type GeoPosition, type LocationFailure } from "./location";

export type LocationStatus = "locating" | LocationFailure;

/** ตำแหน่งของผู้ใช้อยู่ในหน่วยความจำของคอมโพเนนต์เท่านั้น ใช้วาดจุดและเลื่อนแผนที่ */
export function useMyLocation(request: typeof requestLocation = requestLocation) {
  const [me, setMe] = useState<GeoPosition>();
  const [status, setStatus] = useState<LocationStatus | null>(null);
  const latest = useRef(0);

  /** คืนตำแหน่งเมื่อสำเร็จ คืน null เมื่อล้มเหลวหรือมีการกดครั้งใหม่กว่าแล้ว */
  const locate = useCallback(async (): Promise<GeoPosition | null> => {
    const id = ++latest.current;
    setStatus("locating");
    const result = await request();
    if (id !== latest.current) return null;
    if (result.ok) {
      setMe(result.point);
      setStatus(null);
      return result.point;
    }
    // ถูกปฏิเสธสิทธิ์: ไม่แสดงตำแหน่งเก่าต่อ
    if (result.reason === "denied") setMe(undefined);
    setStatus(result.reason);
    logger.warn("location.error", `E-UI-LOC-${result.reason.toUpperCase()}`);
    return null;
  }, [request]);

  return { me, status, locate };
}
