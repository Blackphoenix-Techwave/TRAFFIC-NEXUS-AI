import { useEffect, useId, useState } from "react";
import type { Camera } from "@/api/types";
import { AppLink, type LinkComponent } from "@/ui/lib/app-link";
import { safeUrl } from "@/ui/lib/safe-url";
import { Button } from "@/ui/primitives/button";
import { Switch } from "@/ui/primitives/switch";
import { UI_STRINGS } from "@/ui/strings.th";
import { DataStatusBadge } from "./data-status-badge";
import { LiveBadge } from "./display-parts";

const P = UI_STRINGS.photo;

/**
 * พรีวิวรูปก่อนส่ง (D3): สร้าง object URL แล้ว revoke ตอน unmount หรือเมื่อไฟล์เปลี่ยน
 * ไม่อ่าน EXIF และไม่มี fetch: ส่ง file กลับผ่าน onConfirm เท่านั้น (NFR5.2)
 */
export function PhotoPreview({
  file,
  alt,
  caption,
  onConfirm,
  onRetake,
  onPick,
}: {
  file: File;
  alt: string;
  caption?: string;
  onConfirm: (file: File) => void;
  onRetake?: () => void;
  onPick?: () => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [showBlur, setShowBlur] = useState(true);
  const labelId = useId();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <section className="flex flex-col gap-3">
      <figure className="flex flex-col gap-1">
        {src ? <img src={src} alt={alt} className="w-full rounded-xl border object-cover" /> : null}
        {caption ? (
          <figcaption className="text-caption text-subtle-foreground">{caption}</figcaption>
        ) : null}
      </figure>
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-body-sm font-medium">
          {P.showBlur}
        </span>
        <Switch aria-labelledby={labelId} checked={showBlur} onCheckedChange={setShowBlur} />
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onRetake}>
          {P.retake}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onPick}>
          {P.pick}
        </Button>
      </div>
      <Button type="button" onClick={() => onConfirm(file)}>
        {P.use}
      </Button>
    </section>
  );
}

export interface CameraCardProps {
  camera: Camera;
  /** รูปนิ่งของกล้อง (ผ่าน safeUrl ชนิด media) */
  snapshotSrc?: string;
  /** หมายเหตุจาก AI เช่น "AI พบเหตุ" */
  note?: string;
  href?: string;
  linkComponent?: LinkComponent;
}

/** การ์ดภาพนิ่งของกล้อง (A6) ภาพที่ไม่ผ่าน safeUrl จะไม่ถูกแสดง และมีป้ายสถานะข้อมูลของกล้อง (owner) */
export function CameraCard({ camera, snapshotSrc, note, href, linkComponent }: CameraCardProps) {
  const src = snapshotSrc ? safeUrl(snapshotSrc, "media") : null;
  const C = UI_STRINGS.cameraCard;
  const fresh =
    camera.freshness === "live" ? C.live : camera.freshness === "delayed" ? C.delayed : C.stale;
  return (
    <article
      aria-label={`${UI_STRINGS.rows.camera} ${camera.name}`}
      className="flex flex-col gap-2 rounded-xl border bg-card p-3"
    >
      {src ? (
        <img src={src} alt="" className="aspect-video w-full rounded-lg object-cover" />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-h3 font-bold">{camera.name}</h3>
        {camera.freshness === "live" ? <LiveBadge /> : null}
      </div>
      <p className="text-body-sm text-subtle-foreground">
        {camera.district} · {fresh}
        {note ? ` · ${note}` : ""}
      </p>
      <DataStatusBadge
        kind={camera.status_label}
        asOf={camera.as_of}
        size="sm"
        badgeScope="owner"
      />
      {href !== undefined ? (
        <AppLink
          href={href}
          linkComponent={linkComponent}
          className="inline-flex min-h-11 items-center text-body-sm font-semibold text-primary"
        >
          {UI_STRINGS.rows.openPrefix}
        </AppLink>
      ) : null}
    </article>
  );
}
