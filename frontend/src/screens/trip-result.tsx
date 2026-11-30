import { useId, useState } from "react";
import type { DataLabel, Evidence, Job, Policy, Trip } from "@/api/app";
import type { StatusLabel } from "@/api/types";
import { RouteOptionsPanel, tripRoutes } from "@/map";
import { AICard } from "@/ui/components/ai/ai-card";
import { ErrorText, InfoList, Stepper } from "@/ui/components/display-parts";
import { ExplainPanel, type ExplainSection } from "@/ui/components/explain-panel";
import { Alert, AlertDescription, AlertTitle } from "@/ui/primitives/alert";
import { Button } from "@/ui/primitives/button";
import { SCREEN_STRINGS } from "./strings";
import { tripErrorMessage } from "./trip-api";
import type { TripResultState } from "./use-trip-result";

const S = SCREEN_STRINGS.result;
const STEPS = ["context", "ai", "bounds", "assign"] as const;
const KNOWN_LABELS: StatusLabel[] = ["LIVE", "VERIFIED", "SIMULATED", "DEMO_DATA", "GENERIC_ASSUMPTION"];

/**
 * ป้ายสถานะข้อมูลจาก labels ของสัญญา: ใช้ป้ายแรกที่ DataStatusBadge รู้จัก
 * ไม่มีป้ายที่รู้จัก = ผลประมาณ (GENERIC_ASSUMPTION) ไม่ติด LIVE ให้เอง
 */
export function statusLabelOf(labels: DataLabel[] | undefined): StatusLabel {
  const found = labels?.find((l): l is StatusLabel => (KNOWN_LABELS as string[]).includes(l));
  return found ?? "GENERIC_ASSUMPTION";
}

/** ข้อความหลักฐาน + ที่มา + "ไม่ยืนยัน" (อายุแสดงในป้ายสถานะข้อมูล) */
// reasonHidden / summaryHidden มาจาก HD4 (backend/tn/allocator.py) แต่ยังไม่อยู่ในชนิดของ src/api/app.ts
// จึงอ่านแบบไม่พึ่งชนิด เมื่อ Head เพิ่มชนิดแล้วให้อ่านตรงๆ
export const flag = (o: unknown, key: string) =>
  typeof o === "object" && o !== null && (o as Record<string, unknown>)[key] === true;

/** ข้อความที่ระบบซ่อนเพราะตัวเลขไม่ผ่านการตรวจ (UX3 ข้อ 7) ต้องบอกผู้ใช้ว่าซ่อน */
function hiddenNotes(policy: Policy | null): string[] {
  if (!policy) return [];
  const notes: string[] = flag(policy, "summaryHidden") ? [S.summaryHidden] : [];
  for (const c of policy.candidates) {
    if (flag(c, "reasonHidden")) notes.push(`${S.reasonHiddenPrefix} ${c.id} ${S.reasonHiddenSuffix}`);
  }
  return notes;
}

export function HiddenNotice({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <Alert variant="warning" role="note" data-testid="hidden-notice">
      <div className="flex flex-col gap-1">
        <AlertTitle>{S.hiddenTitle}</AlertTitle>
        {notes.map((n) => (
          <AlertDescription key={n}>{n}</AlertDescription>
        ))}
      </div>
    </Alert>
  );
}

function evidenceText(e: Evidence): string {
  const parts = [e.textTh, e.source ? `${S.sourcePrefix} ${e.source}` : "", e.unconfirmed ? S.unconfirmed : ""];
  return parts.filter(Boolean).join(" · ");
}

/** หลักฐานและการปรับตามกรอบเป็นหัวข้อของ ExplainPanel (ใช้ทั้งหน้าผู้ใช้และหน้าเจ้าหน้าที่) */
export function explainFrom(
  evidence: Evidence[],
  adjustments: string[],
  asOf: string,
): ExplainSection[] {
  const sections: ExplainSection[] = [];
  if (evidence.length > 0) {
    sections.push({
      title: S.evidence,
      items: evidence.map((e) => ({
        text: evidenceText(e),
        statusLabel: statusLabelOf(e.labels),
        asOf: e.observedAt ?? asOf,
      })),
    });
  }
  if (adjustments.length > 0) {
    sections.push({
      title: S.adjustments,
      items: adjustments.map((text) => ({
        text,
        statusLabel: "GENERIC_ASSUMPTION" as const,
        asOf,
      })),
    });
  }
  return sections;
}

function explainSections(policy: Policy): ExplainSection[] {
  return explainFrom(policy.evidence, policy.adjustments, policy.createdAt);
}

function stepState(job: Job | null, step: string): keyof typeof S.stepState {
  const entry = job?.trace.find((t) => t.step === step);
  if (!entry) return "waiting";
  if (entry.status === "done" || entry.status === "ok") return "done";
  if (entry.status === "failed" || entry.status === "error") return "failed";
  return "running";
}

/** ระหว่างรอ: ขั้นตอนสดจาก job.trace */
function Deciding({ job }: { job: Job | null }) {
  const states = STEPS.map((s) => stepState(job, s));
  const doneCount = states.filter((s) => s === "done").length;
  return (
    <section aria-label={S.deciding} className="flex flex-col gap-3">
      <AICard loading />
      <Stepper step={Math.min(doneCount + 1, STEPS.length)} total={STEPS.length} />
      <ol aria-label={S.stepsLabel} className="flex flex-col gap-1 text-body-sm">
        {STEPS.map((step, i) => (
          <li
            key={step}
            aria-current={states[i] === "running" ? "step" : undefined}
            className="flex justify-between gap-2"
          >
            <span>{S.steps[step]}</span>
            <span className="text-subtle-foreground">{S.stepState[states[i]]}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** สถานะแหล่งข้อมูล: ใช้ได้ / ใช้ไม่ได้ / เก่า / ไม่มีใกล้เส้น */
export function SourceStatusList({
  sources,
  headingLevel = 2,
}: {
  sources: Policy["sources"];
  headingLevel?: 2 | 3;
}) {
  const headingId = useId();
  if (sources.length === 0) return null;
  const kinds = S.sourceKind as Record<string, string>;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <Heading id={headingId} className="text-h3 font-semibold">
        {S.sourcesHeading}
      </Heading>
      <InfoList
        items={sources.map((s) => ({
          label: kinds[s.kind] ?? s.kind,
          value: s.noteTh ? `${S.sourceState[s.status]} · ${s.noteTh}` : S.sourceState[s.status],
        }))}
      />
    </section>
  );
}

export interface RouteSelection {
  /** เส้นที่ผู้ใช้เลือกดู ใช้ร่วมกับเส้นบนแผนที่ (TripRouteLayers) ไม่ส่ง = เส้นที่ระบบจัด */
  selectedId?: string;
  onSelect?: (id: string) => void;
}

function Ready({
  trip,
  policy,
  selectedId,
  onSelect,
}: { trip: Trip; policy: Policy | null } & RouteSelection) {
  // ตัวแปลงของ FE (map/routes/from-api.ts): ตัดเส้นที่วาดไม่ได้ และเติมเส้นของทริปถ้าไม่อยู่ใน policy
  const { candidates, assignedId, distributed } = tripRoutes(trip, policy);
  // ไม่มีผู้ควบคุมจากภายนอก (เช่น เทสต์) ใช้ state ของตัวเอง
  const [own, setOwn] = useState<string | undefined>(undefined);
  const selected = (onSelect ? selectedId : own) ?? assignedId;
  const select = onSelect ?? setOwn;
  const label = statusLabelOf(trip.labels);
  const asOf = policy?.createdAt ?? trip.createdAt;
  // สรุปที่ถูกซ่อนไม่นำมาแสดงแทนเหตุผล
  const summary = flag(policy, "summaryHidden") ? "" : (policy?.summaryTh ?? "");
  const reason = trip.reasonTh || summary;
  const hidden = hiddenNotes(policy);
  return (
    <div className="flex flex-col gap-4">
      {trip.distributed ? (
        // ผลจาก AI: เหตุผลเป็นข้อความธรรมดา (AICard ไม่แปลง HTML)
        <AICard
          answer={{
            text: reason ? `${S.aiPrefix} ${reason}` : S.noReason,
            grounded: true,
            evidence: [],
            assumptions: [],
            status_label: label,
            as_of: asOf,
          }}
        />
      ) : (
        // AI ใช้ไม่ได้: ไม่มีการ์ด AI ไม่มีสัดส่วน บอกว่าได้เส้นเร็วสุดและเพราะอะไร
        <Alert variant="warning" role="note" data-testid="not-distributed">
          <div className="flex flex-col gap-1">
            <AlertTitle>{S.fastestTitle}</AlertTitle>
            {reason ? (
              <AlertDescription>
                {S.fastestReason} {reason}
              </AlertDescription>
            ) : null}
          </div>
        </Alert>
      )}
      <HiddenNotice notes={hidden} />
      <section aria-labelledby="routes-h" className="flex flex-col gap-2">
        <h2 id="routes-h" className="text-h3 font-semibold">
          {S.routesHeading}
        </h2>
        <RouteOptionsPanel
          candidates={candidates}
          assignedId={assignedId}
          selectedId={selected}
          distributed={distributed}
          statusLabel={label}
          asOf={asOf}
          onSelect={select}
        />
      </section>
      {policy ? <ExplainPanel sections={explainSections(policy)} /> : null}
      {policy ? <SourceStatusList sources={policy.sources} /> : null}
    </div>
  );
}

/** ผลการจัดเส้น (UX3) ใต้ฟอร์มขอเดินทางในหน้า B1 */
export function TripResult({
  state,
  selectedId,
  onSelect,
}: { state: TripResultState } & RouteSelection) {
  if (state.status === "idle") return null;
  if (state.status === "deciding") return <Deciding job={state.job} />;
  if (state.status === "error") {
    return (
      <div className="flex flex-col gap-2">
        <ErrorText>{tripErrorMessage(state.error)}</ErrorText>
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={state.retry}>
          {S.retry}
        </Button>
      </div>
    );
  }
  return (
    <Ready
      key={`${state.trip.id}:${state.policy?.id ?? ""}`}
      trip={state.trip}
      policy={state.policy}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}
