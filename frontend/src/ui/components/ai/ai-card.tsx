import { useState, type ReactNode } from "react";
import type { Labelled } from "@/ui/result-components";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { ExplainPanel, type ExplainSection } from "@/ui/components/explain-panel";
import { Alert, AlertDescription, AlertTitle } from "@/ui/primitives/alert";
import { Button } from "@/ui/primitives/button";
import { Checkbox } from "@/ui/primitives/checkbox";
import { FieldRow } from "@/ui/primitives/field-row";
import { UI_STRINGS } from "@/ui/strings.th";

const A = UI_STRINGS.ai;

/** คำตอบของ AI ที่ U13 ส่งมา (W8) ชนิดนี้ไม่อยู่ในสัญญา OpenAPI ปัจจุบัน จึงประกาศเฉพาะ props ของคอมโพเนนต์ */
export type AiAnswerData = Labelled & {
  text: string;
  grounded: boolean;
  assumptions: string[];
  evidence: string[];
};

export interface AICardProps {
  answer?: AiAnswerData;
  loading?: boolean;
  /** AI แบบ hosted และผู้ใช้ยังไม่ยินยอมให้ส่งข้อมูลออก */
  consentNeeded?: boolean;
  onConsent?: () => void;
  onStop?: () => void;
}

function Card({ children, state }: { children: ReactNode; state: string }) {
  return (
    <article
      data-testid="ai-card"
      data-state={state}
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      {children}
    </article>
  );
}

function Consent({ onConsent }: { onConsent?: () => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Card state="consent_needed">
      <p className="text-body-sm">{A.consentBody}</p>
      <FieldRow>
        <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
        <span>{A.consentLabel}</span>
      </FieldRow>
      {/* ปุ่มกดได้เมื่อติ๊กแล้วเท่านั้น: ผูก disabled กับค่า checkbox ตรง ๆ */}
      <Button type="button" disabled={!checked} onClick={() => onConsent?.()}>
        {A.consentContinue}
      </Button>
    </Card>
  );
}

/**
 * การ์ดคำตอบ AI (W8): ข้อความคำตอบแสดงเฉพาะเมื่อ grounded เป็นจริง
 * เรนเดอร์เป็นข้อความธรรมดา (pre-line) ไม่แปลง Markdown ไม่มี HTML
 */
export function AICard({
  answer,
  loading = false,
  consentNeeded = false,
  onConsent,
  onStop,
}: AICardProps) {
  if (consentNeeded) return <Consent onConsent={onConsent} />;

  if (loading) {
    return (
      <Card state="loading">
        <p role="status" className="flex items-center gap-2 text-body-sm">
          <span aria-hidden="true" className="inline-flex gap-1">
            <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
            <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
            <span className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
          </span>
          {A.analyzing}
        </p>
        {onStop ? (
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => onStop()}>
              {A.stop}
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }

  if (!answer) return null;

  const badge = (
    <DataStatusBadge kind={answer.status_label} asOf={answer.as_of} size="sm" badgeScope="owner" />
  );

  if (!answer.grounded) {
    // ไม่แสดงข้อความคำตอบที่ไม่มีหลักฐานรองรับ
    return (
      <Card state="insufficient">
        <Alert variant="warning" role="note">
          <div className="flex flex-col gap-1">
            <AlertTitle>{A.insufficientTitle}</AlertTitle>
            <AlertDescription>{A.insufficientBody}</AlertDescription>
          </div>
        </Alert>
        {badge}
      </Card>
    );
  }

  const sections: ExplainSection[] = [];
  const toItems = (texts: string[]) =>
    texts.map((text) => ({ text, statusLabel: answer.status_label, asOf: answer.as_of }));
  if (answer.evidence.length > 0)
    sections.push({ title: A.evidence, items: toItems(answer.evidence) });
  if (answer.assumptions.length > 0)
    sections.push({ title: A.assumptions, items: toItems(answer.assumptions) });

  return (
    <Card state="default">
      <p data-testid="ai-answer-text" className="text-body whitespace-pre-line">
        {answer.text}
      </p>
      {badge}
      <ExplainPanel sections={sections} />
    </Card>
  );
}

/** บันทึกคำตอบ AI: คำตอบใหม่ประกาศแบบ polite (role="log") */
export function AiAnswerLog({ children }: { children: ReactNode }) {
  return (
    <div role="log" aria-live="polite" aria-label={A.logLabel} className="flex flex-col gap-3">
      {children}
    </div>
  );
}
