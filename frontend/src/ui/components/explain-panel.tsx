import type { StatusLabel } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/ui/primitives/accordion";
import { UI_STRINGS } from "@/ui/strings.th";

export interface ExplainItem {
  text: string;
  statusLabel: StatusLabel;
  asOf: string;
  source?: string;
}

export interface ExplainSection {
  title: string;
  items: ExplainItem[];
}

export interface ExplainPanelProps {
  sections: ExplainSection[];
}

// ปัจจัย สูตรคะแนน ข้อสมมติ และหลักฐาน พับไว้เป็นค่าเริ่มต้น (AC1.5.3, FR11.3) ทุกรายการมีป้ายของตัวเอง
export function ExplainPanel({ sections }: ExplainPanelProps) {
  if (sections.length === 0) return null;
  return (
    <Accordion
      type="multiple"
      role="region"
      data-testid="explain-panel"
      aria-label={UI_STRINGS.explain.label}
      className="w-full"
    >
      {sections.map((section, si) => (
        <AccordionItem key={`${section.title}-${si}`} value={`s${si}`}>
          <AccordionTrigger>{section.title}</AccordionTrigger>
          <AccordionContent>
            <ul className="space-y-2">
              {section.items.map((item, ii) => (
                <li key={ii} className="flex flex-col gap-1" data-testid="explain-item">
                  <span>{item.text}</span>
                  <DataStatusBadge
                    kind={item.statusLabel}
                    asOf={item.asOf}
                    source={item.source}
                    size="sm"
                    badgeScope="item"
                  />
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
