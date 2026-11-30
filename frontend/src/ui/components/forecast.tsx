import { useEffect } from "react";
import type { StatusLabel } from "@/api/types";
import { usePrefersReducedMotion } from "@/ui/lib/use-prefers-reduced-motion";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";
import { PlayButton } from "./selectors";
import { levelLabel, type Level } from "./traffic-strip";

const S = UI_STRINGS.forecast;

export const DEFAULT_FORECAST_STEPS = [0, 5, 10, 15, 30] as const;

const stepText = (n: number) => (n === 0 ? S.now : `+${n}`);

export interface ForecastStepsProps {
  steps?: readonly number[];
  /** ขั้นปัจจุบัน (นาที) */
  value: number;
  onChange: (minutes: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  /** ระยะเวลาต่อหนึ่งขั้นเมื่อเล่น (มิลลิวินาที) */
  intervalMs?: number;
  summary?: string;
  statusLabel: StatusLabel;
  asOf: string;
}

/**
 * ขั้นเวลาคาดการณ์ ตอนนี้ +5 +10 +15 +30 พร้อมเล่น/หยุด (หยุดได้เสมอ)
 * เมื่อผู้ใช้ตั้ง prefers-reduced-motion การกดเล่นจะข้ามไปขั้นสุดท้ายทันทีแล้วหยุด ไม่เล่นเป็นภาพเคลื่อนไหว
 */
export function ForecastSteps({
  steps = DEFAULT_FORECAST_STEPS,
  value,
  onChange,
  playing,
  onPlayingChange,
  intervalMs = 1500,
  summary,
  statusLabel,
  asOf,
}: ForecastStepsProps) {
  const reduced = usePrefersReducedMotion();
  const last = steps[steps.length - 1];

  useEffect(() => {
    if (!playing) return;
    if (reduced) {
      onChange(last);
      onPlayingChange(false);
      return;
    }
    const id = setInterval(() => {
      const next = steps[steps.indexOf(value) + 1];
      if (next === undefined) {
        onPlayingChange(false);
        return;
      }
      onChange(next);
      if (next === last) onPlayingChange(false);
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, reduced, value, steps, last, intervalMs, onChange, onPlayingChange]);

  return (
    <section aria-label={S.stepsGroup} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-h2 font-bold">{S.stepsGroup}</h2>
        <PlayButton playing={playing} onToggle={() => onPlayingChange(!playing)} />
      </div>
      <div role="group" aria-label={S.stepsGroup} className="flex flex-wrap gap-2">
        {steps.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === value}
            onClick={() => onChange(n)}
            className={cn(
              "h-11 min-w-14 rounded-full border border-input bg-card px-4 text-body-sm font-semibold hover:bg-surface-hover",
              n === value &&
                "border-primary bg-primary text-primary-foreground hover:bg-primary-hover",
            )}
          >
            {stepText(n)}
          </button>
        ))}
      </div>
      {summary ? <p className="text-body-sm">{summary}</p> : null}
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
    </section>
  );
}

export interface SpreadRow {
  id: string;
  road: string;
  level: Level;
  /** ถนนนี้เริ่มได้รับผลกระทบที่นาทีที่เท่าไร (0 = ตอนนี้) */
  offsetMin: number;
  statusLabel?: StatusLabel;
  asOf?: string;
}

export interface SpreadForecastProps {
  rows: SpreadRow[];
  /** ขั้นเวลาที่เลือก (นาที) */
  step: number;
  /** "set" = หนึ่งป้ายต่อชุด, "row" = ป้ายชุดและป้ายรายแถว */
  labelScope?: "set" | "row";
  statusLabel: StatusLabel;
  asOf: string;
}

/** รายการถนนที่จะได้รับผลกระทบ ณ ขั้นเวลาที่เลือก */
export function SpreadForecast({
  rows,
  step,
  labelScope = "set",
  statusLabel,
  asOf,
}: SpreadForecastProps) {
  const affected = rows.filter((r) => r.offsetMin <= step).length;
  const title = `${S.affectedTitle} (${rows.length})`;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-h2 font-bold">{title}</h2>
      <p className="text-body-sm" data-testid="spread-summary">
        {S.inPrefix} {step} {S.minutes} {S.summaryAffected} {affected} {S.summaryOf} {rows.length}{" "}
        {S.summaryRoads}
      </p>
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 text-body-sm"
          >
            <span className="font-mono font-semibold tabular">
              {r.offsetMin === 0 ? S.now : `+${r.offsetMin} ${S.unit}`}
            </span>
            <span className="font-medium">{r.road}</span>
            <span>{levelLabel(r.level)}</span>
            <span className="text-subtle-foreground">
              {r.offsetMin <= step ? `${S.affectedAt} +${step}` : S.notYet}
            </span>
            {labelScope === "row" ? (
              <DataStatusBadge
                kind={(r.statusLabel ?? "") as StatusLabel}
                asOf={r.asOf ?? ""}
                size="sm"
                badgeScope="row"
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface DepartureChartBar {
  time: string;
  min: number;
  max: number;
  level: Level;
  fastest?: boolean;
}

const BAR_TONE: Record<Level, string> = {
  free: "bg-free",
  heavy: "bg-heavy text-foreground",
  jam: "bg-jam",
};

/** แท่งเวลาเดินทางตามเวลาออก (D7): แท่งเป็นปุ่ม ผลที่เลือกอยู่ใน aria-live */
export function DepartureChart({
  bars,
  selected,
  onSelect,
  statusLabel,
  asOf,
}: {
  bars: DepartureChartBar[];
  selected: string;
  onSelect: (time: string) => void;
  statusLabel: StatusLabel;
  asOf: string;
}) {
  const D = UI_STRINGS.departChart;
  const top = Math.max(1, ...bars.map((b) => b.max));
  const sel = bars.find((b) => b.time === selected);
  return (
    <section className="flex flex-col gap-3">
      <div role="group" aria-label={D.group} className="flex items-end gap-1.5">
        {bars.map((b) => {
          const name = `${D.depart} ${b.time} ${D.takes} ${b.min}–${b.max} ${D.minutes} ${UI_STRINGS.level[b.level]}${b.fastest ? ` ${D.fastest}` : ""}`;
          return (
            <button
              key={b.time}
              type="button"
              aria-label={name}
              aria-pressed={b.time === selected}
              onClick={() => onSelect(b.time)}
              className={cn(
                "flex min-h-11 flex-1 flex-col items-center justify-end gap-1 rounded-md border border-transparent p-1 text-micro",
                b.time === selected && "border-primary bg-accent",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("w-full rounded-t", BAR_TONE[b.level])}
                style={{
                  height: `${Math.max(8, Math.round((b.max / top) * 80))}px`,
                  ...(b.level === "heavy"
                    ? { backgroundImage: "var(--tn-queue-pattern-2)" }
                    : null),
                }}
              />
              <span aria-hidden="true" className="font-mono tabular">
                {b.time}
              </span>
            </button>
          );
        })}
      </div>
      <div aria-live="polite" data-testid="departure-result" className="flex flex-col gap-1">
        {sel ? (
          <>
            <p className="text-body-sm text-subtle-foreground">
              {D.depart} {sel.time}
            </p>
            <p className="font-mono text-kpi font-semibold tabular">
              {sel.min}–{sel.max} {D.minutes}
            </p>
            <p className="text-body-sm font-semibold">{levelLabel(sel.level)}</p>
          </>
        ) : null}
      </div>
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
    </section>
  );
}
