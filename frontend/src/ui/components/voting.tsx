import { Car, Construction, Waves, Clock } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { StatusLabel } from "@/api/types";
import { cn } from "@/ui/lib/utils";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";
import { StatusBadge, type Status } from "./status-badge";

export type Vote = "yes" | "no";

/** ปุ่มยืนยันเหตุ ยังอยู่/ไม่มีแล้ว พร้อมจำนวน ปุ่มที่เลือกแล้วมี aria-pressed */
export function VoteBar({
  subject,
  yes,
  no,
  myVote,
  onVote,
  disabled,
}: {
  subject: string;
  yes: number;
  no: number;
  myVote?: Vote | null;
  onVote: (v: Vote) => void;
  disabled?: boolean;
}) {
  const S = UI_STRINGS.vote;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-sm font-medium" data-testid="vote-counts">
        {S.stillThere} {yes} {S.gone} {no}
      </p>
      <p className="text-caption text-subtle-foreground">{S.question}</p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="vote-yes"
          size="sm"
          disabled={disabled}
          aria-pressed={myVote === "yes"}
          aria-label={`${S.confirmPrefix} ${subject} ${S.stillThereSuffix}`}
          onClick={() => onVote("yes")}
        >
          {S.stillThere}
        </Button>
        <Button
          type="button"
          variant="vote-no"
          size="sm"
          disabled={disabled}
          aria-pressed={myVote === "no"}
          aria-label={`${S.confirmPrefix} ${subject} ${S.goneSuffix}`}
          onClick={() => onVote("no")}
        >
          {S.gone}
        </Button>
      </div>
    </div>
  );
}

export interface QuickVerifyProps {
  title: string;
  distance: string;
  note?: string;
  onVote?: (v: Vote) => void;
  onUndo?: () => void;
  statusLabel: StatusLabel;
  asOf: string;
}

/** ถามด่วนในการ์ด: ask → thanks (role=status) + เลิกทำ ไม่เปลี่ยนหน้า (A1) */
export function QuickVerify({
  title,
  distance,
  note,
  onVote,
  onUndo,
  statusLabel,
  asOf,
}: QuickVerifyProps) {
  const S = UI_STRINGS.quickVerify;
  const [vote, setVote] = useState<Vote | null>(null);
  const heading = `${S.nearPrefix} ${title} (${distance}) — ${S.question}`;
  if (vote) {
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-2 rounded-lg border bg-free-bg p-3"
      >
        <p className="text-body-sm font-medium text-free-text">{S.thanks}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setVote(null);
            onUndo?.();
          }}
        >
          {S.undo}
        </Button>
      </div>
    );
  }
  return (
    <section
      aria-label={heading}
      className="flex flex-col gap-2 rounded-lg border border-dashed border-sim bg-card p-3"
    >
      <h3 className="text-h3 font-semibold">{heading}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status="pending">{S.pending}</StatusBadge>
        {note ? <span className="text-caption text-subtle-foreground">{note}</span> : null}
        <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="vote-yes"
          size="sm"
          onClick={() => {
            setVote("yes");
            onVote?.("yes");
          }}
        >
          {S.stillThere}
        </Button>
        <Button
          type="button"
          variant="vote-no"
          size="sm"
          onClick={() => {
            setVote("no");
            onVote?.("no");
          }}
        >
          {S.gone}
        </Button>
      </div>
    </section>
  );
}

export interface IncidentCardProps {
  title: string;
  meta: string;
  status: Status;
  statusText: string;
  reported: string;
  lastVerified?: string;
  yes: number;
  no: number;
  myVote?: Vote | null;
  onVote?: (v: Vote) => void;
  /** ข้อความแทนปุ่มโหวต เมื่อโหวตไม่ได้ เช่น อยู่ไกลเกินไป */
  voteHint?: string;
  statusLabel: StatusLabel;
  asOf: string;
}

/** การ์ดเหตุการณ์ในฟีด (C6): ป้ายสถานะข้อมูลของเหตุ (owner) + สถานะการยืนยัน (StatusBadge ของ DS) */
export function IncidentCard(p: IncidentCardProps) {
  const S = UI_STRINGS.incidentCard;
  return (
    <article aria-label={p.title} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <h2 className="text-h3 font-bold">{p.title}</h2>
      <p className="text-body-sm text-subtle-foreground">{p.meta}</p>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={p.status}>{p.statusText}</StatusBadge>
        <DataStatusBadge kind={p.statusLabel} asOf={p.asOf} size="sm" badgeScope="owner" />
      </div>
      <p className="text-caption text-subtle-foreground">
        {S.reportedPrefix} {p.reported}
        {p.lastVerified ? ` · ${S.lastVerified} ${p.lastVerified}` : ""}
      </p>
      {p.voteHint ? (
        <p className="text-caption text-subtle-foreground">{p.voteHint}</p>
      ) : (
        <VoteBar
          subject={p.title}
          yes={p.yes}
          no={p.no}
          myVote={p.myVote}
          onVote={(v) => p.onVote?.(v)}
        />
      )}
    </article>
  );
}

/** สรุปเหตุในแผงล่าง (A4): ชื่อ ระยะ สถานะการยืนยัน และป้ายสถานะข้อมูล (owner) */
export function Summary({
  title,
  meta,
  status,
  statusText,
  statusLabel,
  asOf,
  children,
}: {
  title: string;
  meta?: string;
  status?: Status;
  statusText?: string;
  statusLabel: StatusLabel;
  asOf: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-h3 font-bold">{title}</h3>
      {meta ? <p className="text-body-sm text-subtle-foreground">{meta}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {status && statusText ? <StatusBadge status={status}>{statusText}</StatusBadge> : null}
        <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      </div>
      {children}
    </div>
  );
}

export type ReportType = "accident" | "flood" | "construction" | "jam";

const TILE: Record<ReportType, { icon: ReactNode; border: string }> = {
  accident: { icon: <Car aria-hidden="true" className="size-7" />, border: "border-jam" },
  flood: { icon: <Waves aria-hidden="true" className="size-7" />, border: "border-primary" },
  construction: {
    icon: <Construction aria-hidden="true" className="size-7" />,
    border: "border-heavy",
  },
  jam: { icon: <Clock aria-hidden="true" className="size-7" />, border: "border-sim" },
};

/** ไทล์ประเภทเหตุ แตะครั้งเดียวส่งทันที (D8) ไอคอนแยกประเภท ไม่พึ่งสี */
export function ReportTypeTile({
  type,
  label,
  onSend,
}: {
  type: ReportType;
  label: string;
  onSend: (t: ReportType) => void;
}) {
  const t = TILE[type];
  return (
    <button
      type="button"
      onClick={() => onSend(type)}
      className={cn(
        "flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border-2 bg-card p-3 text-body font-semibold hover:bg-surface-hover",
        t.border,
      )}
    >
      {t.icon}
      {label}
    </button>
  );
}

/** แจ้งสำเร็จ: role=status พร้อมเลิกทำ (C5, D8) */
export function SuccessPanel({ label, onUndo }: { label: string; onUndo?: () => void }) {
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-xl border bg-free-bg p-4"
    >
      <p className="text-body font-semibold text-free-text">{label}</p>
      {onUndo ? (
        <Button type="button" variant="outline" size="sm" onClick={onUndo}>
          {UI_STRINGS.report.undo}
        </Button>
      ) : null}
    </div>
  );
}

/** สถานะความปลอดภัยที่ผู้ใช้เลือกเอง (ไม่ใช่ผลคำนวณ): ปลอดภัย = พื้นเขียว คำเตือน = พื้นเหลือง */
export function SafetyStatus({ safe }: { safe: boolean }) {
  return (
    <p
      role="note"
      className={cn(
        "rounded-lg border p-3 text-body-sm font-medium",
        safe
          ? "border-free-text bg-free-bg text-free-text"
          : "border-heavy bg-heavy-bg text-heavy-ink",
      )}
    >
      <span aria-hidden="true">{safe ? "✓ " : "▲ "}</span>
      {safe ? UI_STRINGS.report.safe : UI_STRINGS.report.unsafe}
    </p>
  );
}

/** แถวตำแหน่งที่จะแจ้ง: รับเฉพาะชื่อสถานที่และข้อความความแม่นยำ ไม่รับพิกัด (NFR5.1) */
export interface LocationRowProps {
  place: string;
  accuracy?: string;
  onChange?: () => void;
}

export function LocationRow({ place, accuracy, onChange }: LocationRowProps) {
  const S = UI_STRINGS.report;
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3">
      <div className="flex min-w-0 flex-col">
        <span className="text-caption text-subtle-foreground">
          {S.currentPlace}
          {accuracy ? ` (${S.accuracy} ${accuracy})` : ""}
        </span>
        <span className="text-body font-semibold">{place}</span>
      </div>
      {onChange ? (
        <Button type="button" variant="outline" size="sm" onClick={onChange}>
          {S.change}
        </Button>
      ) : null}
    </div>
  );
}
