import type { Policy, Trip } from "@/api/app";
import { tripRoutes } from "./from-api";
import { RouteLayers } from "./RouteLayers";
export interface TripRouteLayersProps {
  trip: Trip;
  policy: Policy | null;
  /** เส้นที่ผู้ใช้เลือกดู (ไม่เปลี่ยนเส้นที่ระบบจัด) */
  selectedId?: string;
  onSelect?: (id: string) => void;
}
/**
 * วาดเส้นของทริปบนแผนที่จากผล `GET /api/trips/{id}` ใส่เป็น children ของ `MapPanel`
 * ใช้คู่กับ `RouteOptionsPanel` โดยส่ง `selectedId` และ `onSelect` ชุดเดียวกัน
 */
export function TripRouteLayers({ trip, policy, selectedId, onSelect }: TripRouteLayersProps) {
  const { candidates, assignedId, distributed } = tripRoutes(trip, policy);
  return (
    <RouteLayers
      candidates={candidates}
      assignedId={assignedId}
      selectedId={selectedId}
      distributed={distributed}
      onSelect={onSelect}
    />
  );
}
