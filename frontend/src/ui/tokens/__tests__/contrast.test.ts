import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, MIN_RATIO } from "../contrast-pairs";
import { colorTokenNames, contrastRatio, loadTokens, resolveColor, type Theme } from "./css-tokens";

const THEMES: Theme[] = ["light", "dark"];

describe.each(THEMES)("contrast (%s)", (theme) => {
  const map = loadTokens(theme);

  it.each(CONTRAST_PAIRS.filter((p) => p.kind !== "decorative"))(
    "$kind $fg บน $bg ($note)",
    ({ fg, bg, kind }) => {
      const a = resolveColor(map[fg] ?? "", map);
      const b = resolveColor(map[bg] ?? "", map);
      expect(a, `ไม่พบ token ${fg}`).not.toBeNull();
      expect(b, `ไม่พบ token ${bg}`).not.toBeNull();
      const min = MIN_RATIO[kind as "text" | "ui"];
      expect(contrastRatio(a!, b!)).toBeGreaterThanOrEqual(min);
    },
  );

  it("ทุก token สีอยู่ในอย่างน้อยหนึ่งคู่", () => {
    const used = new Set(CONTRAST_PAIRS.flatMap((p) => [p.fg, p.bg]));
    const missing = colorTokenNames(theme).filter((n) => !used.has(n));
    expect(missing).toEqual([]);
  });

  it("คู่ที่ระบุทุกคู่อ้าง token ที่มีจริงและแปลงเป็นสีได้", () => {
    for (const p of CONTRAST_PAIRS) {
      expect(resolveColor(map[p.fg] ?? "", map), p.fg).not.toBeNull();
      expect(resolveColor(map[p.bg] ?? "", map), p.bg).not.toBeNull();
    }
  });
});

describe("ตัวคำนวณ", () => {
  it("ดำบนขาวได้ 21:1 และสีเดียวกันได้ 1:1", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([10, 20, 30], [10, 20, 30])).toBeCloseTo(1, 5);
  });

  it("อ่าน token สีได้ครบ รวม color-mix และ var()", () => {
    const names = colorTokenNames("light");
    expect(names.length).toBeGreaterThan(50);
    expect(names).toEqual(
      expect.arrayContaining([
        "--primary",
        "--tn-queue-1",
        "--tn-data-live-fg",
        "--color-primary-hover",
      ]),
    );
  });

  it("ธีมมืดต่างจากธีมสว่าง", () => {
    expect(loadTokens("dark")["--background"]).not.toBe(loadTokens("light")["--background"]);
  });
});

describe("contrast-pairs", () => {
  it("คู่ decorative มีเหตุผลกำกับทุกคู่", () => {
    for (const p of CONTRAST_PAIRS.filter((x) => x.kind === "decorative")) {
      expect(p.note.length).toBeGreaterThan(5);
    }
  });

  it("คู่ที่เป็นข้อความมีจำนวนมากกว่าคู่ decorative", () => {
    const text = CONTRAST_PAIRS.filter((p) => p.kind === "text").length;
    const deco = CONTRAST_PAIRS.filter((p) => p.kind === "decorative").length;
    expect(text).toBeGreaterThan(deco);
  });
});
