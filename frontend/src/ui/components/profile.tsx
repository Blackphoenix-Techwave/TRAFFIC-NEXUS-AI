import { useId, type ReactNode } from "react";
import type { StatusLabel } from "@/api/types";
import { Switch } from "@/ui/primitives/switch";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";

const S = UI_STRINGS.impact;

/** ผลที่ผู้ใช้ช่วยสัปดาห์นี้ (D4): ค่าประมาณ จึงมีป้ายสถานะข้อมูล (owner) */
export function ImpactCard({
  title,
  helped,
  hoursSaved,
  streakDays,
  children,
  statusLabel,
  asOf,
}: {
  title: string;
  helped: number;
  hoursSaved: number;
  streakDays?: number;
  children?: ReactNode;
  statusLabel: StatusLabel;
  asOf: string;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-xl border bg-accent p-4">
      <h2 className="text-h2 font-bold">{title}</h2>
      <p className="text-body-sm">
        {S.helpedPrefix} {helped} {S.helpedSuffix} · {S.saved}
        {hoursSaved} {S.hours}
      </p>
      {streakDays !== undefined ? (
        <p className="text-caption font-semibold">
          {S.streak} {streakDays} {S.days}
        </p>
      ) : null}
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      {children}
    </section>
  );
}

export interface Stat {
  value: string;
  label: string;
}

/** ตัวเลขสรุปเป็นไทล์ (รายงาน ช่วยยืนยัน ความแม่นยำ): หนึ่งป้ายต่อชุด (owner) */
export function StatTiles({
  stats,
  statusLabel,
  asOf,
}: {
  stats: Stat[];
  statusLabel: StatusLabel;
  asOf: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-3 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col items-center rounded-lg border bg-card p-3">
            <dd className="font-mono text-kpi font-semibold tabular">{s.value}</dd>
            <dt className="text-caption text-subtle-foreground">{s.label}</dt>
          </div>
        ))}
      </dl>
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
    </div>
  );
}

/** บัตรผู้ใช้ไม่ระบุตัวตน (D4) แสดงผลอย่างเดียว */
export function ProfileCard({
  name,
  note,
  children,
}: {
  name: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <p className="text-h3 font-bold">{name}</p>
      {note ? <p className="text-body-sm text-subtle-foreground">{note}</p> : null}
      {children}
    </section>
  );
}

/** กลุ่มการตั้งค่า: หัวข้อ + แถวการตั้งค่า (D6) */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="text-h2 font-bold">
        {title}
      </h2>
      <div className="flex flex-col divide-y rounded-xl border bg-card px-3">{children}</div>
    </section>
  );
}

/** แถวการตั้งค่าแบบเปิด/ปิด ผูกสวิตช์กับ label ด้วย aria-labelledby */
export function SettingsRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-15 items-center justify-between gap-3 py-2">
      <div className="flex min-w-0 flex-col">
        <span id={id} className="text-body font-medium">
          {label}
        </span>
        {description ? (
          <span className="text-caption text-subtle-foreground">{description}</span>
        ) : null}
      </div>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

/** สไลด์แนะนำการใช้งาน (D1) แสดงผลอย่างเดียว */
export function OnboardingSlide({
  title,
  body,
  illustration,
}: {
  title: string;
  body: string;
  illustration?: ReactNode;
}) {
  return (
    <section className="flex flex-col items-center gap-4 text-center">
      {illustration ? <div aria-hidden="true">{illustration}</div> : null}
      <h1 className="text-h1 font-bold">{title}</h1>
      <p className="text-body text-subtle-foreground">{body}</p>
    </section>
  );
}
