import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, waitForJob } from "@/api/app";
import { parseDistribution, type DistributionView } from "./staff-types";
import { SCREEN_STRINGS } from "./strings";

const S = SCREEN_STRINGS.staff;
export const DISTRIBUTION_POLL_MS = 3000;

export function staffErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return S.error.server;
  switch (error.code) {
    case "PIN_REQUIRED":
      return S.pin.required;
    case "PIN_INVALID":
      return S.pin.invalid;
    case "STALE":
      return S.error.stale;
    case "NOT_FOUND":
      return S.error.notFound;
    case "RATE_LIMITED":
      return S.error.rateLimited;
    default:
      return error.status === 429 ? S.error.rateLimited : S.error.server;
  }
}

const isPinError = (e: unknown) =>
  e instanceof ApiError && (e.code === "PIN_REQUIRED" || e.code === "PIN_INVALID");

export type RefreshState = { status: "running" } | { status: "done" } | { status: "error"; message: string };

/**
 * ข้อมูลการกระจายสด (UX4): โหลด GET /distribution ทุก DISTRIBUTION_POLL_MS
 * PIN อยู่ในหน่วยความจำเท่านั้น ถ้า PIN ผิดจะล้างและหยุดเรียก ไม่ส่ง PIN ผิดซ้ำอัตโนมัติ
 */
export function useDistribution(intervalMs = DISTRIBUTION_POLL_MS) {
  const [pinRequired, setPinRequired] = useState<boolean | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [view, setView] = useState<DistributionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [refresh, setRefresh] = useState<Record<string, RefreshState>>({});
  const pinRef = useRef<string | null>(null);
  pinRef.current = pin;

  useEffect(() => {
    let alive = true;
    api
      .config()
      .then((c) => alive && setPinRequired(c.operatorPinRequired === true))
      // โหลด config ไม่ได้: ลองเรียกต่อ ถ้า server ต้องการ PIN จะตอบ PIN_REQUIRED
      .catch(() => alive && setPinRequired(false));
    return () => {
      alive = false;
    };
  }, []);

  const handleError = useCallback((e: unknown) => {
    if (isPinError(e)) {
      setPin(null);
      setView(null);
      setPinRequired(true);
      setPinError(staffErrorMessage(e));
      return;
    }
    setError(staffErrorMessage(e));
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api.distribution(pinRef.current ?? undefined);
      const parsed = parseDistribution(data);
      if (!parsed) throw new ApiError("INTERNAL", "", 200);
      setView(parsed);
      setError(null);
    } catch (e) {
      handleError(e);
    }
  }, [handleError]);

  const canLoad = pinRequired === false || (pinRequired === true && pin !== null);

  useEffect(() => {
    if (!canLoad) return;
    void load();
    const timer = setInterval(() => void load(), intervalMs);
    return () => clearInterval(timer);
  }, [canLoad, pin, load, intervalMs]);

  const submitPin = useCallback((value: string) => {
    const v = value.trim();
    if (!v) {
      setPinError(S.pin.required);
      return;
    }
    setPinError(null);
    setPin(v);
  }, []);

  const setEnabled = useCallback(
    async (enabled: boolean) => {
      setToggling(true);
      try {
        await api.setDistribution(enabled, pinRef.current ?? undefined);
        await load();
      } catch (e) {
        handleError(e);
      } finally {
        setToggling(false);
      }
    },
    [load, handleError],
  );

  const refreshCorridor = useCallback(
    async (id: string) => {
      setRefresh((r) => ({ ...r, [id]: { status: "running" } }));
      try {
        const { jobId } = await api.refreshCorridor(id, pinRef.current ?? undefined);
        const job = await waitForJob(jobId);
        if (job.status === "failed") {
          throw new ApiError(job.error?.code ?? "INTERNAL", job.error?.message ?? "", 0);
        }
        setRefresh((r) => ({ ...r, [id]: { status: "done" } }));
        await load();
      } catch (e) {
        if (isPinError(e)) handleError(e);
        setRefresh((r) => ({ ...r, [id]: { status: "error", message: staffErrorMessage(e) } }));
      }
    },
    [load, handleError],
  );

  return {
    /** PIN ที่ใช้อยู่ (หน่วยความจำเท่านั้น) สำหรับเครื่องมือ demo ของ UX5 */
    pin,
    /** ส่งข้อผิดพลาดจาก endpoint ของเจ้าหน้าที่อื่น เพื่อให้ PIN ผิดถูกล้างแบบเดียวกัน */
    onOperatorError: handleError,
    reload: load,
    needPin: pinRequired === true && pin === null,
    pinError,
    submitPin,
    view,
    error,
    toggling,
    setEnabled,
    refresh,
    refreshCorridor,
  };
}
