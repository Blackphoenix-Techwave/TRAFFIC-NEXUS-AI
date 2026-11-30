import { UI_STRINGS } from "@/ui/strings.th";
import { QUEUE_LEVELS } from "@/strings";

const S = UI_STRINGS.queueLegend;

// สีคิวต้องคู่กับตัวเลขและลวดลาย ไม่ใช้สีอย่างเดียว (NFR8.1, W9)
export function QueueLegend() {
  return (
    <section aria-label={S.label} data-testid="queue-legend" className="text-body-sm">
      <h3 className="mb-1 text-h3 font-semibold">{S.title}</h3>
      <ul className="space-y-1">
        {QUEUE_LEVELS.map((l) => (
          <li
            key={l.level}
            data-testid={`legend-level-${l.level}`}
            className="flex items-center gap-2"
          >
            <span
              aria-hidden="true"
              data-testid={`legend-swatch-${l.level}`}
              className="inline-block h-3 w-6 shrink-0 rounded-sm border border-border text-foreground"
              style={{
                background: `var(--tn-queue-pattern-${l.level}), var(--tn-queue-${l.level})`,
              }}
            />
            <span>
              {S.level} {l.level}: {l.label} ({l.range})
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
