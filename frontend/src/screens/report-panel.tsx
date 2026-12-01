import { useCallback, useEffect, useId, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { ApiError, api, type LonLat } from "@/api/app";
import { CenterMark, IncidentPins, MapPanel, PickedPoint, pickAt, pickCenter, useIncidents, usePickPoint } from "@/map";
import { INCIDENT_TEXT } from "@/map/strings";
import { ErrorText } from "@/ui/components/display-parts";
import { Button } from "@/ui/primitives/button";
import { Textarea } from "@/ui/primitives/textarea";
import { SCREEN_STRINGS } from "./strings";
import { tripErrorMessage } from "./trip-api";

const R = SCREEN_STRINGS.demo.report;
export const REPORT_TEXT_MAX = 300;
export const TRIAGE_POLL_MS = 3000;
/** หยุดถามผลคัดกรองหลังจากนี้ (ครั้ง) */
export const TRIAGE_POLL_MAX = 20;

type TriageStatus = keyof typeof R.status;

export interface Triage {
  status: TriageStatus;
  type: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** สถานะคัดกรองของรายงานหนึ่งรายการจาก GET /incidents */
export function triageOf(incidents: unknown, id: string): Triage {
  const list = isObj(incidents) && Array.isArray(incidents.incidents) ? incidents.incidents : [];
  const found = list.find((i) => isObj(i) && i.id === id);
  if (!isObj(found)) return { status: "unknown", type: null };
  const s = found.status;
  const status: TriageStatus =
    s === "pending_triage" || s === "triaged" || s === "dismissed" ? s : "unknown";
  const t = isObj(found.triage) && typeof found.triage.type === "string" ? found.triage.type : null;
  return { status, type: t };
}

export function reportError(e: unknown): string {
  if (e instanceof ApiError && e.code === "AI_UNAVAILABLE") return R.aiUnavailable;
  return tripErrorMessage(e);
}

/** ติดตามผลคัดกรองของ AI จนเสร็จหรือครบจำนวนครั้ง */
export function useTriage(id: string | null, intervalMs: number = TRIAGE_POLL_MS) {
  const [triage, setTriage] = useState<Triage | null>(null);
  useEffect(() => {
    if (!id) {
      setTriage(null);
      return;
    }
    let alive = true;
    let tries = 0;
    setTriage({ status: "pending_triage", type: null });
    const tick = async () => {
      tries += 1;
      try {
        const t = triageOf(await api.incidents(), id);
        if (!alive) return;
        setTriage(t);
        if (t.status === "triaged" || t.status === "dismissed") return;
      } catch {
        // โหลดไม่ได้ครั้งนี้: ลองรอบถัดไป
      }
      if (alive && tries < TRIAGE_POLL_MAX) timer = window.setTimeout(tick, intervalMs);
    };
    let timer = window.setTimeout(tick, 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [id, intervalMs]);
  return triage;
}

/**
 * ฟอร์มแจ้งเหตุ (UX5 ข้อ 2): ข้อความ + จุดจากแผนที่ (FE4) แล้วแสดงสถานะคัดกรองของ AI
 * จุดอยู่ในหน่วยความจำเท่านั้น ส่งทาง POST body ไม่แสดงพิกัดเป็นตัวเลข
 */
export function ReportForm({
  point,
  onClearPoint,
  triagePollMs = TRIAGE_POLL_MS,
}: {
  point: LonLat | null;
  onClearPoint: () => void;
  triagePollMs?: number;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const triage = useTriage(sentId, triagePollMs);
  const textId = useId();
  const hintId = useId();

  const submit = async () => {
    if (!point) {
      setError(R.needPoint);
      return;
    }
    if (!text.trim()) {
      setError(R.textRequired);
      return;
    }
    setBusy(true);
    setError(null);
    setSentId(null);
    try {
      const res = await api.reportIncident(point, text.trim());
      const id = isObj(res) && isObj(res.incident) ? res.incident.id : undefined;
      if (typeof id !== "string") throw new ApiError("INTERNAL", "", 200);
      setSentId(id);
      setText("");
      onClearPoint();
    } catch (e) {
      setError(reportError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3">
        <span className="text-body-sm font-medium" role="status">
          {point ? R.picked : R.notPicked}
        </span>
        {point ? (
          <Button type="button" variant="outline" size="sm" onClick={onClearPoint}>
            {R.clearPoint}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={textId} className="text-body-sm font-medium">
          {R.text}
        </label>
        <Textarea
          id={textId}
          value={text}
          maxLength={REPORT_TEXT_MAX}
          aria-describedby={hintId}
          onChange={(e) => setText(e.target.value)}
        />
        <p id={hintId} className="text-caption text-subtle-foreground">
          {R.textHint} ({text.length}/{REPORT_TEXT_MAX})
        </p>
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {sentId && triage ? (
        <div role="status" data-testid="triage-status" className="flex flex-col gap-1 text-body-sm">
          <span className="font-semibold">{R.sent}</span>
          <span>
            {R.status[triage.status]}
            {triage.type ? ` · ${R.triageType} ${triage.type}` : ""}
          </span>
        </div>
      ) : null}
      <Button type="submit" className="w-fit" loading={busy} loadingText={R.submitting}>
        {R.submit}
      </Button>
    </form>
  );
}

/** แผนที่สำหรับเลือกจุด (กดค้าง/คลิกขวา ตาม usePickPoint ของ FE4) */
export function ReportMap({
  point,
  onPick,
  onOutOfArea,
}: {
  point: LonLat | null;
  onPick: (p: LonLat) => void;
  onOutOfArea: () => void;
}) {
  const [map, setMap] = useState<MapRef | null>(null);
  usePickPoint(map, { onPick, onOutOfArea });
  // เหตุที่มีอยู่แล้ว ให้เห็นก่อนแจ้งซ้ำ (FE4)
  const { incidents } = useIncidents();
  return (
    <section aria-label={R.mapLabel} className="flex flex-col gap-2">
      <p className="text-caption text-subtle-foreground">{R.pickHint}</p>
      {/* ความสูงขั้นต่ำแทนความสูงคงที่: แถบ attribution และข้อจำกัดของข้อมูลขึ้นหลายบรรทัดบนมือถือได้โดยไม่ถูกตัด
          และกรอบแผนที่ยังสูงพอให้ปุ่มควบคุมไม่บังเป้ากลาง */}
      {/* ปุ่มตำแหน่งของฉันบนแผนที่ = ปักจุดแจ้งเหตุที่ตำแหน่งปัจจุบัน */}
      <MapPanel
        className="min-h-[36rem] overflow-hidden rounded-lg border"
        onHandle={setMap}
        onLocated={(p) => pickAt(p, { onPick, onOutOfArea })}
      >
        <IncidentPins incidents={incidents} />
        <PickedPoint point={point} />
        <CenterMark />
      </MapPanel>
      {/* ทางเลือกแทนการกดค้าง (WCAG 2.5.7): เลื่อนแผนที่ด้วยปุ่มแล้วใช้จุดกลาง */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={!map}
        onClick={() => pickCenter(map, { onPick, onOutOfArea })}
      >
        {INCIDENT_TEXT.useCenter}
      </Button>
    </section>
  );
}

export function ReportPanel() {
  const [point, setPoint] = useState<LonLat | null>(null);
  const [outOfArea, setOutOfArea] = useState(false);
  const pick = useCallback((p: LonLat) => {
    setOutOfArea(false);
    setPoint(p);
  }, []);
  return (
    <section
      aria-labelledby="report-h"
      data-testid="report-panel"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <h3 id="report-h" className="text-h3 font-semibold">
        {R.heading}
      </h3>
      <ReportMap point={point} onPick={pick} onOutOfArea={() => setOutOfArea(true)} />
      {outOfArea ? <ErrorText>{INCIDENT_TEXT.outOfArea}</ErrorText> : null}
      <ReportForm point={point} onClearPoint={() => setPoint(null)} />
    </section>
  );
}
