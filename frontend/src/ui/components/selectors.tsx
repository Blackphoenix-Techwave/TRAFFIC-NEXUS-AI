import { useEffect } from "react";
import { Checkbox } from "@/ui/primitives/checkbox";
import { Toggle } from "@/ui/primitives/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/ui/primitives/toggle-group";
import { cn } from "@/ui/lib/utils";
import { UI_STRINGS } from "@/ui/strings.th";

export interface Option {
  value: string;
  label: string;
}

/** ตัวเลือกแบบ segmented (เลือกได้ค่าเดียว) ไม่ปล่อยค่าว่างเมื่อกดซ้ำ */
function Segmented({
  label,
  value,
  onChange,
  items,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  items: Option[];
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onChange(v)}
      className={className}
    >
      {items.map((it) => (
        <ToggleGroupItem key={it.value} value={it.value}>
          {it.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function ModeSegment(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  items: Option[];
}) {
  return <Segmented {...props} />;
}

export function IncidentPicker({
  incidents,
  value,
  onChange,
}: {
  incidents: Option[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Segmented
      label={UI_STRINGS.forecast.pickIncident}
      value={value}
      onChange={onChange}
      items={incidents}
      className="flex-wrap"
    />
  );
}

/** ชิปวันที่แบบเลือกค่าเดียว (B2) */
export function DayChips({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  items: Option[];
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onChange(v)}
      className="flex-wrap gap-2 rounded-none border-0 bg-transparent"
    >
      {items.map((it) => (
        <ToggleGroupItem
          key={it.value}
          value={it.value}
          className="h-10 rounded-full border border-input data-[state=on]:border-primary"
        >
          {it.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** เลือกวันเดินทางได้หลายวัน: ชื่อย่อบนปุ่ม แต่ aria-label เป็นชื่อเต็ม (D9) */
export function DayPicker({
  value,
  onChange,
  days = UI_STRINGS.day.names,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  days?: readonly { id: string; short: string; full: string }[];
}) {
  return (
    <div role="group" aria-label={UI_STRINGS.day.group} className="flex flex-wrap gap-2">
      {days.map((d) => (
        <Toggle
          key={d.id}
          aria-label={d.full}
          pressed={value.includes(d.id)}
          onPressedChange={(on) =>
            onChange(on ? [...value, d.id] : value.filter((x) => x !== d.id))
          }
          className="size-11 px-0"
        >
          {d.short}
        </Toggle>
      ))}
    </div>
  );
}

/** เล่น/หยุด: หยุดได้เสมอ (WCAG 2.2.2) */
export function PlayButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const S = UI_STRINGS.forecast;
  return (
    <button
      type="button"
      aria-label={playing ? S.pauseLabel : S.playLabel}
      aria-pressed={playing}
      onClick={onToggle}
      className="inline-flex h-11 items-center gap-2 rounded-full border border-primary bg-primary px-5 text-body-sm font-semibold text-primary-foreground hover:bg-primary-hover"
    >
      <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
      {playing ? S.pause : S.play}
    </button>
  );
}

export type FontSize = "normal" | "large" | "xlarge";
const FONT_SCALE: Record<FontSize, string> = { normal: "100%", large: "112.5%", xlarge: "125%" };

/** ขนาดตัวอักษรของทั้งแอป: ตั้ง font-size ที่ <html> (ไม่เก็บค่า การจำค่าเป็นหน้าที่ของ U13) */
export function FontSizeControl({
  value,
  onChange,
}: {
  value: FontSize;
  onChange: (v: FontSize) => void;
}) {
  const S = UI_STRINGS.settings;
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.fontSize;
    root.style.fontSize = FONT_SCALE[value];
    return () => {
      root.style.fontSize = prev;
    };
  }, [value]);
  return (
    <Segmented
      label={S.fontSize}
      value={value}
      onChange={(v) => onChange(v as FontSize)}
      items={[
        { value: "normal", label: S.normal },
        { value: "large", label: S.large },
        { value: "xlarge", label: S.xlarge },
      ]}
    />
  );
}

/** เลือกช่องจราจรที่ได้รับผลกระทบ: ทั้งแถวเป็น label สูง ≥ 44px (C2) */
export function LaneCheckboxGrid({
  lanes,
  value,
  onChange,
  legend = UI_STRINGS.report.lanesLegend,
  invalid,
  describedBy,
}: {
  lanes: Option[];
  value: string[];
  onChange: (v: string[]) => void;
  legend?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <fieldset aria-describedby={describedBy} className="flex flex-col gap-2">
      <legend className="mb-1 text-body-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {lanes.map((l) => {
          const id = `lane-${l.value}`;
          return (
            <label
              key={l.value}
              htmlFor={id}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-input bg-card px-3 text-body-sm",
                invalid && "border-jam",
              )}
            >
              <Checkbox
                id={id}
                aria-invalid={invalid || undefined}
                checked={value.includes(l.value)}
                onCheckedChange={(on) =>
                  onChange(on === true ? [...value, l.value] : value.filter((x) => x !== l.value))
                }
              />
              {l.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
