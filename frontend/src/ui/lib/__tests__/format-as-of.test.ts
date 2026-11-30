import { describe, expect, it } from "vitest";
import { formatAsOf, formatClock } from "../format-as-of";

describe("formatAsOf / formatClock", () => {
  it("ISO ที่ถูกต้องแปลงเป็นเวลาไทย", () => {
    expect(formatAsOf("2026-01-01T03:00:00Z")).not.toBe("");
    expect(formatClock("2026-01-01T03:42:00Z")).toBe("10:42");
  });

  it("แปลงไม่ได้คืนสตริงว่าง", () => {
    expect(formatAsOf("not-a-date")).toBe("");
    expect(formatClock("not-a-date")).toBe("");
    expect(formatAsOf("")).toBe("");
  });
});
