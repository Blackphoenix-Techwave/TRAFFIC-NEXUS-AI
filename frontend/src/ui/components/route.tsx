import type { KeyboardEvent, ReactNode } from "react";
import { STATUS_TEXT } from "@/strings";
import type { RouteOption, StatusLabel } from "@/api/types";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { Input } from "@/ui/primitives/input";
import { RadioGroup, RadioGroupItem } from "@/ui/primitives/radio-group";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";
import { EtaRange } from "./eta-range";
import { ModeSegment } from "./selectors";
import { TrafficStrip, levelLabel, type Level } from "./traffic-strip";

/** จุดเริ่มต้น (ช่องกรอก) และปลายทาง (ลิงก์ไปหน้าค้นหา) ของหน้าเส้นทาง (B1) */
export function RouteEndpoints({
  from,
  onFromChange,
  to,
  toHref,
  toHint,
  linkComponent,
}: {
  from: string;
  onFromChange: (v: string) => void;
  to: string;
  toHref: string;
  toHint?: string;
  linkComponent?: LinkComponent;
}) {
  const S = UI_STRINGS.route;
  return (
    <section
      aria-label={`${S.fromLabel}และ${S.toLabel}`}
      className="flex flex-col gap-2 rounded-xl border bg-card p-3"
    >
      <label className="flex items-center gap-3 text-body-sm">
        <span className="w-10 font-medium text-subtle-foreground">{S.from}</span>
        <Input
          aria-label={S.fromLabel}
          value={from}
          onChange={(e) => onFromChange(e.target.value)}
        />
      </label>
      <AppLink
        href={toHref}
        linkComponent={linkComponent}
        aria-label={`${S.toLabel}: ${to}${toHint ? ` (${toHint})` : ""} — ${S.changeHint}`}
        className="flex min-h-12 items-center gap-3 text-body-sm"
      >
        <span className="w-10 font-medium text-subtle-foreground">{S.to}</span>
        <span className="font-semibold">
          {to}
          {toHint ? ` (${toHint})` : ""}
        </span>
      </AppLink>
    </section>
  );
}

export interface DepartureBar {
  id: string;
  minutes: number;
  label: string;
}

/** แท่งเวลาเดินทางถ้าออกช่วงต่าง ๆ: ส่วนประกอบของ DepartureOptions (ไม่มีป้ายของตัวเอง) */
export function DepartureBars({ title, bars }: { title: string; bars: DepartureBar[] }) {
  const max = Math.max(1, ...bars.map((b) => b.minutes));
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-h3 font-bold">{title}</h2>
      <ul className="flex items-end gap-2">
        {bars.map((b) => (
          <li key={b.id} className="flex flex-1 flex-col items-center gap-1 text-caption">
            <span className="font-mono font-semibold tabular">{b.minutes}</span>
            <span
              aria-hidden="true"
              className="w-full rounded-t bg-primary"
              style={{ height: `${Math.max(8, Math.round((b.minutes / max) * 64))}px` }}
            />
            <span className="text-subtle-foreground">{b.label}</span>
          </li>
        ))}
      </ul>
      <p className="text-caption text-subtle-foreground">{UI_STRINGS.route.barsUnit}</p>
    </section>
  );
}

export interface DepartureOptionsProps {
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  customHref?: string;
  /** ข้อความแนะนำจาก AI (หนึ่งย่อหน้า) */
  hint?: string;
  bars?: { title: string; items: DepartureBar[] };
  linkComponent?: LinkComponent;
  statusLabel: StatusLabel;
  asOf: string;
}

/** เลือกเวลาออก + คำแนะนำ + แท่งเวลา: ป้ายสถานะข้อมูลหนึ่งป้ายสำหรับทั้งชุด (owner) */
export function DepartureOptions(p: DepartureOptionsProps) {
  return (
    <section aria-label={UI_STRINGS.route.departGroup} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ModeSegment
          label={UI_STRINGS.route.departGroup}
          value={p.value}
          onChange={p.onChange}
          items={p.options}
        />
        {p.customHref !== undefined ? (
          <AppLink
            href={p.customHref}
            linkComponent={p.linkComponent}
            className="inline-flex h-11 items-center px-2 text-body-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {UI_STRINGS.route.customTime}
          </AppLink>
        ) : null}
      </div>
      {p.hint ? <p className="text-body-sm">{p.hint}</p> : null}
      <DataStatusBadge kind={p.statusLabel} asOf={p.asOf} size="sm" badgeScope="owner" />
      {p.bars ? <DepartureBars title={p.bars.title} bars={p.bars.items} /> : null}
    </section>
  );
}

export interface RouteOptionCardProps {
  route: RouteOption;
  /** ชื่อเส้นทาง เช่น "ทางด่วน" (ข้อความหน้าจอเป็นของ U13) */
  name: string;
  distanceKm: number;
  etaMin: number;
  etaMax: number;
  level: Level;
  segments?: { level: Level; weight: number }[];
  recommended?: boolean;
  /** ข้อความรอง เช่น "ค่าผ่านทาง 50 บาท" หรือคำเตือน */
  note?: string;
  onConfirm?: (optionId: string) => void;
}

/** การ์ดเลือกเส้นทาง: ใช้ภายใน RouteOptionList (RadioGroup) ทั้งการ์ดเป็น label ของ radio */
export function RouteOptionCard({
  route,
  name,
  distanceKm,
  etaMin,
  etaMax,
  level,
  segments,
  recommended,
  note,
  onConfirm,
}: RouteOptionCardProps) {
  const S = UI_STRINGS.route;
  const id = `route-option-${route.option_id}`;
  const accessible = [
    `${route.label} · ${name}`,
    recommended ? S.recommended : "",
    note ?? "",
    `${distanceKm} กม.`,
    `${etaMin}–${etaMax} ${S.minutes} ${S.forecastRange}`,
    levelLabel(level),
    (STATUS_TEXT as Record<string, string | undefined>)[route.status_label] ??
      UI_STRINGS.dataStatus.unknownKind,
  ]
    .filter(Boolean)
    .join(" ");
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onConfirm?.(route.option_id);
    }
  };
  return (
    <label
      htmlFor={id}
      data-testid={`route-card-${route.option_id}`}
      className="flex cursor-pointer flex-col gap-2 rounded-xl border-2 bg-card p-4 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
    >
      <span className="flex items-center gap-3">
        <RadioGroupItem
          id={id}
          value={route.option_id}
          aria-label={accessible}
          onKeyDown={onKeyDown}
        />
        <span aria-hidden="true" className="text-h3 font-bold">
          {route.label} · {name}
          {recommended ? (
            <span className="ml-2 text-caption text-primary">{S.recommended}</span>
          ) : null}
        </span>
      </span>
      <span aria-hidden="true" className="text-caption text-subtle-foreground">
        {[note, `${distanceKm} กม.`].filter(Boolean).join(" · ")}
      </span>
      <span aria-hidden="true" className="flex items-baseline gap-2">
        <EtaRange min={etaMin} max={etaMax} />
        <span className="text-caption text-subtle-foreground">{S.forecastRange}</span>
      </span>
      <span aria-hidden="true">
        {segments ? (
          <TrafficStrip segments={segments} summary={level} />
        ) : (
          <span className="text-caption font-semibold">{levelLabel(level)}</span>
        )}
      </span>
      <DataStatusBadge kind={route.status_label} asOf={route.as_of} badgeScope="owner" />
    </label>
  );
}

/** กลุ่ม radio ของการ์ดเส้นทาง: ลูกศรขึ้นลงเลือก (Radix) */
export function RouteOptionList({
  label,
  value,
  onValueChange,
  children,
}: {
  label: string;
  value: string;
  onValueChange: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <RadioGroup aria-label={label} value={value} onValueChange={onValueChange} className="gap-3">
      {children}
    </RadioGroup>
  );
}

/** ผลกระทบต่อเส้นทางของผู้ใช้ (B5): ข้อความ + ลิงก์ไปเทียบเวลาออก */
export function RouteImpactCard({
  title,
  message,
  linkHref,
  linkLabel,
  linkComponent,
  statusLabel,
  asOf,
}: {
  title: string;
  message: string;
  linkHref?: string;
  linkLabel?: string;
  linkComponent?: LinkComponent;
  statusLabel: StatusLabel;
  asOf: string;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <h2 className="text-h2 font-bold">{title}</h2>
      <p className="text-body-sm">{message}</p>
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      {linkHref !== undefined && linkLabel ? (
        <AppLink
          href={linkHref}
          linkComponent={linkComponent}
          className="inline-flex min-h-11 items-center text-body-sm font-semibold text-primary"
        >
          {linkLabel}
        </AppLink>
      ) : null}
    </section>
  );
}

/**
 * การ์ดไปทำงาน (A1) props ปิด: รับเฉพาะชื่อสถานที่ ค่าเวลา และ mapsUrl ที่ U13 สร้าง
 * ไม่รับและไม่อ่านพิกัด mapsUrl ผ่าน safeUrl เท่านั้น (NFR5.1, NFR6.2) ไม่ผ่านจะแสดงเป็นข้อความ
 */
export interface CommuteCardProps {
  destination: string;
  etaMin: number;
  etaMax: number;
  /** นาทีที่ต่างจากปกติ: บวก = ช้ากว่า, ลบ = เร็วกว่า, 0 = เท่าปกติ */
  deltaVsUsual: number;
  via?: string;
  arriveAt?: string;
  mapsUrl: string;
  statusLabel: StatusLabel;
  asOf: string;
  /** ช่องใส่ลิงก์ของ U13 เช่น ทางเลือกอื่น หรือ SavedPlaceChips */
  children?: ReactNode;
}

export function CommuteCard({
  destination,
  etaMin,
  etaMax,
  deltaVsUsual,
  via,
  arriveAt,
  mapsUrl,
  statusLabel,
  asOf,
  children,
}: CommuteCardProps) {
  const S = UI_STRINGS.commute;
  const title = `${S.titlePrefix}${destination} · ${S.titleSuffix}`;
  const delta =
    deltaVsUsual > 0
      ? `▲ ${S.slower} ${deltaVsUsual} ${S.minutes}`
      : deltaVsUsual < 0
        ? `● ${S.faster} ${Math.abs(deltaVsUsual)} ${S.minutes}`
        : `● ${S.usual}`;
  const meta = [via ? `${S.via} ${via}` : "", arriveAt ? `${S.arriveAbout} ${arriveAt}` : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-xl border-2 border-primary bg-card p-4"
    >
      <h3 className="text-h3 font-bold">{title}</h3>
      <p className="flex flex-wrap items-baseline gap-2">
        <EtaRange min={etaMin} max={etaMax} />
        <span
          className={cn(
            "text-body-sm font-semibold",
            deltaVsUsual > 0 ? "text-heavy-ink" : "text-free-text",
          )}
        >
          {delta}
        </span>
      </p>
      {meta ? <p className="text-body-sm text-subtle-foreground">{meta}</p> : null}
      <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      <AppLink
        href={mapsUrl}
        className="inline-flex h-12 w-fit items-center rounded-lg bg-primary px-4 text-body font-semibold text-primary-foreground"
      >
        {S.start}
      </AppLink>
      {children}
    </section>
  );
}
