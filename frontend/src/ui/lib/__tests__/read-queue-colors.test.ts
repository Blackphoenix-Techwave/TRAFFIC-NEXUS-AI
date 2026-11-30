import { afterEach, describe, expect, it } from "vitest";
import { readQueueColors, readSeverityColors } from "../read-queue-colors";

afterEach(() => {
  document.documentElement.removeAttribute("style");
});

describe("readQueueColors", () => {
  it("อ่านสีห้าระดับจาก token ผ่าน getComputedStyle", () => {
    const root = document.documentElement;
    for (let i = 0; i < 5; i++) root.style.setProperty(`--tn-queue-${i}`, `#00000${i}`);
    expect(readQueueColors()).toEqual(["#000000", "#000001", "#000002", "#000003", "#000004"]);
  });

  it("token ที่ยังไม่ประกาศคืนสตริงว่างโดยไม่โยน error", () => {
    expect(readQueueColors()).toHaveLength(5);
  });

  it("อ่านสีความรุนแรงจาก token", () => {
    const root = document.documentElement;
    root.style.setProperty("--tn-free", "#111111");
    root.style.setProperty("--tn-heavy", "#222222");
    root.style.setProperty("--tn-jam", "#333333");
    root.style.setProperty("--tn-sim", "#444444");
    expect(readSeverityColors()).toEqual({
      low: "#111111",
      medium: "#222222",
      high: "#333333",
      closure: "#444444",
    });
  });
});
