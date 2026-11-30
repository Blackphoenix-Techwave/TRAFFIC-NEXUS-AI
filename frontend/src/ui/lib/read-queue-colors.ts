// paint expression ของ MapLibre อ่าน CSS variable ไม่ได้ จึงอ่านค่าจริงจาก token ผ่าน getComputedStyle (W9 ข้อ 3)
// ค่าที่ได้เป็นสีที่เบราว์เซอร์คำนวณแล้ว (color-mix ถูกแปลงเป็นสีที่ใช้ได้)
export const QUEUE_COLOR_VARS = [
  "--tn-queue-0",
  "--tn-queue-1",
  "--tn-queue-2",
  "--tn-queue-3",
  "--tn-queue-4",
] as const;

export const SEVERITY_COLOR_VARS = {
  low: "--tn-free",
  medium: "--tn-heavy",
  high: "--tn-jam",
  closure: "--tn-sim",
} as const;

function readVar(name: string, root: Element): string {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

export function readQueueColors(root: Element = document.documentElement): string[] {
  return QUEUE_COLOR_VARS.map((name) => readVar(name, root));
}

export function readSeverityColors(
  root: Element = document.documentElement,
): Record<keyof typeof SEVERITY_COLOR_VARS, string> {
  return {
    low: readVar(SEVERITY_COLOR_VARS.low, root),
    medium: readVar(SEVERITY_COLOR_VARS.medium, root),
    high: readVar(SEVERITY_COLOR_VARS.high, root),
    closure: readVar(SEVERITY_COLOR_VARS.closure, root),
  };
}
