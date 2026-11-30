/* eslint-disable @typescript-eslint/no-unused-vars -- คอมโพเนนต์ตัวอย่างมีไว้ให้ชนิดของ props เท่านั้น */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { Camera, StatusLabel } from "@/api/types";
import { defineOwner, type HasLabel, type LabelledKeys } from "../result-components";

// ไฟล์นี้ตรวจด้วย `tsc --noEmit` (pnpm typecheck): expectTypeOf และ @ts-expect-error ไม่มีผลตอนรัน vitest
// ถ้ากรณี (ค) ไม่ล้มที่ defineOwner(NoLabel) @ts-expect-error จะกลายเป็น error เอง

function WithLabelProps(_props: { statusLabel: StatusLabel; asOf: string; title?: string }) {
  return null;
}

function WithContractCamera(_props: { camera: Camera }) {
  return null;
}

function WithOptionalContractCamera(_props: { camera?: Camera; name: string }) {
  return null;
}

function NoLabel(_props: { title: string }) {
  return null;
}

function OnlyStatusLabel(_props: { statusLabel: StatusLabel }) {
  return null;
}

describe("ทะเบียนป้ายสถานะ: ชนิด (NFR6.5 เกณฑ์ 1)", () => {
  it("(ก) คอมโพเนนต์ที่มี statusLabel และ asOf ผ่าน", () => {
    const entry = defineOwner(WithLabelProps);
    expect(entry.role).toBe("owner");
    expectTypeOf<HasLabel<Parameters<typeof WithLabelProps>[0]>>().toEqualTypeOf<true>();
  });

  it("(ข) คอมโพเนนต์ที่มี camera: Camera ผ่าน (ฟิลด์สัญญา status_label และ as_of)", () => {
    const entry = defineOwner(WithContractCamera);
    expect(entry.role).toBe("owner");
    expectTypeOf<HasLabel<{ camera: Camera }>>().toEqualTypeOf<true>();
    expectTypeOf<LabelledKeys<{ camera: Camera }>>().toEqualTypeOf<"camera">();
    // prop ที่เป็น optional ก็นับ (NonNullable)
    expect(defineOwner(WithOptionalContractCamera).role).toBe("owner");
  });

  it("(ค) คอมโพเนนต์ที่มีแต่ title ต้องล้มที่ defineOwner", () => {
    expectTypeOf<HasLabel<{ title: string }>>().toEqualTypeOf<false>();
    expectTypeOf<LabelledKeys<{ title: string }>>().toBeNever();
    // @ts-expect-error NoLabel ไม่มี statusLabel/asOf หรือฟิลด์สัญญา จึงต้องได้ __missingStatusLabel
    defineOwner(NoLabel);
    // มี statusLabel อย่างเดียวโดยไม่มี asOf ก็ไม่พอ
    // @ts-expect-error ขาด asOf
    defineOwner(OnlyStatusLabel);
  });
});
