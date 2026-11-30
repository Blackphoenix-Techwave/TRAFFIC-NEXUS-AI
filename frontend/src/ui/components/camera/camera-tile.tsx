import { useRef, useState, type KeyboardEvent } from "react";
import type { Camera } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { LiveBadge } from "@/ui/components/display-parts";
import { UiErrorBoundary } from "@/ui/components/ui-error-boundary";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { usePrefersReducedMotion } from "@/ui/lib/use-prefers-reduced-motion";
import { cn } from "@/ui/lib/utils";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";
import { AIDetections } from "./ai-detections";
import { VideoControls, VideoSeek, type SeekBackMinutes } from "./video-controls";
import { VideoPlayer, type AiBox } from "./video-player";

const C = UI_STRINGS.camera;

const FRESHNESS_TEXT: Record<Camera["freshness"], string> = {
  live: C.freshnessLive,
  delayed: C.freshnessDelayed,
  stale: C.freshnessStale,
};

export interface CameraTileProps {
  /** ชนิดของสัญญา (api/generated/schema.ts) ไม่แปลงชื่อฟิลด์ */
  camera: Camera;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** กรอบและรายการผลตรวจจับของ AI (ถ้ามี) */
  aiBoxes?: AiBox[];
  detections?: string[];
  detectionsTime?: string;
  /** ส่งมาเมื่อสตรีมรองรับการย้อนดู: ไม่ส่ง = ไม่แสดงปุ่มย้อนดู */
  onSeek?: (minutesBack: SeekBackMinutes) => void;
}

function CameraTileInner({
  camera,
  expanded: expandedProp,
  onExpandedChange,
  aiBoxes,
  detections = [],
  detectionsTime,
  onSeek,
}: CameraTileProps) {
  const rootRef = useRef<HTMLElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  // ผู้ที่ตั้ง prefers-reduced-motion ไม่ถูกเล่นเอง: เริ่มจากการกดของผู้ใช้ (WCAG 2.2.2)
  const [paused, setPaused] = useState(reducedMotion);
  const [showBoxes, setShowBoxes] = useState(true);
  const [seek, setSeek] = useState<SeekBackMinutes>(0);
  const [innerExpanded, setInnerExpanded] = useState(false);
  const expanded = expandedProp ?? innerExpanded;

  const setExpanded = (next: boolean) => {
    setInnerExpanded(next);
    onExpandedChange?.(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" && e.target === e.currentTarget && !expanded) {
      e.preventDefault();
      setExpanded(true);
    } else if (e.key === "Escape" && expanded) {
      e.preventDefault();
      setExpanded(false);
      rootRef.current?.focus();
    }
  };

  return (
    <section
      ref={rootRef}
      aria-label={camera.name}
      tabIndex={0}
      data-testid="camera-tile"
      data-expanded={expanded}
      onKeyDown={onKeyDown}
      className={cn("flex flex-col gap-3 rounded-xl border bg-card p-3", expanded && "gap-4")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-h3 font-bold">{camera.name}</h3>
        {camera.freshness === "live" ? <LiveBadge /> : null}
        <span
          data-testid="camera-freshness"
          data-freshness={camera.freshness}
          className="text-body-sm"
        >
          {FRESHNESS_TEXT[camera.freshness]}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? C.collapse : C.expand}
        </Button>
      </div>
      <p className="text-body-sm text-subtle-foreground">{camera.district}</p>
      <VideoPlayer
        src={camera.stream_url}
        label={`${C.videoPrefix} ${camera.name}`}
        paused={paused}
        showBoxes={showBoxes}
        aiBoxes={aiBoxes}
      />
      {/* หยุดได้เสมอ ทั้งตอนย่อและขยาย (WCAG 2.2.2) */}
      <VideoControls
        paused={paused}
        onPausedChange={setPaused}
        showBoxes={showBoxes}
        onShowBoxesChange={setShowBoxes}
      />
      {expanded ? (
        <>
          {onSeek ? (
            <VideoSeek
              value={seek}
              onChange={(m) => {
                setSeek(m);
                onSeek(m);
              }}
            />
          ) : null}
          <AIDetections items={detections} time={detectionsTime} />
        </>
      ) : null}
      {/* ทุกกล้องมีป้ายสถานะข้อมูลและเวลาข้อมูล (FR11.1) */}
      <DataStatusBadge
        kind={camera.status_label}
        asOf={camera.as_of}
        source={camera.source ?? undefined}
        size="sm"
        badgeScope="owner"
      />
    </section>
  );
}

/** ช่องวิดีโอของกริดกล้อง (US7.1): ห่อ UiErrorBoundary (E-UI-CAMERA-01) */
export function CameraTile(props: CameraTileProps) {
  return (
    <UiErrorBoundary component="CameraTile" code={UI_ERROR_CODES.camera}>
      <CameraTileInner {...props} />
    </UiErrorBoundary>
  );
}
