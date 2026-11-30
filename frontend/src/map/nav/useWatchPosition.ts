import { useCallback, useEffect, useRef, useState } from "react";
import type { LonLat } from "../routes/types";
export type WatchFailure = "denied" | "unavailable" | "timeout" | "unsupported" | "insecure";
export interface Fix {
  lonlat: LonLat;
  accuracyM: number;
  at: number;
}
export interface WatchState {
  watching: boolean;
  /** จุดล่าสุดจุดเดียว อยู่ในหน่วยความจำ ไม่เก็บย้อนหลัง ไม่ส่งออก ไม่ log */
  fix: Fix | null;
  error: WatchFailure | null;
}
const IDLE: WatchState = { watching: false, fix: null, error: null };
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;
type GeoLike = Pick<Geolocation, "watchPosition" | "clearWatch">;
/**
 * ติดตามตำแหน่งด้วย watchPosition เริ่มเมื่อเรียก start() เท่านั้น (ผู้ใช้กด) หยุดด้วย stop() หรือเมื่อเลิกใช้
 * ถูกปฏิเสธสิทธิ์ = หยุดเอง หมดเวลาหรือหาไม่ได้ = ยังติดตามต่อและบอกสถานะ
 */
export function useWatchPosition(
  geolocation: GeoLike | undefined = globalThis.navigator?.geolocation,
  secure: boolean = globalThis.isSecureContext ?? true,
) {
  const [state, setState] = useState<WatchState>(IDLE);
  const id = useRef<number | null>(null);
  const clear = useCallback(() => {
    if (id.current !== null) geolocation?.clearWatch(id.current);
    id.current = null;
  }, [geolocation]);
  const stop = useCallback(() => {
    clear();
    setState(IDLE);
  }, [clear]);
  const start = useCallback(() => {
    clear();
    if (!secure) return setState({ ...IDLE, error: "insecure" });
    if (!geolocation) return setState({ ...IDLE, error: "unsupported" });
    setState({ watching: true, fix: null, error: null });
    id.current = geolocation.watchPosition(
      (p) =>
        setState({
          watching: true,
          error: null,
          fix: { lonlat: [p.coords.longitude, p.coords.latitude], accuracyM: p.coords.accuracy, at: p.timestamp },
        }),
      (e) => {
        if (e.code === PERMISSION_DENIED) {
          clear();
          setState({ watching: false, fix: null, error: "denied" });
        } else {
          setState((s) => ({ ...s, error: e.code === TIMEOUT ? "timeout" : "unavailable" }));
        }
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15_000 },
    );
  }, [clear, geolocation, secure]);
  useEffect(() => clear, [clear]);
  return { ...state, start, stop };
}
