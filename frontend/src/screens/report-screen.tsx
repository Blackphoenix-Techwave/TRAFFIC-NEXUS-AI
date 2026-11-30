import { LocateFixed } from "lucide-react";
import { useState } from "react";
import { ApiError, api, type LonLat } from "@/api/app";
import { requestLocation } from "@/map/location";
import { INCIDENT_TEXT } from "@/map/strings";
import { ErrorText } from "@/ui/components/display-parts";
import { TextButton } from "@/ui/components/navigation-parts";
import {
  LocationRow,
  ReportTypeTile,
  SafetyStatus,
  SuccessPanel,
  type ReportType,
} from "@/ui/components/voting";
import { Header } from "@/ui/layout/header";
import { PageLayout } from "@/ui/layout/layouts";
import { TabBar } from "@/ui/layout/tab-bar";
import { NavLink } from "./nav-link";
import { ReportForm, ReportMap, reportError, useTriage } from "./report-panel";
import { SCREEN_STRINGS } from "./strings";

const Q = SCREEN_STRINGS.quickReport;
const R = SCREEN_STRINGS.demo.report;
const T = SCREEN_STRINGS.trip;
export const REPORT_PATH = "/report";
const TYPES: ReportType[] = ["accident", "flood", "construction", "jam"];

interface Place {
  label: string;
  lonlat: LonLat;
}

/**
 * D8 · แจ้งเหตุด่วน 1 แตะ (`/report`) ตาม specs/screens/D8-QuickReport.md
 * แตะประเภท = ส่ง POST /incidents ทันที (ข้อความคือชื่อประเภท AI คัดกรองต่อ) แล้วแสดงสถานะคัดกรอง
 * ต่างจาก design เพราะไม่มีระบบรองรับ:
 * - SafetyStatus แสดงคำเตือนเสมอ: ระบบไม่ได้วัดความเร็วรถ จึงไม่อ้างว่า "รถหยุดนิ่ง"
 * - ไม่มีชื่อถนนของตำแหน่ง (ไม่มี reverse geocode) และไม่มีปุ่มเลิกทำ แนบรูป เพิ่มรายละเอียด
 * - "เปลี่ยน" เปิดแผนที่เลือกจุดในหน้านี้ และ "แจ้งแบบละเอียด" เปิดฟอร์มข้อความในหน้านี้ (ยังไม่มี /report/detail)
 */
export function ReportScreen() {
  const [place, setPlace] = useState<Place | null>(null);
  const [picking, setPicking] = useState(false);
  const [detailed, setDetailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outOfArea, setOutOfArea] = useState(false);
  const [sent, setSent] = useState<{ id: string; label: string } | null>(null);
  const triage = useTriage(sent?.id ?? null);

  const useMyLocation = async () => {
    setLocating(true);
    setError(null);
    const r = await requestLocation();
    setLocating(false);
    if (r.ok) setPlace({ label: Q.myLocation, lonlat: [r.point.lng, r.point.lat] });
    else setError(T.location[r.reason]);
  };

  const send = async (type: ReportType) => {
    if (sending) return;
    if (!place) {
      setError(Q.needPlace);
      return;
    }
    const label = Q.types[type];
    setSending(true);
    setError(null);
    setSent(null);
    try {
      const res = await api.reportIncident(place.lonlat, label);
      const id =
        typeof res === "object" && res !== null
          ? (res as { incident?: { id?: unknown } }).incident?.id
          : undefined;
      if (typeof id !== "string") throw new ApiError("INTERNAL", "", 200);
      setSent({ id, label });
    } catch (e) {
      setError(reportError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <PageLayout
      header={
        <Header title={Q.title} backHref="/" pathname={REPORT_PATH} linkComponent={NavLink} />
      }
      tabBar={<TabBar pathname={REPORT_PATH} linkComponent={NavLink} />}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <SafetyStatus safe={false} />
        <LocationRow
          place={place?.label ?? Q.noPlace}
          onChange={() => setPicking((v) => !v)}
        />
        <TextButton onClick={() => void useMyLocation()} disabled={locating} className="self-start">
          <LocateFixed aria-hidden="true" className="size-4" />
          {locating ? Q.locating : Q.useMyLocation}
        </TextButton>
        {picking ? (
          <ReportMap
            point={place?.lonlat ?? null}
            onPick={(p) => {
              setOutOfArea(false);
              setPlace({ label: Q.pickedPoint, lonlat: p });
              setPicking(false);
            }}
            onOutOfArea={() => setOutOfArea(true)}
          />
        ) : null}
        {outOfArea ? <ErrorText>{INCIDENT_TEXT.outOfArea}</ErrorText> : null}

        <h2 className="text-h2 font-semibold">
          {Q.question} <span className="text-body font-normal text-subtle-foreground">{Q.questionHint}</span>
        </h2>
        <div className="grid grid-cols-2 gap-3" aria-busy={sending || undefined}>
          {TYPES.map((t) => (
            <ReportTypeTile key={t} type={t} label={Q.types[t]} onSend={(x) => void send(x)} />
          ))}
        </div>
        {sending ? <p role="status">{Q.sending}</p> : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        {sent ? (
          <div className="flex flex-col gap-2">
            <SuccessPanel label={`${Q.sentPrefix} ${sent.label}`} />
            {triage ? (
              <p data-testid="triage-status" className="text-body-sm">
                {R.status[triage.status]}
                {triage.type ? ` · ${R.triageType} ${triage.type}` : ""}
              </p>
            ) : null}
          </div>
        ) : null}

        <TextButton onClick={() => setDetailed((v) => !v)} aria-expanded={detailed} className="self-center">
          {Q.detailed}
        </TextButton>
        {detailed ? (
          <ReportForm point={place?.lonlat ?? null} onClearPoint={() => setPlace(null)} />
        ) : null}
      </div>
    </PageLayout>
  );
}
