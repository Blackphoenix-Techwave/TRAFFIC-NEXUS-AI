import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, waitForJob, type Job, type Policy, type Trip } from "@/api/app";
import { clearTripId, loadTripId, saveTripId } from "./trip-session";
import type { TripRequestResult } from "./trip-types";

export type TripResultState =
  | { status: "idle" }
  | { status: "deciding"; job: Job | null }
  | { status: "ready"; trip: Trip; policy: Policy | null }
  | { status: "error"; error: unknown; retry: () => void };

/**
 * ผลของคำขอเดินทาง (UX3): รอ job (แสดง trace สด) แล้วโหลด trip + policy
 * เปิดหน้าใหม่แล้วโหลดทริปเดิมจาก tripId ใน sessionStorage (ไม่มีพิกัดในเครื่อง)
 */
export function useTripResult() {
  const [state, setState] = useState<TripResultState>({ status: "idle" });
  const run = useRef<AbortController | null>(null);

  const loadTrip = useCallback(async (tripId: string, signal: AbortSignal) => {
    const { trip, policy } = await api.trip(tripId);
    if (signal.aborted) return;
    saveTripId(trip.id);
    setState({ status: "ready", trip, policy });
  }, []);

  const start = useCallback(
    (result: TripRequestResult) => {
      run.current?.abort();
      const controller = new AbortController();
      run.current = controller;
      const { signal } = controller;
      const fail = (error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ status: "error", error, retry: () => start(result) });
      };
      if (result.kind === "trip") {
        setState({ status: "deciding", job: null });
        loadTrip(result.tripId, signal).catch(fail);
        return;
      }
      setState({ status: "deciding", job: null });
      waitForJob(
        result.jobId,
        (job) => {
          if (!signal.aborted) setState({ status: "deciding", job });
        },
        signal,
      )
        .then((job) => {
          if (signal.aborted) return;
          if (job.status === "failed" || !job.tripId) {
            const code = job.error?.code ?? "INTERNAL";
            throw new ApiError(code, job.error?.message ?? "", 0);
          }
          return loadTrip(job.tripId, signal);
        })
        .catch(fail);
    },
    [loadTrip],
  );

  // เปิดหน้าใหม่: โหลดทริปเดิม ถ้าหาไม่พบ (หมดอายุ) ล้าง tripId ทิ้ง
  useEffect(() => {
    const saved = loadTripId();
    if (!saved) return;
    const controller = new AbortController();
    run.current = controller;
    setState({ status: "deciding", job: null });
    loadTrip(saved, controller.signal).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      clearTripId();
      if (error instanceof ApiError && error.code === "NOT_FOUND") setState({ status: "idle" });
      else setState({ status: "error", error, retry: () => start({ kind: "trip", tripId: saved }) });
    });
    return () => controller.abort();
  }, [loadTrip, start]);

  useEffect(() => () => run.current?.abort(), []);

  return { state, start };
}
