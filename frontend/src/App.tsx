import { useState } from "react";
import { ROUTE_PATH, RouteScreen } from "@/screens/route-screen";
import { navigate, usePathname } from "@/screens/router";
import { SEARCH_PATH, SearchScreen } from "@/screens/search-screen";
import { StaffScreen } from "@/screens/staff-screen";
import type { Place, TripEndpoints } from "@/screens/trip-types";
import { UserScreen } from "@/screens/user-screen";
import { useMediaQuery } from "@/screens/use-media-query";
import type { View } from "@/screens/view-switch";

export function App() {
  const [view, setView] = useState<View>("user");
  const desktop = useMediaQuery("(min-width: 1024px)");
  const path = usePathname();
  // ต้นทางและปลายทางอยู่ในหน่วยความจำเท่านั้น ไม่เก็บลง storage (เก็บแค่ tripId หลังขอเดินทาง)
  const [endpoints, setEndpoints] = useState<TripEndpoints>({ from: null, to: null });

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
  if (path === ROUTE_PATH) return <RouteScreen value={endpoints} onChange={setEndpoints} />;
  return view === "staff" ? (
    <StaffScreen view={view} onViewChange={setView} />
  ) : (
    <UserScreen desktop={desktop} view={view} onViewChange={setView} />
  );
}
