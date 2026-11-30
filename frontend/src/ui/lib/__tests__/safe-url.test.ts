import { afterEach, describe, expect, it, vi } from "vitest";
import { safeUrl } from "../safe-url";

const ORIGINS = ["http://127.0.0.1:5173", "https://192.168.1.10:5173"];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function stubOrigin(origin: string) {
  vi.stubGlobal("location", new URL(origin));
}

describe.each(ORIGINS)("safeUrl ที่ origin %s", (origin) => {
  const link = [
    ["https://example.com/a?b=1", "https://example.com/a?b=1"],
    ["https://iticfoundation.org/", "https://iticfoundation.org/"],
  ] as const;
  it.each(link)("ลิงก์ภายนอก https ผ่าน: %s", (raw, expected) => {
    stubOrigin(origin);
    expect(safeUrl(raw, "link")).toBe(expected);
    expect(safeUrl(raw, "media")).toBe(expected);
  });

  const rejected = [
    "http://example.com/",
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "blob:https://example.com/uuid",
    "//evil.example/x",
    "/\\evil.example",
    "https://user:pass@example.com/",
    "https://user@example.com/",
    " https://example.com/",
    "https://example.com/ ",
    "https://exa\nmple.com/",
    "https://example.com\\x",
    "not a url",
    "",
    "ftp://example.com/",
  ];
  it.each(rejected)("ไม่ผ่านทั้งสองชนิด: %j", (raw) => {
    stubOrigin(origin);
    expect(safeUrl(raw, "link")).toBeNull();
    expect(safeUrl(raw, "media")).toBeNull();
  });

  it("path ภายในใน kind=link ไม่ผ่านแม้เป็น prefix ที่ถูก", () => {
    stubOrigin(origin);
    expect(safeUrl("/api/v1/cameras/cam-001/stream.m3u8", "link")).toBeNull();
  });

  it("path ภายใน prefix กล้องผ่านใน kind=media", () => {
    stubOrigin(origin);
    expect(safeUrl("/api/v1/cameras/cam-001/stream.m3u8", "media")).toBe(
      "/api/v1/cameras/cam-001/stream.m3u8",
    );
  });

  it("path traversal หลัง normalize ไม่ผ่าน", () => {
    stubOrigin(origin);
    expect(safeUrl("/api/v1/cameras/../../x", "media")).toBeNull();
    expect(safeUrl("/api/v1/cameras/%2e%2e/x", "media")).not.toBe("/x");
    expect(safeUrl("/other/path", "media")).toBeNull();
  });

  it("/dev-media/ ผ่านเมื่อ DEV เป็นจริง", () => {
    stubOrigin(origin);
    vi.stubEnv("DEV", true);
    expect(safeUrl("/dev-media/sample.m3u8", "media")).toBe("/dev-media/sample.m3u8");
  });

  it("/dev-media/ ไม่ผ่านเมื่อ DEV เป็นเท็จ", () => {
    stubOrigin(origin);
    vi.stubEnv("DEV", false);
    expect(safeUrl("/dev-media/sample.m3u8", "media")).toBeNull();
  });
});
