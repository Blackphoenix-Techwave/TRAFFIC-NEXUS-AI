import { useState } from "react";
import { StaffScreen } from "@/screens/staff-screen";
import { UserScreen } from "@/screens/user-screen";
import { useMediaQuery } from "@/screens/use-media-query";
import type { View } from "@/screens/view-switch";
export function App() {
  const [view, setView] = useState<View>("user");
  const desktop = useMediaQuery("(min-width: 1024px)");
  return view === "staff" ? (
    <StaffScreen view={view} onViewChange={setView} />
  ) : (
    <UserScreen desktop={desktop} view={view} onViewChange={setView} />
  );
}
