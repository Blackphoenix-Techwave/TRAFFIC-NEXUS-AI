import { cn } from "@/ui/lib/utils";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

const C = UI_STRINGS.camera;

export interface VideoControlsProps {
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  showBoxes: boolean;
  onShowBoxesChange: (show: boolean) => void;
  /** ไม่ส่ง = ไม่แสดงปุ่มเต็มจอ */
  onFullscreen?: () => void;
  disabled?: boolean;
}

/** ปุ่มหยุด/เล่น กรอบ AI และเต็มจอ: หยุดได้เสมอ (WCAG 2.2.2) */
export function VideoControls({
  paused,
  onPausedChange,
  showBoxes,
  onShowBoxesChange,
  onFullscreen,
  disabled = false,
}: VideoControlsProps) {
  return (
    <div role="group" aria-label={C.controlsGroup} className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={paused ? C.resume : C.pause}
        onClick={() => onPausedChange(!paused)}
      >
        {paused ? C.resumeText : C.pauseText}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-pressed={showBoxes}
        onClick={() => onShowBoxesChange(!showBoxes)}
      >
        {C.aiBoxes}
      </Button>
      {onFullscreen ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={C.fullscreen}
          onClick={onFullscreen}
        >
          {C.fullscreenText}
        </Button>
      ) : null}
    </div>
  );
}

export type SeekBackMinutes = 0 | 5 | 10 | 15;

const OFFSETS: SeekBackMinutes[] = [15, 10, 5, 0];

export interface VideoSeekProps {
  /** จำนวนนาทีที่ย้อนดู 0 = สด */
  value: SeekBackMinutes;
  onChange: (minutesBack: SeekBackMinutes) => void;
  disabled?: boolean;
}

/** ย้อนดู −15/−10/−5/สด: เป็นปุ่ม ไม่ใช่การลาก (WCAG 2.5.7) */
export function VideoSeek({ value, onChange, disabled = false }: VideoSeekProps) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-caption text-subtle-foreground">{C.seekLabel}</p>
      <div role="group" aria-label={C.seekLabel} className="flex gap-2">
        {OFFSETS.map((m) => (
          <Button
            key={m}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-pressed={value === m}
            className={cn(value === m && "border-primary bg-accent")}
            onClick={() => onChange(m)}
          >
            {m === 0 ? C.seekLive : `−${m} ${C.seekMinusSuffix}`}
          </Button>
        ))}
      </div>
    </div>
  );
}
