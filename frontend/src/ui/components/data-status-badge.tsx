import { cva } from "class-variance-authority";
import { Clock } from "lucide-react";
import type { StatusLabel } from "@/api/types";
import { formatAsOf, formatClock } from "@/ui/lib/format-as-of";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";
import { STATUS_TEXT } from "@/strings";

const S = UI_STRINGS.dataStatus;

interface KindMeta {
  symbol: string;
  abbr: string;
  tone: string;
}

// สัญลักษณ์ + ข้อความ + ตัวย่อ ไม่สื่อด้วยสีอย่างเดียว (NFR8); สีมาจาก token ส่วนขยายใน extensions.css
const KINDS: Record<StatusLabel, KindMeta> = {
  LIVE: { symbol: "●", abbr: "LIVE", tone: "live" },
  VERIFIED: { symbol: "✓", abbr: "VERIFIED", tone: "verified" },
  SIMULATED: { symbol: "◆", abbr: "SIM", tone: "simulated" },
  DEMO_DATA: { symbol: "▲", abbr: "DEMO", tone: "demo" },
  GENERIC_ASSUMPTION: { symbol: "◇", abbr: "ASSUME", tone: "assumption" },
};

const badgeVariants = cva(
  "inline-flex w-fit max-w-full shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-caption font-medium",
  {
    variants: {
      tone: {
        live: "border-(--tn-data-live-border) bg-(--tn-data-live-bg) text-(--tn-data-live-fg)",
        verified:
          "border-(--tn-data-verified-border) bg-(--tn-data-verified-bg) text-(--tn-data-verified-fg)",
        simulated:
          "border-(--tn-data-simulated-border) bg-(--tn-data-simulated-bg) text-(--tn-data-simulated-fg)",
        demo: "border-(--tn-data-demo-border) bg-(--tn-data-demo-bg) text-(--tn-data-demo-fg)",
        assumption:
          "border-dashed border-(--tn-data-assumption-border) bg-(--tn-data-assumption-bg) text-(--tn-data-assumption-fg)",
        unknown:
          "border-(--tn-data-unknown-border) bg-(--tn-data-unknown-bg) text-(--tn-data-unknown-fg)",
      },
      size: { sm: "text-micro", md: "text-caption" },
    },
    defaultVariants: { size: "md" },
  },
);

export type DataStatusState = "fresh" | "stale" | "unknown";

export interface DataStatusBadgeProps {
  kind: StatusLabel;
  asOf: string;
  source?: string;
  staleAfterSec?: number;
  size?: "sm" | "md";
  /** ขอบเขตของป้าย: เจ้าของป้าย (owner) รายแถว (row) หรือรายการในรายละเอียดหลายแหล่ง (item) */
  badgeScope?: "owner" | "row" | "item";
  className?: string;
}

/** สถานะของป้ายตาม W3: unknown เมื่อ kind ไม่อยู่ในสัญญา, stale เมื่อ LIVE/VERIFIED เก่าเกินเกณฑ์ */
export function dataStatusState(
  kind: string,
  asOf: string,
  staleAfterSec = 300,
  now: number = Date.now(),
): DataStatusState {
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) return "unknown";
  if (kind !== "LIVE" && kind !== "VERIFIED") return "fresh";
  const t = new Date(asOf).getTime();
  if (Number.isNaN(t)) return "fresh";
  return (now - t) / 1000 > staleAfterSec ? "stale" : "fresh";
}

// ทุกผลลัพธ์ที่แสดงต่อผู้ใช้ต้องมีป้ายสถานะและเวลาข้อมูล (FR11.1, project.md Mandated)
export function DataStatusBadge({
  kind,
  asOf,
  source,
  staleAfterSec = 300,
  size = "md",
  badgeScope = "owner",
  className,
}: DataStatusBadgeProps) {
  const state = dataStatusState(kind, asOf, staleAfterSec);
  const full = formatAsOf(asOf);
  const clock = formatClock(asOf);

  if (state === "unknown") {
    return (
      <span
        role="note"
        data-testid="status-badge"
        data-status="UNKNOWN"
        data-state="unknown"
        data-badge-scope={badgeScope}
        aria-label={S.unknownKind}
        className={cn(badgeVariants({ tone: "unknown", size }), className)}
      >
        <span aria-hidden="true">!</span>
        {S.unknownKind}
      </span>
    );
  }

  const meta = KINDS[kind];
  const text = STATUS_TEXT[kind];
  const timeText = clock ? `${S.ariaTime} ${clock} ${S.ariaUnit}` : S.unknownTime;
  const label = [text, timeText, state === "stale" ? S.stale : "", source ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      role="note"
      data-testid="status-badge"
      data-status={kind}
      data-state={state}
      data-badge-scope={badgeScope}
      aria-label={label}
      className={cn(badgeVariants({ tone: meta.tone as "live", size }), className)}
    >
      <span aria-hidden="true">{meta.symbol}</span>
      <span aria-hidden="true" className="sm:hidden">
        {meta.abbr}
        {clock ? ` ${clock}` : ""}
      </span>
      <span aria-hidden="true" className="hidden sm:inline">
        {text}
        {full ? (
          <span data-testid="status-as-of">
            {" · "}
            {S.asOfPrefix} {full}
          </span>
        ) : (
          <span data-testid="status-as-of-unknown"> · {S.unknownTime}</span>
        )}
      </span>
      {state === "stale" && (
        <span
          aria-hidden="true"
          className="inline-flex items-center gap-0.5"
          data-testid="status-stale"
        >
          <Clock className="size-3" />
          {S.stale}
        </span>
      )}
    </span>
  );
}
