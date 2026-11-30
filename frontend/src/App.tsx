import { useEffect, useState } from "react";
import { REPORT_PATH, ReportScreen } from "@/screens/report-screen";
import { ROUTE_PATH, RouteScreen } from "@/screens/route-screen";
import { navigate, usePathname } from "@/screens/router";
import { SEARCH_PATH, SearchScreen } from "@/screens/search-screen";
import { StaffScreen } from "@/screens/staff-screen";
import type { Place, TripEndpoints } from "@/screens/trip-types";
import { UserScreen } from "@/screens/user-screen";
import { useMediaQuery } from "@/screens/use-media-query";
import { useTripResult } from "@/screens/use-trip-result";
import type { View } from "@/screens/view-switch";

export function App() {
  const [view, setView] = useState<View>("user");
  const desktop = useMediaQuery("(min-width: 1024px)");
  const path = usePathname();
  // ต้นทางและปลายทางอยู่ในหน่วยความจำเท่านั้น ไม่เก็บลง storage (เก็บแค่ tripId หลังขอเดินทาง)
  const [endpoints, setEndpoints] = useState<TripEndpoints>({ from: null, to: null });
  // ทริปและเส้นที่เลือกดูอยู่ที่นี่ หน้า /route (การ์ด) และหน้า / (เส้นบนแผนที่) ใช้ชุดเดียวกัน
  const trip = useTripResult();
  const [selectedRoute, setSelectedRoute] = useState<string | undefined>();
  const tripKey =
    trip.state.status === "ready" ? `${trip.state.trip.id}:${trip.state.policy?.id ?? ""}` : "";
  // ทริปหรือนโยบายใหม่: กลับไปดูเส้นที่ระบบจัด
  useEffect(() => setSelectedRoute(undefined), [tripKey]);
  const selection = { selectedId: selectedRoute, onSelect: setSelectedRoute };

  if (path === SEARCH_PATH) {
    return (
      <SearchScreen
        onSelect={(p: Place) => {
          setEndpoints((e) => ({ ...e, to: { label: p.name, lonlat: p.lonlat } }));
          navigate(ROUTE_PATH);
        }}
      />
    );
  }
  if (path === REPORT_PATH) return <ReportScreen />;
  if (path === ROUTE_PATH) {
    return (
      <RouteScreen
        value={endpoints}
        onChange={setEndpoints}
        result={trip.state}
        onRequested={trip.start}
        selection={selection}
      />
    );
  }
  return view === "staff" ? (
    <StaffScreen view={view} onViewChange={setView} />
  ) : (
    <UserScreen
      desktop={desktop}
      view={view}
      onViewChange={setView}
      result={trip.state}
      selection={selection}
      // FE5: หลุดเส้นระหว่างนำทาง ได้ทริปใหม่แล้วโหลดผลแบบเดียวกับหน้า /route
      onTripRequested={trip.start}
    />
  );
}
