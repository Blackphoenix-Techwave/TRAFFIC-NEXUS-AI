import { ArrowUpDown, LocateFixed, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EndpointPicker, type EndpointKey } from "@/map";
import { requestLocation } from "@/map/location";
import { ENDPOINT_TEXT } from "@/map/strings";
import { ErrorText } from "@/ui/components/display-parts";
import { SearchResultRow } from "@/ui/components/lists";
import { TextButton } from "@/ui/components/navigation-parts";
import { RouteEndpoints } from "@/ui/components/route";
import { Header } from "@/ui/layout/header";
import { PageLayout } from "@/ui/layout/layouts";
import { TabBar } from "@/ui/layout/tab-bar";
import { Button } from "@/ui/primitives/button";
import { NavLink } from "./nav-link";
import { SCREEN_STRINGS } from "./strings";
import { requestTrip, tripErrorMessage } from "./trip-api";
import { TripResult, type RouteSelection } from "./trip-result";
import type { LonLat, Place, TripEndpoints, TripRequestResult } from "./trip-types";
import { usePlaceSearch } from "./use-place-search";
import type { TripResultState } from "./use-trip-result";

const S = SCREEN_STRINGS.trip;
export const ROUTE_PATH = "/route";
export const SEARCH_HREF = "/search";

export interface RouteScreenProps {
  value: TripEndpoints;
  onChange: (next: TripEndpoints) => void;
  /** ผลการจัดเส้น (ยกขึ้นไปที่ App เพื่อให้แผนที่หน้า / ใช้ทริปเดียวกัน) */
  result: TripResultState;
  /** ได้ผลเมื่อ POST /trips สำเร็จ: trip (จัดเส้นแล้ว) หรือ job (AI กำลังตัดสิน) */
  onRequested: (result: TripRequestResult) => void;
  selection?: RouteSelection;
}

/**
 * B1 · เส้นทาง (`/route`) ตาม specs/screens/B1-PublicRoute.md เฉพาะส่วนของ UX2:
 * จุดเริ่มต้น (ช่องกรอก) ปลายทาง (ลิงก์ไป /search) และปุ่มขอเดินทาง → POST /trips
 * ยังไม่มี: ตัวเลือกเวลาออก คำแนะนำ AI และการ์ดเส้นทาง เพราะเป็นงาน UX3 และข้อมูลมาจากผลของ /trips
 */
export function RouteScreen({ value, onChange, result, onRequested, selection }: RouteScreenProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // ช่องจุดเริ่มต้นแสดงชื่อที่เลือกไว้ ถ้ายังไม่เลือกแสดงข้อความที่กำลังพิมพ์
  const fromText = value.from?.label ?? typed;
  const search = usePlaceSearch(value.from ? "" : typed);

  const change = (next: TripEndpoints) => {
    setError(null);
    onChange(next);
  };

  const onFromChange = (text: string) => {
    setTyped(text);
    change({ ...value, from: null });
  };

  const choose = (place: Place) => {
    setTyped("");
    change({ ...value, from: { label: place.name, lonlat: place.lonlat } });
  };

  const useMyLocation = async () => {
    setLocating(true);
    setError(null);
    const r = await requestLocation();
    setLocating(false);
    if (r.ok) {
      setTyped("");
      change({ ...value, from: { label: S.myLocation, lonlat: [r.point.lng, r.point.lat] } });
    } else {
      setError(S.location[r.reason]);
    }
  };

  // ปักหมุดบนแผนที่ (ต่อจาก FE4): ใช้ชื่อคงที่ ไม่แสดงพิกัดเป็นตัวเลข
  const pickOnMap = (key: EndpointKey, lonlat: LonLat) => {
    setTyped("");
    change({ ...value, [key]: { label: ENDPOINT_TEXT.pickedName, lonlat } });
  };
  const swap = () => {
    setTyped("");
    change({ from: value.to, to: value.from });
  };

  const submit = async () => {
    const { from, to } = value;
    if (!from || !to || submitting) return;
    if (from.lonlat[0] === to.lonlat[0] && from.lonlat[1] === to.lonlat[1]) {
      setError(S.sameEndpoints);
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setSubmitting(true);
    setError(null);
    try {
      const r = await requestTrip(from.lonlat, to.lonlat, controller.signal);
      // ผลการจัดเส้น (UX3): App รอ job แล้วโหลดทริป เก็บเฉพาะ tripId ไม่เก็บพิกัด
      onRequested(r);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(tripErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageLayout
      header={<Header title={S.title} pathname={ROUTE_PATH} linkComponent={NavLink} />}
      tabBar={<TabBar pathname={ROUTE_PATH} linkComponent={NavLink} />}
    >
      <form
        className="mx-auto flex max-w-3xl flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <RouteEndpoints
          from={fromText}
          onFromChange={onFromChange}
          to={value.to?.label ?? S.toPlaceholder}
          toHref={SEARCH_HREF}
          linkComponent={NavLink}
        />
        <div className="flex items-center justify-between gap-2">
          <TextButton onClick={() => void useMyLocation()} disabled={locating}>
            <LocateFixed aria-hidden="true" className="size-4" />
            {locating ? S.locating : S.useMyLocation}
          </TextButton>
          <TextButton onClick={() => setMapOpen((v) => !v)} aria-expanded={mapOpen}>
            <MapPin aria-hidden="true" className="size-4" />
            {mapOpen ? S.hideMap : S.pickOnMap}
          </TextButton>
          <Button type="button" variant="outline" size="icon" aria-label={S.swap} onClick={swap}>
            <ArrowUpDown aria-hidden="true" />
          </Button>
        </div>
        {mapOpen ? (
          <EndpointPicker
            from={value.from?.lonlat ?? null}
            to={value.to?.lonlat ?? null}
            onPick={pickOnMap}
          />
        ) : null}
        <div aria-live="polite">
          {search.status === "loading" ? (
            <p className="text-caption text-subtle-foreground">{S.searching}</p>
          ) : null}
          {search.status === "error" ? <ErrorText>{S.error.searchFailed}</ErrorText> : null}
          {search.status === "done" && search.places.length === 0 ? (
            <p className="text-caption text-subtle-foreground">{S.noResults}</p>
          ) : null}
        </div>
        {search.status === "done" && search.places.length > 0 ? (
          <ul aria-label={S.resultsLabel} className="flex flex-col gap-2">
            {search.places.map((p) => (
              <li key={p.id}>
                <SearchResultRow name={p.name} address={p.nameEn ?? undefined} onSelect={() => choose(p)} />
              </li>
            ))}
          </ul>
        ) : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          type="submit"
          disabled={!value.from || !value.to}
          loading={submitting}
          loadingText={S.submitting}
        >
          {S.submit}
        </Button>
        <TripResult
          state={result}
          selectedId={selection?.selectedId}
          onSelect={selection?.onSelect}
        />
      </form>
    </PageLayout>
  );
}
