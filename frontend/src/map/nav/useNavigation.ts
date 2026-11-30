import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { CreateTripResult, Policy, Trip } from "@/api/app";
import { inServiceArea } from "../incidents/pick-point";
import { NAV_TEXT } from "../strings";
import { cameraFor, type NavMode, type Viewport } from "./camera";
import { INITIAL_HEADING, nextHeading } from "./heading";
import { rerouteTrip } from "./reroute";
import {
  ACCURACY_LIMIT_M,
  hudFor,
  INITIAL_OFF_ROUTE,
  prepareRoute,
  progressOn,
  stepOffRoute,
  type HudData,
} from "./route-progress";
import { useWatchPosition } from "./useWatchPosition";
type MapLike = Pick<MapRef, "on" | "off" | "easeTo" | "getZoom" | "getContainer">;
export interface NavigationOptions {
  /** จาก onHandle ของ MapPanel */
  map: MapLike | null;
  trip: Trip | null;
  policy: Policy | null;
  /** ได้ผลของ POST /trips ใหม่หลังหลุดเส้น ส่งต่อให้ useTripResult().start */
  onRerouted?: (result: CreateTripResult) => void;
  /** ใช้ในเทสต์ */
  geolocation?: Pick<Geolocation, "watchPosition" | "clearWatch">;
  secure?: boolean;
  client?: Parameters<typeof rerouteTrip>[2];
  now?: () => number;
}
export type RerouteState = "idle" | "busy" | "failed";
/** เวลาเดินทางทั้งเส้นของแบบจำลอง: estimatedS ของเส้นที่ได้ ถ้าไม่มีใช้ freeFlowS */
function modelSeconds(trip: Trip, policy: Policy | null): number {
  const c = policy?.candidates.find((x) => x.id === trip.route.id);
  return c?.estimatedS ?? c?.freeFlowS ?? trip.route.freeFlowS;
}
/** ส่วนของแผนที่ที่ถูกบัง: แผงล่าง (MapBottomSheet ในกรอบ) และ HUD ที่ลอยด้านบน (overlay ของ MapPanel) */
export function viewportOf(map: MapLike): Viewport {
  const el = map.getContainer();
  const box = el.getBoundingClientRect();
  const region = el.closest('[role="region"]');
  const top = region?.querySelector('[data-testid="map-bottom-sheet"]')?.getBoundingClientRect().top;
  const hud = region?.querySelector('[data-testid="map-overlay"]')?.getBoundingClientRect().bottom;
  return {
    heightPx: el.clientHeight || box.height,
    obscuredBottomPx: top === undefined ? 0 : Math.max(0, box.bottom - top),
    obscuredTopPx: hud === undefined ? 0 : Math.max(0, hud - box.top),
  };
}
const EASE_MS = 600;
/**
 * นำทางตามทริป (FE5): ติดตามตำแหน่งเมื่อผู้ใช้กดเริ่ม ขยับกล้อง 2D/3D ตามผู้ใช้
 * ลาก หมุน หรือเอียงแผนที่ด้วยมือ = หยุดตามจนกด resume หลุดเส้น 3 จุดติด = ขอทริปใหม่ (ไม่เกินนาทีละครั้ง)
 * ตำแหน่งอยู่ในหน่วยความจำเท่านั้น ไม่ log
 */
export function useNavigation({
  map,
  trip,
  policy,
  onRerouted,
  geolocation,
  secure,
  client,
  now = Date.now,
}: NavigationOptions) {
  const watch = useWatchPosition(geolocation ?? globalThis.navigator?.geolocation, secure ?? globalThis.isSecureContext ?? true);
  const [mode, setMode] = useState<NavMode>("2d");
  const [following, setFollowing] = useState(true);
  const [reroute, setReroute] = useState<RerouteState>("idle");
  const [heading, setHeading] = useState<number | null>(null);
  const headingRef = useRef(INITIAL_HEADING);
  const offRef = useRef(INITIAL_OFF_ROUTE);
  const latest = useRef({ onRerouted, client, now, trip });
  useEffect(() => {
    latest.current = { onRerouted, client, now, trip };
  });
  // ใช้รหัสแทนตัวออบเจ็กต์: render ใหม่ที่ได้ออบเจ็กต์ใหม่ของทริปเดิมต้องไม่คำนวณซ้ำ ไม่เช่นนั้นจุดเดียวถูกนับหลายครั้ง
  const tripKey = trip ? `${trip.id}:${trip.route.id}:${policy?.id ?? ""}` : "";
  const route = useMemo(
    () => (trip ? prepareRoute(trip.route.geometry.coordinates, modelSeconds(trip, policy), trip.route.steps) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ผูกกับรหัสของทริปและนโยบาย (ดูด้านบน)
    [tripKey],
  );
  // ทริปใหม่ (หลังขอเส้นใหม่): เริ่มนับการหลุดเส้นใหม่ แต่คงเวลาที่ขอครั้งล่าสุดไว้เพื่อจำกัดความถี่
  useEffect(() => {
    offRef.current = { ...offRef.current, count: 0 };
  }, [tripKey]);
  const fix = watch.fix;
  const progress = useMemo(() => (route && fix ? progressOn(route, fix.lonlat) : null), [route, fix]);
  const accurate = fix !== null && fix.accuracyM <= ACCURACY_LIMIT_M;
  const outOfArea = fix !== null && !inServiceArea(fix.lonlat);
  // ทุกจุดใหม่: ทิศ และการหลุดเส้น
  useEffect(() => {
    if (!fix) return;
    headingRef.current = nextHeading(headingRef.current, fix.lonlat, progress?.roadBearing ?? null);
    setHeading(headingRef.current.heading);
    if (!progress) return;
    const step = stepOffRoute(offRef.current, progress.onRoute, accurate && !outOfArea, latest.current.now());
    offRef.current = step.state;
    const current = latest.current.trip;
    // ไม่มีผู้รับทริปใหม่ = ไม่ยกเลิกทริปเดิม (ไม่เช่นนั้นผู้ใช้จะเหลือทริปที่ถูกยกเลิก)
    if (!step.reroute || !current || !latest.current.onRerouted) return;
    setReroute("busy");
    rerouteTrip(current, fix.lonlat, latest.current.client)
      .then((r) => {
        setReroute("idle");
        latest.current.onRerouted?.(r);
      })
      .catch(() => setReroute("failed"));
  }, [fix, progress, accurate, outOfArea]);
  // กล้องตามผู้ใช้
  useEffect(() => {
    if (!map || !fix || !following || !watch.watching) return;
    const cam = cameraFor(mode, fix.lonlat, heading, map.getZoom(), viewportOf(map));
    map.easeTo({ ...cam, duration: EASE_MS });
  }, [map, fix, following, mode, heading, watch.watching]);
  // ผู้ใช้ขยับแผนที่เอง: หยุดตาม (เหตุการณ์จากโค้ดไม่มี originalEvent)
  useEffect(() => {
    if (!map || !watch.watching) return;
    const byUser = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) setFollowing(false);
    };
    const events = ["dragstart", "rotatestart", "pitchstart"] as const;
    for (const ev of events) map.on(ev, byUser as never);
    return () => {
      for (const ev of events) map.off(ev, byUser as never);
    };
  }, [map, watch.watching]);
  const start = useCallback(() => {
    headingRef.current = INITIAL_HEADING;
    offRef.current = { ...INITIAL_OFF_ROUTE, lastRerouteAt: offRef.current.lastRerouteAt };
    setHeading(null);
    setReroute("idle");
    setFollowing(true);
    watch.start();
  }, [watch]);
  const stop = useCallback(() => {
    watch.stop();
    headingRef.current = INITIAL_HEADING;
    setHeading(null);
    setReroute("idle");
    // กลับเป็นมุมมองปกติ
    map?.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: EASE_MS });
  }, [map, watch]);
  const hud: HudData | null = route && progress ? hudFor(route, progress.alongM, NAV_TEXT.followRoute) : null;
  const notices: string[] = [];
  if (watch.error) notices.push(NAV_TEXT.status[watch.error]);
  if (fix && !accurate) notices.push(NAV_TEXT.status.inaccurate);
  if (outOfArea) notices.push(NAV_TEXT.status.outOfArea);
  if (reroute === "busy") notices.push(NAV_TEXT.rerouting);
  if (reroute === "failed") notices.push(NAV_TEXT.rerouteFailed);
  return {
    /** กำลังนำทาง (กดเริ่มแล้วและยังไม่หยุด) */
    active: watch.watching,
    start,
    stop,
    mode,
    setMode,
    following,
    resume: () => setFollowing(true),
    position: fix?.lonlat ?? null,
    heading,
    onRoute: progress?.onRoute ?? null,
    hud,
    notices,
    reroute,
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
