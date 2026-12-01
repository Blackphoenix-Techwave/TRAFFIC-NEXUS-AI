import { useEffect, useRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { LonLat } from "../routes/types";
/** พื้นที่บริการ [west, south, east, north] ตาม docs/contract/API.md */
export const SERVICE_AREA = [100.32, 13.49, 100.94, 13.96] as const;
export const LONG_PRESS_MS = 500;
/** นิ้วขยับเกินระยะนี้ (px) ถือว่าลากแผนที่ ไม่ใช่กดค้าง */
export const MOVE_TOLERANCE_PX = 10;
/** ช่วงที่ดักการคลิกหลังเลือกจุด กันนิ้วที่ปล่อยไปโดนปุ่มที่โผล่มาใต้นิ้ว (เช่น แผงฟอร์ม) */
export const CLICK_GUARD_MS = 500;
export function inServiceArea([lon, lat]: LonLat): boolean {
  const [w, s, e, n] = SERVICE_AREA;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}
export interface PickPointHandlers {
  /** ได้จุด [lon, lat] ที่เลือก (เฉพาะในพื้นที่บริการ) ส่งต่อให้ฟอร์มแจ้งเหตุ ห้าม log */
  onPick: (point: LonLat) => void;
  onOutOfArea?: (point: LonLat) => void;
}
/**
 * ทางเลือกแทนการกดค้างและคลิกขวา (WCAG 2.5.7): ใช้จุดกลางแผนที่ ผู้ใช้เลื่อนแผนที่ด้วยปุ่มหรือคีย์บอร์ดได้
 * จุดนอกพื้นที่บริการเรียก onOutOfArea เหมือนการเลือกด้วยท่าทาง ไม่มีแผนที่ = ไม่ทำอะไร
 */
/** ส่งจุดที่ได้มาแล้ว (เช่น ตำแหน่งของฉัน) ให้ผู้เลือกจุด ตรวจพื้นที่บริการแบบเดียวกับการกดค้าง */
export function pickAt(point: LonLat, handlers: PickPointHandlers): void {
  if (inServiceArea(point)) handlers.onPick(point);
  else handlers.onOutOfArea?.(point);
}
export function pickCenter(
  map: { getCenter: () => { lng: number; lat: number } } | null,
  handlers: PickPointHandlers,
): void {
  if (!map) return;
  const c = map.getCenter();
  pickAt([c.lng, c.lat], handlers);
}
interface TouchLike {
  lngLat: { lng: number; lat: number };
  points?: { x: number; y: number }[];
  originalEvent?: { preventDefault?: () => void };
}
/**
 * เลือกจุดแจ้งเหตุบนแผนที่ด้วยการกดค้าง (มือถือ) หรือคลิกขวา (desktop)
 * กดค้างแล้วลากหรือใช้สองนิ้วไม่นับ และหลังเลือกจุดจะดักการคลิก 0.5 วินาที
 * ส่ง `map` จาก `onHandle` ของ `MapPanel`
 */
export function usePickPoint(map: MapRef | null, handlers: PickPointHandlers): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (!map) return;
    let timer: number | undefined;
    let start: { x: number; y: number } | undefined;
    let guardUntil = 0;
    const pick = (p: { lng: number; lat: number }) => {
      guardUntil = Date.now() + CLICK_GUARD_MS;
      const point: LonLat = [p.lng, p.lat];
      if (inServiceArea(point)) latest.current.onPick(point);
      else latest.current.onOutOfArea?.(point);
    };
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
      start = undefined;
    };
    const onTouchStart = (e: TouchLike) => {
      cancel();
      if ((e.points?.length ?? 1) !== 1) return;
      start = e.points?.[0];
      const at = { ...e.lngLat };
      timer = window.setTimeout(() => {
        timer = undefined;
        pick(at);
      }, LONG_PRESS_MS);
    };
    const onTouchMove = (e: TouchLike) => {
      const p = e.points?.[0];
      if ((e.points?.length ?? 1) !== 1) return cancel();
      if (start && p && Math.hypot(p.x - start.x, p.y - start.y) > MOVE_TOLERANCE_PX) cancel();
    };
    const onContextMenu = (e: TouchLike) => {
      e.originalEvent?.preventDefault?.();
      // เบราว์เซอร์บางตัวยิง contextmenu หลังกดค้างซ้ำกับตัวจับเวลา
      if (Date.now() < guardUntil) return;
      cancel();
      pick(e.lngLat);
    };
    const swallowClick = (ev: Event) => {
      if (Date.now() >= guardUntil) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    map.on("touchstart", onTouchStart as never);
    map.on("touchmove", onTouchMove as never);
    map.on("touchend", cancel);
    map.on("touchcancel", cancel);
    map.on("dragstart", cancel);
    map.on("zoomstart", cancel);
    map.on("contextmenu", onContextMenu as never);
    window.addEventListener("click", swallowClick, true);
    return () => {
      cancel();
      map.off("touchstart", onTouchStart as never);
      map.off("touchmove", onTouchMove as never);
      map.off("touchend", cancel);
      map.off("touchcancel", cancel);
      map.off("dragstart", cancel);
      map.off("zoomstart", cancel);
      map.off("contextmenu", onContextMenu as never);
      window.removeEventListener("click", swallowClick, true);
    };
  }, [map]);
}
