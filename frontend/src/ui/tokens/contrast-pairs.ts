// คู่สีที่ต้องผ่าน contrast ในทั้งสองธีม (NFR8.2, functional-spec W1 ข้อ 4)
// ค่าสีไม่ได้พิมพ์ที่นี่: contrast.test.ts อ่านจาก globals.css และ extensions.css จริง
//   text       ข้อความบนพื้น          ≥ 4.5:1
//   ui         ส่วนประกอบ UI/เส้นที่สื่อความหมาย ≥ 3:1
//   decorative ชั้นพื้นหลัง/เส้นแบ่งที่ไม่สื่อความหมาย: ไม่มีเกณฑ์ ต้องระบุเหตุผล (WCAG 1.4.11 ยกเว้นให้)
export type ContrastKind = "text" | "ui" | "decorative";

export interface ContrastPair {
  fg: string;
  bg: string;
  kind: ContrastKind;
  note: string;
}

export const MIN_RATIO: Record<Exclude<ContrastKind, "decorative">, number> = { text: 4.5, ui: 3 };

const t = (fg: string, bg: string, note: string): ContrastPair => ({ fg, bg, kind: "text", note });
const u = (fg: string, bg: string, note: string): ContrastPair => ({ fg, bg, kind: "ui", note });
const d = (fg: string, bg: string, note: string): ContrastPair => ({
  fg,
  bg,
  kind: "decorative",
  note,
});

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  // ข้อความหลัก (shadcn semantic)
  t("--foreground", "--background", "ข้อความบนพื้นหน้า"),
  t("--foreground", "--card", "ข้อความบนการ์ด"),
  t("--card-foreground", "--card", "bg-card text-card-foreground"),
  t("--popover-foreground", "--popover", "bg-popover text-popover-foreground"),
  t("--primary-foreground", "--primary", "bg-primary text-primary-foreground"),
  t("--secondary-foreground", "--secondary", "bg-secondary text-secondary-foreground"),
  t("--muted-foreground", "--muted", "bg-muted text-muted-foreground"),
  t("--muted-foreground", "--background", "ข้อความรองบนพื้นหน้า"),
  t("--muted-foreground", "--card", "ข้อความรองบนการ์ด"),
  t("--accent-foreground", "--accent", "bg-accent text-accent-foreground"),
  t("--destructive-foreground", "--destructive", "bg-destructive text-destructive-foreground"),
  t("--primary", "--background", "ลิงก์และปุ่ม back บนพื้นหน้า"),
  t("--primary", "--card", "ลิงก์บนการ์ด"),
  t("--primary", "--accent", "ปุ่ม back ตอน hover"),
  t("--tn-text-2", "--background", "ข้อความรอง (subtle-foreground) บนพื้นหน้า"),
  t("--tn-text-2", "--card", "ข้อความรอง (subtle-foreground) บนการ์ด"),
  // สถานะ hover และ pressed (derived)
  t("--primary-foreground", "--color-primary-hover", "ปุ่ม default ตอน hover"),
  t("--primary-foreground", "--color-primary-pressed", "ปุ่ม default ตอนกด"),
  t("--foreground", "--color-surface-hover", "ปุ่ม outline/ghost ตอน hover"),
  t("--foreground", "--color-surface-pressed", "ปุ่ม outline ตอนกด"),
  // สถานะจราจรและข้อมูล
  t("--tn-free-text", "--tn-free-bg", "ป้ายลื่นไหล"),
  t("--tn-free-text", "--card", "ข้อความลื่นไหลบนการ์ด"),
  t("--tn-heavy-ink", "--tn-heavy-bg", "ป้ายหนาแน่น"),
  t("--tn-jam-text", "--tn-jam-bg", "ป้ายติดขัด"),
  t("--tn-jam-text", "--card", "ข้อความติดขัดบนการ์ด"),
  t("--tn-sim", "--card", "ข้อความผลจำลองบนการ์ด"),
  t("--tn-sim", "--background", "ข้อความผลจำลองบนพื้นหน้า"),
  t("--tn-map-label", "--tn-map-land", "ป้ายชื่อบนแผนที่"),
  t("--tn-map-label", "--tn-map-halo", "ป้ายชื่อบนขอบเรือง"),
  t("--tn-data-live-fg", "--tn-data-live-bg", "ป้ายสถานะข้อมูล LIVE"),
  t("--tn-data-verified-fg", "--tn-data-verified-bg", "ป้ายสถานะข้อมูล VERIFIED"),
  t("--tn-data-simulated-fg", "--tn-data-simulated-bg", "ป้ายสถานะข้อมูล SIMULATED"),
  t("--tn-data-demo-fg", "--tn-data-demo-bg", "ป้ายสถานะข้อมูล DEMO"),
  t("--tn-data-assumption-fg", "--tn-data-assumption-bg", "ป้ายสถานะข้อมูล ASSUMPTION"),
  t("--tn-data-unknown-fg", "--tn-data-unknown-bg", "ป้ายสถานะข้อมูล UNKNOWN"),
  // ส่วนประกอบ UI และเส้นที่สื่อความหมาย
  u("--input", "--card", "ขอบช่องกรอกบนการ์ด"),
  u("--input", "--background", "ขอบช่องกรอกบนพื้นหน้า"),
  u("--ring", "--background", "วงโฟกัสบนพื้นหน้า"),
  u("--ring", "--card", "วงโฟกัสบนการ์ด"),
  u("--tn-data-live-border", "--tn-data-live-bg", "ขอบป้าย LIVE"),
  u("--tn-data-verified-border", "--tn-data-verified-bg", "ขอบป้าย VERIFIED"),
  u("--tn-data-simulated-border", "--tn-data-simulated-bg", "ขอบป้าย SIMULATED"),
  u("--tn-data-demo-border", "--tn-data-demo-bg", "ขอบป้าย DEMO"),
  u("--tn-data-assumption-border", "--tn-data-assumption-bg", "ขอบป้าย ASSUMPTION"),
  u("--tn-data-unknown-border", "--tn-data-unknown-bg", "ขอบป้าย UNKNOWN"),
  u("--tn-free", "--card", "เส้นและขอบลื่นไหลบนการ์ด"),
  u("--tn-heavy", "--card", "เส้นและขอบหนาแน่นบนการ์ด"),
  u("--tn-jam", "--card", "เส้นและขอบติดขัดบนการ์ด"),
  u("--tn-me", "--card", "จุดตำแหน่งของฉัน"),
  u("--tn-queue-0", "--tn-map-land", "เส้นคิวระดับ 0 บนแผนที่"),
  u("--tn-queue-1", "--tn-map-land", "เส้นคิวระดับ 1 บนแผนที่"),
  u("--tn-queue-2", "--tn-map-land", "เส้นคิวระดับ 2 บนแผนที่"),
  u("--tn-queue-3", "--tn-map-land", "เส้นคิวระดับ 3 บนแผนที่"),
  u("--tn-queue-4", "--tn-map-land", "เส้นคิวระดับ 4 บนแผนที่"),
  u("--chart-1", "--card", "ชุดสีกราฟ 1"),
  u("--chart-2", "--card", "ชุดสีกราฟ 2"),
  u("--chart-3", "--card", "ชุดสีกราฟ 3"),
  u("--chart-4", "--card", "ชุดสีกราฟ 4"),
  u("--chart-5", "--card", "ชุดสีกราฟ 5"),
  // ชั้นพื้นหลังแผนที่และเส้นแบ่ง: ไม่สื่อความหมาย (ข้อมูลสื่อด้วยเส้นคิว ป้ายและข้อความ)
  d("--border", "--background", "เส้นแบ่งการ์ดและรายการ (ข้อมูลอยู่ในเนื้อหา ไม่ใช่เส้น)"),
  d("--tn-map-block", "--tn-map-land", "บล็อกอาคารบนแผนที่"),
  d("--tn-map-park", "--tn-map-land", "สวนบนแผนที่"),
  d("--tn-map-water", "--tn-map-land", "น้ำบนแผนที่"),
  d("--tn-map-road", "--tn-map-land", "ถนนสายหลักพื้นฐานบนแผนที่ (เส้นคิวทับด้านบน)"),
  d("--tn-map-minor", "--tn-map-land", "ถนนสายรองบนแผนที่"),
  d("--tn-map-casing", "--tn-map-land", "ขอบถนนบนแผนที่"),
];
