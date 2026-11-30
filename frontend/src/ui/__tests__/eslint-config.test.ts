import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// security-design หัวข้อ 4: override ของไฟล์จริงต้องมีทั้ง geolocation และ HTML sink; ไฟล์เทสต์ไม่มี HTML sink
const WEB_ROOT = path.resolve(__dirname, "../../..");

async function restricted(file: string) {
  const eslint = new ESLint({ cwd: WEB_ROOT });
  const config = (await eslint.calculateConfigForFile(path.join(WEB_ROOT, file))) as {
    rules?: Record<string, unknown[]>;
  };
  const entries = (config.rules?.["no-restricted-properties"] ?? []).slice(1) as Array<{
    object?: string;
    property?: string;
  }>;
  return entries;
}

describe("eslint config (security-design หัวข้อ 4)", () => {
  it("ไฟล์คอมโพเนนต์จริงห้ามทั้ง geolocation และ innerHTML", async () => {
    const entries = await restricted("src/ui/components/x.tsx");
    expect(entries.some((e) => e.property === "geolocation")).toBe(true);
    for (const p of ["innerHTML", "outerHTML", "insertAdjacentHTML"]) {
      expect(entries.some((e) => e.property === p)).toBe(true);
    }
  });

  it("ไฟล์เทสต์ของ U1 ห้าม geolocation แต่ใช้ innerHTML ได้", async () => {
    const entries = await restricted("src/components/__tests__/IncidentPanel.test.tsx");
    expect(entries.some((e) => e.property === "geolocation")).toBe(true);
    expect(entries.some((e) => e.property === "innerHTML")).toBe(false);
  });

  it("no-eval และ no-new-func เปิดอยู่", async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT });
    const config = (await eslint.calculateConfigForFile(
      path.join(WEB_ROOT, "src/ui/components/x.tsx"),
    )) as {
      rules?: Record<string, unknown[]>;
    };
    expect(config.rules?.["no-eval"]?.[0]).toBeTruthy();
    expect(config.rules?.["no-new-func"]?.[0]).toBeTruthy();
  });

  it("MUI ใช้ได้เฉพาะใน src/ui/data", async () => {
    const eslint = new ESLint({ cwd: WEB_ROOT });
    const forFile = async (f: string) =>
      (
        (await eslint.calculateConfigForFile(path.join(WEB_ROOT, f))) as {
          rules?: Record<string, unknown[]>;
        }
      ).rules?.["no-restricted-imports"];
    expect(await forFile("src/ui/components/x.tsx")).toBeTruthy();
    const dataRule = await forFile("src/ui/data/x.tsx");
    expect(dataRule === undefined || dataRule[0] === 0 || dataRule[0] === "off").toBe(true);
  });
});
