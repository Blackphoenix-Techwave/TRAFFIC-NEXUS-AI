import { Camera as CameraIcon, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import type { Camera, StatusLabel } from "@/api/types";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { cn } from "@/ui/lib/utils";
import { Switch } from "@/ui/primitives/switch";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";

export interface SourceItem {
  id: string;
  text: string;
  statusLabel: StatusLabel;
  asOf: string;
  source?: string;
  /** ลิงก์ไปแหล่งที่มา ต้องเป็น https ที่ผ่าน safeUrl ไม่เช่นนั้นแสดงเป็นข้อความ */
  href?: string;
}

/** ที่มาของข้อมูลหลายแหล่ง: ทุกรายการมีป้ายของแหล่งนั้น (รายละเอียดหลายแหล่ง ไม่มีป้าย owner) */
export function SourceList({ title, items }: { title: string; items: SourceItem[] }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-h2 font-bold">{title}</h2>
      <ul className="flex flex-col gap-2">
        {items.map((it) => (
          <li key={it.id} className="flex flex-wrap items-center gap-2 text-body-sm">
            {it.href !== undefined ? (
              <AppLink href={it.href} className="text-primary underline underline-offset-4">
                {it.text}
              </AppLink>
            ) : (
              <span>{it.text}</span>
            )}
            <DataStatusBadge
              kind={it.statusLabel}
              asOf={it.asOf}
              source={it.source}
              size="sm"
              badgeScope="item"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface TimelineItem {
  id: string;
  time: string;
  text: string;
  statusLabel: StatusLabel;
  asOf: string;
  source?: string;
}

/** ลำดับเหตุการณ์ ใช้ <ol> ทุกรายการมีป้ายของแหล่งนั้น */
export function EventTimeline({ title, items }: { title: string; items: TimelineItem[] }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-h2 font-bold">{title}</h2>
      <ol className="flex flex-col gap-3 border-l-2 border-primary pl-4">
        {items.map((it) => (
          <li key={it.id} className="flex flex-col gap-1 text-body-sm">
            <span>
              <span className="font-mono font-semibold tabular">{it.time}</span> {it.text}
            </span>
            <DataStatusBadge
              kind={it.statusLabel}
              asOf={it.asOf}
              source={it.source}
              size="sm"
              badgeScope="item"
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

// แถวที่กดได้ทั้งแถว ≥ 60px: เป็นลิงก์เมื่อมี href ไม่เช่นนั้นเป็นปุ่ม
const ROW_CLASS =
  "flex min-h-15 w-full items-center gap-3 rounded-lg border bg-card px-3 py-2 text-left text-body-sm hover:bg-surface-hover";

function Row({
  href,
  onClick,
  linkComponent,
  label,
  unread,
  children,
}: {
  href?: string;
  onClick?: () => void;
  linkComponent?: LinkComponent;
  label?: string;
  unread?: boolean;
  children: ReactNode;
}) {
  const cls = cn(ROW_CLASS, unread && "border-primary bg-accent");
  if (href !== undefined) {
    return (
      <AppLink href={href} linkComponent={linkComponent} aria-label={label} className={cls}>
        {children}
      </AppLink>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} className={cls}>
      {children}
    </button>
  );
}

export interface ListRowProps {
  title: string;
  meta?: string;
  /** สถานะการยืนยัน (StatusBadge ของ DS) ไม่ใช่ป้ายสถานะข้อมูล */
  status?: ReactNode;
  icon?: ReactNode;
  href?: string;
  onClick?: () => void;
  linkComponent?: LinkComponent;
}

export function ListRow({ title, meta, status, icon, href, onClick, linkComponent }: ListRowProps) {
  return (
    <Row
      href={href}
      onClick={onClick}
      linkComponent={linkComponent}
      label={`${UI_STRINGS.rows.openPrefix} ${title}`}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{title}</span>
        {meta ? <span className="text-caption text-subtle-foreground">{meta}</span> : null}
      </span>
      {status}
    </Row>
  );
}

export interface NearbyCameraRowProps {
  camera: Camera;
  distance?: string;
  href?: string;
  onClick?: () => void;
  linkComponent?: LinkComponent;
}

/** แถวกล้องใกล้ตัว: ชื่อกล้อง + อายุภาพ + ป้ายสถานะข้อมูลของกล้อง (owner) */
export function NearbyCameraRow({
  camera,
  distance,
  href,
  onClick,
  linkComponent,
}: NearbyCameraRowProps) {
  const fresh = UI_STRINGS.cameraCard;
  const freshness =
    camera.freshness === "live"
      ? fresh.live
      : camera.freshness === "delayed"
        ? fresh.delayed
        : fresh.stale;
  return (
    <Row
      href={href}
      onClick={onClick}
      linkComponent={linkComponent}
      label={`${UI_STRINGS.rows.camera} ${camera.name}`}
    >
      <CameraIcon aria-hidden="true" className="size-5 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{camera.name}</span>
        <span className="text-caption text-subtle-foreground">
          {[camera.district, distance, freshness].filter(Boolean).join(" · ")}
        </span>
      </span>
      <DataStatusBadge
        kind={camera.status_label}
        asOf={camera.as_of}
        size="sm"
        badgeScope="owner"
      />
    </Row>
  );
}

export interface NotificationItemProps {
  title: string;
  body?: string;
  time: string;
  unread?: boolean;
  href?: string;
  onClick?: () => void;
  linkComponent?: LinkComponent;
}

export function NotificationItem({
  title,
  body,
  time,
  unread,
  href,
  onClick,
  linkComponent,
}: NotificationItemProps) {
  return (
    <Row href={href} onClick={onClick} linkComponent={linkComponent} unread={unread}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{title}</span>
        {body ? <span className="text-subtle-foreground">{body}</span> : null}
        <span className="text-caption text-subtle-foreground">{time}</span>
      </span>
      {unread ? (
        <span className="rounded-full bg-primary px-2 py-0.5 text-micro font-semibold text-primary-foreground">
          {UI_STRINGS.rows.newBadge}
        </span>
      ) : null}
    </Row>
  );
}

/** ผลค้นหาสถานที่: ชื่อและที่อยู่ ไม่ใช่ผลคำนวณ */
export function SearchResultRow({
  name,
  address,
  onSelect,
}: {
  name: string;
  address?: string;
  onSelect: () => void;
}) {
  return (
    <Row onClick={onSelect}>
      <MapPin aria-hidden="true" className="size-5 shrink-0 text-subtle-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{name}</span>
        {address ? <span className="text-caption text-subtle-foreground">{address}</span> : null}
      </span>
    </Row>
  );
}

export interface SavedPlace {
  id: string;
  label: string;
  etaMin?: number;
  href?: string;
}

/** ที่ประจำ: ปลายทางที่บันทึกไว้ ใช้ภายใน CommuteCard (ส่วนประกอบ ไม่มีป้ายของตัวเอง) */
export function SavedPlaceChips({
  places,
  addHref,
  linkComponent,
}: {
  places: SavedPlace[];
  addHref?: string;
  linkComponent?: LinkComponent;
}) {
  const chip =
    "inline-flex h-10 items-center rounded-full border border-input bg-card px-4 text-body-sm font-medium hover:bg-surface-hover";
  return (
    <div role="group" aria-label={UI_STRINGS.commute.savedGroup} className="flex flex-wrap gap-2">
      {places.map((p) => (
        <AppLink key={p.id} href={p.href} linkComponent={linkComponent} className={chip}>
          {p.label}
          {p.etaMin !== undefined ? ` · ${p.etaMin} ${UI_STRINGS.commute.minutes}` : ""}
        </AppLink>
      ))}
      {addHref !== undefined ? (
        <AppLink href={addHref} linkComponent={linkComponent} className={cn(chip, "border-dashed")}>
          {UI_STRINGS.commute.addPlace}
        </AppLink>
      ) : null}
    </div>
  );
}

/** แถวที่ประจำ (D9): ชื่อ + ข้อความรอง */
export function SavedPlaceRow({
  name,
  hint,
  href,
  linkComponent,
}: {
  name: string;
  hint: string;
  href?: string;
  linkComponent?: LinkComponent;
}) {
  return (
    <Row href={href ?? "/search"} linkComponent={linkComponent}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{name}</span>
        <span className="text-caption text-subtle-foreground">{hint}</span>
      </span>
    </Row>
  );
}

/** ไทล์ที่ประจำ (D2) */
export function SavedPlaceTile({ name, onSelect }: { name: string; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex min-h-15 min-w-24 flex-1 items-center justify-center rounded-lg border bg-card px-3 text-body-sm font-semibold hover:bg-surface-hover"
    >
      {name}
    </button>
  );
}

export interface SavedRouteRowProps {
  title: string;
  schedule: string;
  /** ข้อความสถานะเส้นทางตอนนี้ เช่น "ตอนนี้ช้ากว่าปกติ ~12 นาที" */
  statusText: ReactNode;
  alertOn: boolean;
  onAlertChange: (on: boolean) => void;
  href?: string;
  linkComponent?: LinkComponent;
  statusLabel: StatusLabel;
  asOf: string;
}

/** เส้นทางประจำ (D4): สถานะตอนนี้เป็นผลลัพธ์ จึงมีป้ายสถานะข้อมูล (owner) และสวิตช์แจ้งเตือน */
export function SavedRouteRow({
  title,
  schedule,
  statusText,
  alertOn,
  onAlertChange,
  href,
  linkComponent,
  statusLabel,
  asOf,
}: SavedRouteRowProps) {
  const id = `saved-route-${title}`;
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <AppLink
          href={href ?? "/route"}
          linkComponent={linkComponent}
          className="flex flex-col text-body-sm"
        >
          <span className="font-semibold">{title}</span>
          <span className="text-caption text-subtle-foreground">{schedule}</span>
          <span className="text-caption">{statusText}</span>
        </AppLink>
        <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      </div>
      <Switch
        id={id}
        aria-label={`${UI_STRINGS.savedRoute.alertPrefix} ${title}`}
        checked={alertOn}
        onCheckedChange={onAlertChange}
      />
    </div>
  );
}
