import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/ui/primitives/button";
import { Slider } from "@/ui/primitives/slider";
import { formatClock } from "@/ui/lib/format-as-of";
import { UI_STRINGS } from "@/ui/strings.th";

const S = UI_STRINGS.timeSlider;
const SPEEDS = [0.5, 1, 2, 4] as const;
export type TimeSliderSpeed = (typeof SPEEDS)[number];

export interface TimeSliderProps {
  durationMin: number;
  value: number;
  onChange: (tMin: number) => void;
  startAt?: string;
  speed?: TimeSliderSpeed;
  playing?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  disabled?: boolean;
}

// เลื่อนและเล่นเวลาจำลองทีละ 1 นาที (FR5.4, W6) การเล่นเริ่มจากการกดของผู้ใช้เท่านั้น (WCAG 2.2.2)
export function TimeSlider({
  durationMin,
  value,
  onChange,
  startAt,
  speed: initialSpeed = 1,
  playing: playingProp,
  onPlayingChange,
  disabled = false,
}: TimeSliderProps) {
  const labelId = useId();
  const [playingState, setPlayingState] = useState(false);
  const [speed, setSpeed] = useState<TimeSliderSpeed>(initialSpeed);
  const controlled = playingProp !== undefined;
  const playing = (controlled ? playingProp : playingState) && !disabled;

  const clamp = useCallback((n: number) => Math.min(durationMin, Math.max(0, n)), [durationMin]);
  const setPlaying = useCallback(
    (next: boolean) => {
      if (!controlled) setPlayingState(next);
      onPlayingChange?.(next);
    },
    [controlled, onPlayingChange],
  );

  const valueRef = useRef(value);
  valueRef.current = value;

  // ถึงท้ายหรือ disabled แล้วหยุดเอง ไม่วนซ้ำ
  useEffect(() => {
    if (disabled && (controlled ? playingProp : playingState)) setPlaying(false);
  }, [disabled, controlled, playingProp, playingState, setPlaying]);

  useEffect(() => {
    if (!playing) return;
    if (valueRef.current >= durationMin) {
      setPlaying(false);
      return;
    }
    const id = setInterval(() => {
      const next = clamp(valueRef.current + 1);
      valueRef.current = next;
      onChange(next);
      if (next >= durationMin) {
        clearInterval(id);
        setPlaying(false);
      }
    }, 1000 / speed);
    return () => clearInterval(id);
  }, [playing, speed, durationMin, clamp, onChange, setPlaying]);

  const clock = startAt
    ? formatClock(new Date(new Date(startAt).getTime() + value * 60_000).toISOString())
    : "";
  const valueText = clock
    ? `${clock} ${S.unit}`
    : `${S.minutePrefix} ${value} ${S.minuteOf} ${durationMin}`;

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Space บนตัวเลื่อนเล่นหรือหยุด (ปุ่มใช้ Space ของตัวเองตามปกติ)
    if (e.key === " " && (e.target as HTMLElement).getAttribute("role") === "slider") {
      e.preventDefault();
      if (!disabled) setPlaying(!playing);
    }
  };

  return (
    <div data-testid="time-slider" className="space-y-1 text-body-sm" onKeyDown={onKeyDown}>
      <p id={labelId} className="font-medium">
        {S.label}: {S.minutePrefix} <span data-testid="time-value">{value}</span> {S.minuteOf}{" "}
        {durationMin}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-testid="time-prev"
          disabled={disabled || value <= 0}
          onClick={() => onChange(clamp(value - 1))}
          aria-label={S.prev}
        >
          <span aria-hidden="true">−</span>
        </Button>
        <Slider
          data-testid="time-input"
          min={0}
          max={durationMin}
          step={1}
          value={[value]}
          disabled={disabled}
          onValueChange={(v) => onChange(clamp(v[0] ?? 0))}
          aria-labelledby={labelId}
          aria-valuetext={valueText}
          className="flex-1"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-testid="time-next"
          disabled={disabled || value >= durationMin}
          onClick={() => onChange(clamp(value + 1))}
          aria-label={S.next}
        >
          <span aria-hidden="true">+</span>
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="time-play"
          disabled={disabled}
          aria-pressed={playing}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          {playing ? S.pause : S.play}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="time-speed"
          disabled={disabled}
          aria-label={`${S.speed} ${speed}×`}
          onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1)}
        >
          {speed}×
        </Button>
      </div>
    </div>
  );
}
