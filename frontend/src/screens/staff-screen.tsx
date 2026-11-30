import { useId, useState } from "react";
import { ErrorText } from "@/ui/components/display-parts";
import { ExplainPanel } from "@/ui/components/explain-panel";
import { StatTiles } from "@/ui/components/profile";
import { StatusBadge } from "@/ui/components/status-badge";
import { Header } from "@/ui/layout/header";
import { PageLayout } from "@/ui/layout/layouts";
import { formatClock } from "@/ui/lib/format-as-of";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/ui/primitives/alert-dialog";
import { Button } from "@/ui/primitives/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/ui/primitives/card";
import { Input } from "@/ui/primitives/input";
import { Progress } from "@/ui/primitives/progress";
import { NavLink } from "./nav-link";
import { ReportPanel } from "./report-panel";
import type { CorridorCandidate, CorridorView } from "./staff-types";
import { SCREEN_STRINGS } from "./strings";
import { TestloadPanel } from "./testload-panel";
import { HiddenNotice, SourceStatusList, explainFrom } from "./trip-result";
import { useDistribution, type RefreshState } from "./use-distribution";
import { ViewSwitch, type View } from "./view-switch";

const S = SCREEN_STRINGS.staff;
const C = S.corridor;
const R = SCREEN_STRINGS.result;

function PinForm({ error, onSubmit }: { error: string | null; onSubmit: (pin: string) => void }) {
  const [value, setValue] = useState("");
  const errorId = useId();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
        setValue("");
      }}
    >
      <p className="text-body-sm text-subtle-foreground">{S.pin.hint}</p>
      <label className="flex flex-col gap-1 text-body-sm font-medium">
        {S.pin.label}
        <Input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error ? <ErrorText id={errorId}>{error}</ErrorText> : null}
      <Button type="submit" className="w-fit">
        {S.pin.submit}
      </Button>
    </form>
  );
}

/** สถานะ "AI กระจายอัตโนมัติ" และปุ่มหยุด/เปิด พร้อมยืนยัน */
function AutoControl({
  enabled,
  modelCalls,
  busy,
  onChange,
}: {
  enabled: boolean;
  modelCalls: number;
  busy: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const A = S.auto;
  return (
    <section aria-labelledby="auto-h" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="auto-h" className="text-h3 font-semibold">
          {A.heading}
        </h2>
        {enabled ? (
          <StatusBadge status="free">{A.on}</StatusBadge>
        ) : (
          <StatusBadge status="jam">{A.off}</StatusBadge>
        )}
      </div>
      <p className="text-body-sm text-subtle-foreground">
        {A.modelCalls} {modelCalls} {A.times}
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant={enabled ? "destructive-outline" : "default"}
            loading={busy}
            className="w-fit"
          >
            {enabled ? A.stop : A.start}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{enabled ? A.confirmStopTitle : A.confirmStartTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {enabled ? A.confirmStopBody : A.confirmStartBody}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{A.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant={enabled ? "destructive" : "default"}
              onClick={() => onChange(!enabled)}
            >
              {A.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

const total = (c: { user: number; simulated: number }) => c.user + c.simulated;

/** หนึ่งเส้นผู้สมัคร: สัดส่วนเป้า (AI) หลังตรวจกรอบ และที่จัดจริง แยกผู้ใช้จริงกับคำขอทดสอบ */
function CandidateRow({ c, corridorAssigned }: { c: CorridorCandidate; corridorAssigned: number }) {
  const got = total(c.assigned);
  const actualPct = corridorAssigned > 0 ? Math.round((got / corridorAssigned) * 100) : 0;
  const roads = c.roadNames?.length ? c.roadNames.join(" · ") : "";
  const name = roads ? `${c.id} · ${roads}` : c.id;
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border p-3" data-testid={`candidate-${c.id}`}>
      <span className="font-semibold">{name}</span>
      <span className="text-body-sm">
        {C.target} {c.share}% · {C.applied} {c.appliedShare}% · {C.actual} {actualPct}%
      </span>
      <Progress value={actualPct} aria-label={`${C.shareLabel} ${name}`} />
      <span className="text-caption text-subtle-foreground">
        {C.actual}: {C.user} {c.assigned.user} · {C.sim} {c.assigned.simulated} (SIMULATED)
      </span>
    </li>
  );
}

function hiddenNotesOf(corridor: CorridorView): string[] {
  const notes: string[] = corridor.summaryHidden ? [R.summaryHidden] : [];
  for (const c of corridor.candidates) {
    if (c.reasonHidden) notes.push(`${R.reasonHiddenPrefix} ${c.id} ${R.reasonHiddenSuffix}`);
  }
  return notes;
}

function CorridorCard({
  corridor,
  refresh,
  onRefresh,
  enabled,
}: {
  corridor: CorridorView;
  refresh?: RefreshState;
  onRefresh: () => void;
  enabled: boolean;
}) {
  const assigned = corridor.candidates.reduce((n, c) => n + total(c.assigned), 0);
  const asOf = corridor.decidedAt ?? new Date().toISOString();
  const decided = corridor.decidedAt ? formatClock(corridor.decidedAt) : null;
  const summary = corridor.summaryHidden ? "" : (corridor.summaryTh ?? "");
  return (
    <Card data-testid={`corridor-${corridor.id}`}>
      <CardHeader>
        <CardTitle>
          {C.prefix} {corridor.id}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <StatTiles
          stats={[
            { label: C.users, value: String(corridor.activeTrips.user) },
            { label: C.simulated, value: String(corridor.activeTrips.simulated) },
            { label: C.candidates, value: String(corridor.candidates.length) },
          ]}
          statusLabel="GENERIC_ASSUMPTION"
          asOf={asOf}
        />
        {corridor.deciding ? <p role="status">{C.deciding}</p> : null}
        {!corridor.policyId ? <p className="text-body-sm">{C.noPolicy}</p> : null}
        {corridor.expired ? <p className="text-body-sm text-heavy-ink">▲ {C.expired}</p> : null}
        {corridor.lastError ? (
          <ErrorText>
            {C.lastError} {corridor.lastError}
          </ErrorText>
        ) : null}
        {summary ? (
          <p className="text-body whitespace-pre-line">
            {R.aiPrefix} {summary}
          </p>
        ) : null}
        <p className="text-caption text-subtle-foreground">
          {decided ? `${C.decidedAt} ${decided}` : null}
          {corridor.trigger ? ` · ${C.trigger} ${corridor.trigger}` : null}
        </p>
        <HiddenNotice notes={hiddenNotesOf(corridor)} />
        {corridor.candidates.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {corridor.candidates.map((c) => (
              <CandidateRow key={c.id} c={c} corridorAssigned={assigned} />
            ))}
          </ul>
        ) : null}
        <ExplainPanel sections={explainFrom(corridor.evidence, corridor.adjustments, asOf)} />
        <SourceStatusList sources={corridor.sources} headingLevel={3} />
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            disabled={!enabled}
            loading={refresh?.status === "running"}
            loadingText={C.refreshing}
            onClick={onRefresh}
          >
            {C.refresh}
          </Button>
          {refresh?.status === "done" ? (
            <p role="status" className="text-caption text-free-text">
              {C.refreshDone}
            </p>
          ) : null}
          {refresh?.status === "error" ? <ErrorText>{refresh.message}</ErrorText> : null}
        </div>
      </CardContent>
    </Card>
  );
}

/** หน้าเจ้าหน้าที่ (UX4): การกระจายสด ปุ่มหยุด/เปิด และให้ AI ตัดสินใหม่ */
export function StaffScreen({
  view,
  onViewChange,
  pollMs,
}: {
  view: View;
  onViewChange: (v: View) => void;
  pollMs?: number;
}) {
  const d = useDistribution(pollMs);
  return (
    <PageLayout header={<Header title={S.title} pathname="/staff" linkComponent={NavLink} />}>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <ViewSwitch view={view} onChange={onViewChange} />
        <h2 className="text-h2 font-semibold">{S.heading}</h2>
        {d.needPin ? (
          <PinForm error={d.pinError} onSubmit={d.submitPin} />
        ) : (
          <>
            {d.error ? <ErrorText>{d.error}</ErrorText> : null}
            {!d.view && !d.error ? <p role="status">{S.loading}</p> : null}
            {d.view ? (
              <>
                <AutoControl
                  enabled={d.view.enabled}
                  modelCalls={d.view.modelCalls}
                  busy={d.toggling}
                  onChange={(on) => void d.setEnabled(on)}
                />
                <p className="text-body-sm text-subtle-foreground">{d.view.noteTh ?? S.simNote}</p>
                {d.view.corridors.length === 0 ? (
                  <p className="text-body-sm">{S.empty}</p>
                ) : (
                  d.view.corridors.map((c) => (
                    <CorridorCard
                      key={c.id}
                      corridor={c}
                      enabled={d.view?.enabled ?? false}
                      refresh={d.refresh[c.id]}
                      onRefresh={() => void d.refreshCorridor(c.id)}
                    />
                  ))
                )}
                <section aria-labelledby="demo-h" className="flex flex-col gap-3">
                  <h2 id="demo-h" className="text-h2 font-semibold">
                    {SCREEN_STRINGS.demo.heading}
                  </h2>
                  <TestloadPanel
                    pin={d.pin}
                    onOperatorError={d.onOperatorError}
                    onChanged={() => void d.reload()}
                  />
                  <ReportPanel />
                </section>
              </>
            ) : null}
          </>
        )}
      </div>
    </PageLayout>
  );
}
