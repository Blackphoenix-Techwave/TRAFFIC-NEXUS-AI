import { useEffect, useRef, useState } from "react";
import { api } from "@/api/app";
import { fromApiIncidents } from "./types";
import type { MapIncident } from "./types";
/** iTIC แคชฝั่ง backend 60 วินาที ถามถี่กว่านี้ไม่ได้ข้อมูลใหม่ */
export const INCIDENT_POLL_MS = 60_000;
export type IncidentsStatus = "loading" | "ok" | "error";
export interface IncidentsState {
  incidents: MapIncident[];
  status: IncidentsStatus;
  /** true เมื่อฟีด iTIC ล่มและ backend ส่งสำเนาเก่าให้ ต้องบอกผู้ใช้ */
  iticStale: boolean;
  /** `itic.status` เป็น "unavailable" (ฟีดล่มและไม่มีสำเนา) หมุดผู้ใช้ยังแสดงตามปกติ */
  iticDown: boolean;
}
interface Response {
  incidents?: unknown;
  itic?: { status?: unknown; stale?: unknown } | null;
}
const EMPTY: IncidentsState = { incidents: [], status: "loading", iticStale: false, iticDown: false };
/**
 * ดึงเหตุจาก `GET /api/incidents` ทุก 60 วินาที หยุดเมื่อเลิกใช้ ล้มเหลวคงหมุดชุดล่าสุดไว้
 * และบอกสถานะ `error` (ไม่ส่งข้อความผิดพลาดดิบออกไป) ไม่ log อะไร
 */
export function useIncidents(
  fetcher: () => Promise<Response> = api.incidents as () => Promise<Response>,
  intervalMs = INCIDENT_POLL_MS,
): IncidentsState {
  const [state, setState] = useState<IncidentsState>(EMPTY);
  const load = useRef(fetcher);
  useEffect(() => {
    load.current = fetcher;
  });
  useEffect(() => {
    let alive = true;
    const run = () => {
      load.current().then(
        (res) => {
          if (!alive) return;
          const itic = res.itic ?? null;
          setState({
            incidents: fromApiIncidents(res.incidents),
            status: "ok",
            iticStale: itic?.stale === true,
            iticDown: itic?.status === "unavailable",
          });
        },
        () => {
          if (alive) setState((prev) => ({ ...prev, status: "error" }));
        },
      );
    };
    run();
    const id = window.setInterval(run, intervalMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [intervalMs]);
  return state;
}
