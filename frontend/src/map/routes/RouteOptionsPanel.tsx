import type { StatusLabel } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { EtaRange } from "@/ui/components/eta-range";
import { RouteOptionList } from "@/ui/components/route";
import { cn } from "@/ui/lib/utils";
import { RadioGroupItem } from "@/ui/primitives/radio-group";
import { UI_STRINGS } from "@/ui/strings.th";
import { ROUTE_TEXT } from "../strings";
import { distanceKm, etaMinutes, shownShare } from "./format";
import type { PolicyCandidate } from "./types";
const R = UI_STRINGS.route;
export interface RouteOptionsPanelProps {
  candidates: PolicyCandidate[];
  assignedId?: string;
  selectedId?: string;
  /** false = AI ใช้ไม่ได้: ไม่แสดงสัดส่วน และบอกผู้ใช้ */
  distributed: boolean;
  /** ป้ายสถานะข้อมูลของผลลัพธ์ชุดนี้ (ผลที่ได้จากแบบจำลองต้องไม่ใช่ LIVE) */
  statusLabel: StatusLabel;
  /** เวลาของข้อมูล เช่น `policy.createdAt` */
  asOf: string;
  onSelect: (id: string) => void;
}
function shareText(c: PolicyCandidate, distributed: boolean): string {
  if (!distributed) return ROUTE_TEXT.noShare;
  const applied = c.appliedShare;
  const decided = c.share;
  if (applied === undefined && decided === undefined) return ROUTE_TEXT.noShare;
  if ((applied ?? decided) === 0) return `${ROUTE_TEXT.share} 0% · ${ROUTE_TEXT.zeroShare}`;
  const base = `${ROUTE_TEXT.share} ${decided ?? applied}%`;
  return applied !== undefined && decided !== undefined && applied !== decided
    ? `${base} (${ROUTE_TEXT.shareAppliedPrefix} ${applied}%)`
    : base;
}
function Eta({ c }: { c: PolicyCandidate }) {
  const { min, max } = etaMinutes(c);
  // เวลาเดียว (ไม่มีค่าประมาณ) แสดงตัวเลขเดียว ไม่ทำเป็นช่วงที่แต่งขึ้น
  return min === max ? (
    <span className="font-mono text-kpi font-semibold tabular">{min}</span>
  ) : (
    <EtaRange min={min} max={max} unit="" />
  );
}
function Card({
  c,
  assigned,
  distributed,
  statusLabel,
  asOf,
}: {
  c: PolicyCandidate;
  assigned: boolean;
  distributed: boolean;
  statusLabel: StatusLabel;
  asOf: string;
}) {
  const id = `route-candidate-${c.id}`;
  const roads = c.roadNames.length ? c.roadNames.join(" · ") : c.id;
  const eta = etaMinutes(c);
  const share = shareText(c, distributed);
  const accessible = [
    `${c.id} ${roads}`,
    assigned ? ROUTE_TEXT.assigned : "",
    share,
    `${distanceKm(c)} ${ROUTE_TEXT.km}`,
    `${eta.min === eta.max ? eta.min : `${eta.min}–${eta.max}`} ${R.minutes}`,
    ROUTE_TEXT.modelNote,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <label
      htmlFor={id}
      data-testid={`route-card-${c.id}`}
      className={cn(
        "flex cursor-pointer flex-col gap-2.5 rounded-2xl border-2 bg-card px-4 py-3.5 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent",
        shownShare(c) === 0 && distributed && "border-dashed",
      )}
    >
      {/* โครงตาม B1: radio · ชื่อ + ป้ายแนะนำ + บรรทัดรอง · เวลาชิดขวา */}
      <span className="flex items-center gap-3">
        <RadioGroupItem id={id} value={c.id} aria-label={accessible} />
        <span aria-hidden="true" className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5 text-body font-semibold">
            {c.id} · {roads}
            {assigned ? (
              <span className="rounded border border-free-text bg-free-bg px-1.5 py-0.5 font-mono text-micro text-free-text">
                {ROUTE_TEXT.assignedBadge}
              </span>
            ) : null}
          </span>
          <span className="block text-caption text-subtle-foreground">
            {share} · {distanceKm(c)} {ROUTE_TEXT.km}
          </span>
        </span>
        <span aria-hidden="true" className="text-right">
          <Eta c={c} />
          <span className="block text-caption text-subtle-foreground">
            {R.minutes} {R.forecastRange}
          </span>
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <DataStatusBadge kind={statusLabel} asOf={asOf} badgeScope="owner" size="sm" />
        <span aria-hidden="true" className="text-caption text-subtle-foreground">
          {ROUTE_TEXT.modelNote}
        </span>
      </span>
    </label>
  );
}
/**
 * รายการการ์ดเส้นทางผู้สมัคร (radio) เลือกดูได้โดยไม่เปลี่ยนเส้นที่ระบบจัด
 * ใช้ `RouteOptionList` และ `EtaRange` ของคลัง แต่ไม่ใช้ `RouteOptionCard` เพราะการ์ดนั้นบังคับ
 * ระดับจราจรที่เราไม่มีข้อมูลสด (ดู docs/components.md)
 */
export function RouteOptionsPanel({
  candidates,
  assignedId,
  selectedId,
  distributed,
  statusLabel,
  asOf,
  onSelect,
}: RouteOptionsPanelProps) {
  return (
    <section className="flex flex-col gap-3">
      {!distributed ? (
        <p role="status" className="text-body-sm font-semibold">
          {ROUTE_TEXT.notDistributed}
        </p>
      ) : null}
      <p className="text-caption text-subtle-foreground">{ROUTE_TEXT.selectHint}</p>
      <RouteOptionList
        label={ROUTE_TEXT.listLabel}
        value={selectedId ?? ""}
        onValueChange={onSelect}
      >
        {candidates.map((c) => (
          <Card
            key={c.id}
            c={c}
            assigned={c.id === assignedId}
            distributed={distributed}
            statusLabel={statusLabel}
            asOf={asOf}
          />
        ))}
      </RouteOptionList>
    </section>
  );
}
