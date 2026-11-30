import type { PolicyCandidate } from "./types";
export type RouteEmphasis = "assigned" | "selected" | "other";
/** สีเส้น: ค่าคงที่เพราะ MapLibre ใช้ CSS variable ไม่ได้ (ตรงกับ --primary และ --foreground โหมดสว่าง) */
const COLOR = { assigned: "#0e7490", selected: "#0f1b2d", other: "#64748b" } as const;
const WIDTH = { assigned: 7, selected: 6, other: 4 } as const;
const OPACITY = { assigned: 1, selected: 0.95, other: 0.5 } as const;
export function emphasisOf(id: string, assignedId?: string, selectedId?: string): RouteEmphasis {
  if (id === assignedId) return "assigned";
  if (id === selectedId) return "selected";
  return "other";
}
/** เส้นที่ไม่ได้รับสัดส่วนเป็นเส้นประ: ไม่ใช้สีอย่างเดียวบอกความต่าง */
export function isZeroShare(c: PolicyCandidate): boolean {
  return (c.appliedShare ?? c.share) === 0;
}
export function linePaint(c: PolicyCandidate, emphasis: RouteEmphasis) {
  return {
    "line-color": COLOR[emphasis],
    "line-width": WIDTH[emphasis],
    "line-opacity": OPACITY[emphasis],
    ...(isZeroShare(c) ? { "line-dasharray": [2, 2] } : {}),
  };
}
export const casingPaint = (emphasis: RouteEmphasis) => ({
  "line-color": "#ffffff",
  "line-width": WIDTH[emphasis] + 3,
  "line-opacity": emphasis === "other" ? 0.5 : 0.85,
});
/** ลำดับวาด: เส้นอื่นก่อน เส้นที่เลือก แล้วเส้นที่ระบบจัดอยู่บนสุด */
const ORDER: Record<RouteEmphasis, number> = { other: 0, selected: 1, assigned: 2 };
export const drawOrder = (a: RouteEmphasis, b: RouteEmphasis) => ORDER[a] - ORDER[b];
