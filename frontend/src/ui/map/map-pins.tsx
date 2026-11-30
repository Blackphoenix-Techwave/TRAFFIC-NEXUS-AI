import { AlertTriangle, CarFront, Construction, Video, Waves } from "lucide-react";
import * as React from "react";
import { cn } from "@/ui/lib/utils";

// คัดลอกจาก dev-kit/components/traffic/map-pin.tsx: ปรับ import และไม่มี "use client"
const ICON = {
  accident: AlertTriangle,
  flood: Waves,
  construction: Construction,
  jam: CarFront,
} as const;
const COLOR = {
  accident: "border-jam text-jam",
  flood: "border-primary text-primary",
  construction: "border-heavy text-heavy",
  jam: "border-sim text-sim",
} as const;

export type IncidentPinKind = keyof typeof ICON;

/**
 * หมุดเหตุการณ์ที่วางเป็น marker บนแผนที่ (react-map-gl Marker)
 * verified = ขอบทึบ 3px · pending = ขอบประ · selected = ใหญ่ขึ้นและขอบสีพื้นหน้า
 * ส่วนประกอบของ Map: ป้ายสถานะข้อมูลอยู่ที่แผงควบคุมของชั้นข้อมูล ชื่อที่เข้าถึงได้บอกประเภท สถานะ และระยะ
 */
export function IncidentPin({
  kind,
  pending = false,
  selected = false,
  label,
  className,
  ...props
}: React.ComponentProps<"button"> & {
  kind: IncidentPinKind;
  pending?: boolean;
  selected?: boolean;
  label: string;
}) {
  const Icon = ICON[kind];
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        "flex size-11 items-center justify-center rounded-full border-3 bg-card shadow-md transition-[width,height]",
        COLOR[kind],
        pending && "border-dashed",
        selected && "z-(--z-pin) size-13 border-foreground",
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="size-5.5" strokeWidth={2} />
    </button>
  );
}

export function CameraPin({
  offline = false,
  selected = false,
  label,
  className,
  ...props
}: React.ComponentProps<"button"> & { offline?: boolean; selected?: boolean; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        "flex size-9 items-center justify-center rounded-[9px] border-2 border-card text-primary-foreground shadow-md",
        offline ? "bg-jam" : "bg-primary",
        selected && "size-11 border-3 border-foreground",
        className,
      )}
      {...props}
    >
      <Video aria-hidden="true" className="size-4.5" />
    </button>
  );
}
