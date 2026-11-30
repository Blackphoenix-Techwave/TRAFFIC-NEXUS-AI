import { useEffect, useRef, useState } from "react";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { safeUrl } from "@/ui/lib/safe-url";
import { cn } from "@/ui/lib/utils";
import { Button } from "@/ui/primitives/button";
import { Skeleton } from "@/ui/primitives/skeleton";
import { UI_STRINGS } from "@/ui/strings.th";

const C = UI_STRINGS.camera;

/** เวลารอภาพแรกสูงสุด (นับรวมการโหลด chunk ของ hls.js) ตาม security-design หัวข้อ 6 */
export const VIDEO_LOAD_TIMEOUT_MS = 10_000;

export type VideoState = "loading" | "playing" | "error";

/** กรอบผลตรวจจับของ AI เป็นเปอร์เซ็นต์ของภาพ (0–100) */
export interface AiBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VideoPlayerProps {
  /** stream_url ของกล้อง: ต้องผ่าน safeUrl ชนิด media มิฉะนั้นเข้า error โดยไม่โหลด */
  src: string;
  /** ชื่อที่ screen reader อ่านของวิดีโอ เช่น "วิดีโอจากกล้อง แยกอโศก" */
  label: string;
  paused?: boolean;
  offline?: boolean;
  showBoxes?: boolean;
  aiBoxes?: AiBox[];
  onStateChange?: (state: VideoState) => void;
  onRetry?: () => void;
  className?: string;
}

/**
 * ตัวเล่น HLS: ลำดับใน effect ตาม security-design หัวข้อ 6 (R-09)
 * 1 ตรวจ safeUrl  2 เริ่มตัวจับเวลา 10 วินาที  3 src ตรงหรือ import("hls.js")  4 ดัก error ร้ายแรง
 * 5 loadeddata ล้างตัวจับเวลา  6 cleanup: ล้างเวลา ตั้ง cancelled และ hls.destroy()
 * เป็นส่วนประกอบของ CameraTile: ป้ายสถานะข้อมูลอยู่ที่ CameraTile
 */
export function VideoPlayer({
  src,
  label,
  paused = false,
  offline = false,
  showBoxes = false,
  aiBoxes = [],
  onStateChange,
  onRetry,
  className,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<VideoState>(offline ? "error" : "loading");
  const [attempt, setAttempt] = useState(0);
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  useEffect(() => {
    onStateChangeRef.current?.(state);
  }, [state]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    const timer: { id?: ReturnType<typeof setTimeout> } = {};
    let hls: { destroy: () => void } | null = null;

    const fail = () => {
      if (cancelled) return;
      clearTimeout(timer.id);
      // หยุดดึงข้อมูลทันทีเมื่อล้ม ไม่รอ cleanup
      hls?.destroy();
      hls = null;
      setState("error");
      // NFR12.1: log เฉพาะรหัสและชื่อคอมโพเนนต์
      console.error({ code: UI_ERROR_CODES.camera, component: "VideoPlayer" });
    };
    const onLoaded = () => {
      if (cancelled) return;
      clearTimeout(timer.id);
      setState("playing");
    };

    if (offline) {
      setState("error");
      return;
    }
    // 1
    const safe = safeUrl(src, "media");
    if (!safe) {
      fail();
      return;
    }
    setState("loading");
    // 2
    timer.id = setTimeout(fail, VIDEO_LOAD_TIMEOUT_MS);
    // 4 และ 5
    video.addEventListener("error", fail);
    video.addEventListener("loadeddata", onLoaded);
    // 3
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = safe;
    } else {
      import("hls.js")
        .then((mod) => {
          if (cancelled) return;
          const Hls = mod.default;
          if (!Hls.isSupported()) {
            fail();
            return;
          }
          const instance = new Hls();
          hls = instance;
          instance.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) fail();
          });
          instance.loadSource(safe);
          instance.attachMedia(video);
        })
        .catch(fail);
    }
    // 6
    return () => {
      cancelled = true;
      clearTimeout(timer.id);
      video.removeEventListener("error", fail);
      video.removeEventListener("loadeddata", onLoaded);
      hls?.destroy();
      hls = null;
      // หยุดการดึงข้อมูลของเส้นทาง src ตรง (Safari) ด้วย removeAttribute แล้ว load()
      video.removeAttribute("src");
      video.load();
    };
  }, [src, offline, attempt]);

  // หยุดได้เสมอ (WCAG 2.2.2): ผู้เรียกควบคุมด้วย paused
  useEffect(() => {
    const video = videoRef.current;
    if (!video || state === "error") return;
    if (paused) {
      video.pause();
    } else {
      void Promise.resolve(video.play()).catch(() => {});
    }
  }, [paused, state]);

  const retry = () => {
    onRetry?.();
    setAttempt((a) => a + 1);
  };

  return (
    <div
      data-testid="video-player"
      data-state={state}
      className={cn(
        "relative aspect-video w-full overflow-hidden rounded-xl bg-foreground",
        className,
      )}
    >
      <video
        ref={videoRef}
        aria-label={label}
        muted
        playsInline
        preload="none"
        className={cn("size-full object-cover", state === "error" && "hidden")}
      />
      {state === "loading" ? (
        <>
          <Skeleton className="absolute inset-0 rounded-none" />
          <p role="status" className="sr-only">
            {C.loading}
          </p>
        </>
      ) : null}
      {state === "playing" && showBoxes
        ? aiBoxes.map((b) => (
            <span
              key={b.id}
              aria-hidden="true"
              data-testid="ai-box"
              className="absolute rounded-sm border-2 border-heavy"
              style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }}
            />
          ))
        : null}
      {state === "error" ? (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card p-4 text-center"
        >
          <p className="text-body font-semibold">{C.notReady}</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            {C.retry}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
