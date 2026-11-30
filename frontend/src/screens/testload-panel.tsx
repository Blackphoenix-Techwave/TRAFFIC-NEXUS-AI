import { useId, useState } from "react";
import { ApiError, api, waitForJob } from "@/api/app";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { ErrorText } from "@/ui/components/display-parts";
import { Button } from "@/ui/primitives/button";
import { Input } from "@/ui/primitives/input";
import { PlaceField } from "./place-field";
import { SCREEN_STRINGS } from "./strings";
import { tripErrorMessage } from "./trip-api";
import type { Endpoint } from "./trip-types";
import { staffErrorMessage } from "./use-distribution";

const T = SCREEN_STRINGS.demo.testload;
export const TESTLOAD_MAX = 100;

const isPinError = (e: unknown) =>
  e instanceof ApiError && (e.code === "PIN_REQUIRED" || e.code === "PIN_INVALID");

function message(e: unknown): string {
  if (e instanceof ApiError && e.code === "OUT_OF_AREA") return tripErrorMessage(e);
  return staffErrorMessage(e);
}

/**
 * ฟอร์มคำขอทดสอบ (UX5 ข้อ 1): ต้นทาง ปลายทาง จำนวน 1–100 ป้าย SIMULATED ถาวร และปุ่มล้าง
 * ผลจาก job แสดงเป็นข้อความธรรมดา
 */
export function TestloadPanel({
  pin,
  onOperatorError,
  onChanged,
}: {
  pin: string | null;
  onOperatorError: (e: unknown) => void;
  /** เรียกหลังสร้างหรือล้าง ให้หน้าเจ้าหน้าที่โหลดการกระจายใหม่ */
  onChanged?: () => void;
}) {
  const [from, setFrom] = useState<Endpoint | null>(null);
  const [to, setTo] = useState<Endpoint | null>(null);
  const [count, setCount] = useState("10");
  const [busy, setBusy] = useState<"create" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const countId = useId();
  const countErrorId = useId();
  const n = Number(count);
  const countOk = Number.isInteger(n) && n >= 1 && n <= TESTLOAD_MAX;

  const fail = (e: unknown) => {
    if (isPinError(e)) onOperatorError(e);
    setError(message(e));
  };

  const create = async () => {
    if (!from || !to) {
      setError(T.needPoints);
      return;
    }
    if (!countOk) return;
    setBusy("create");
    setError(null);
    setResult(null);
    try {
      const res = (await api.testload(from.lonlat, to.lonlat, n, pin ?? undefined)) as {
        jobId?: unknown;
      };
      if (typeof res?.jobId !== "string") throw new ApiError("INTERNAL", "", 200);
      const job = await waitForJob(res.jobId);
      if (job.status === "failed") {
        throw new ApiError(job.error?.code ?? "INTERNAL", job.error?.message ?? "", 0);
      }
      const note = job.trace.find((t) => t.step === "testload")?.noteTh;
      setResult(note ?? T.done);
      onChanged?.();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const clear = async () => {
    setBusy("clear");
    setError(null);
    setResult(null);
    try {
      const { removed } = await api.clearTestload(pin ?? undefined);
      setResult(`${T.cleared} ${removed} ${T.items}`);
      onChanged?.();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby="testload-h"
      data-testid="testload-panel"
      className="flex flex-col gap-3 rounded-xl border border-dashed border-sim bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="testload-h" className="text-h3 font-semibold">
          {T.heading}
        </h3>
        {/* ป้าย SIMULATED ถาวร ไม่ขึ้นกับผล */}
        <DataStatusBadge kind="SIMULATED" asOf={new Date().toISOString()} badgeScope="owner" />
      </div>
      <p className="text-body-sm text-subtle-foreground">{T.note}</p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <PlaceField
          label={T.from}
          placeholder={T.placeholder}
          value={from}
          onChange={setFrom}
          changeText={T.change}
        />
        <PlaceField
          label={T.to}
          placeholder={T.placeholder}
          value={to}
          onChange={setTo}
          changeText={T.change}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={countId} className="text-body-sm font-medium">
            {T.count}
          </label>
          <Input
            id={countId}
            type="number"
            inputMode="numeric"
            min={1}
            max={TESTLOAD_MAX}
            step={1}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            aria-invalid={countOk ? undefined : true}
            aria-describedby={countOk ? undefined : countErrorId}
            className="w-32"
          />
          {countOk ? null : <ErrorText id={countErrorId}>{T.countInvalid}</ErrorText>}
        </div>
        {error ? <ErrorText>{error}</ErrorText> : null}
        {result ? (
          <p role="status" className="text-body-sm font-medium">
            {result}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={!countOk || busy !== null}
            loading={busy === "create"}
            loadingText={T.submitting}
          >
            {T.submit}
          </Button>
          <Button
            type="button"
            variant="destructive-outline"
            disabled={busy !== null}
            loading={busy === "clear"}
            loadingText={T.clearing}
            onClick={() => void clear()}
          >
            {T.clear}
          </Button>
        </div>
      </form>
    </section>
  );
}
