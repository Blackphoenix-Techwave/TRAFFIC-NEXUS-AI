import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, seriousViolations } from "@/test/helpers";
import { AttributionBar } from "../attribution-bar";

const entry = (source: string, text: string, url: string | null) => ({
  source,
  text,
  licence: "x",
  url,
  required_display: true,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AttributionBar", () => {
  it("fallback: แสดง OSM (ODbL) iTIC (CC-BY 4.0) และผู้ให้ไทล์ก่อนได้ข้อมูล", () => {
    render(<AttributionBar />);
    expect(screen.getByTestId("attr-osm")).toHaveTextContent("OpenStreetMap contributors (ODbL)");
    expect(screen.getByTestId("attr-itic")).toHaveTextContent(
      "iTIC Foundation / Longdo Traffic (CC-BY 4.0)",
    );
    expect(screen.getByTestId("attr-tiles")).toHaveTextContent("OpenStreetMap");
  });

  it("loaded: ใช้ข้อความจาก GET /attribution และแสดงทุกรายการที่ API ส่งมา", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse([
          entry("osm", "ข้อความ OSM จากแคตตาล็อก", "https://osm.example.com/c"),
          entry("tomtom", "ข้อมูลจราจร TomTom", "https://tomtom.example.com/"),
        ]),
      ),
    );
    render(<AttributionBar />);
    expect(await screen.findByText("ข้อความ OSM จากแคตตาล็อก")).toHaveAttribute(
      "href",
      "https://osm.example.com/c",
    );
    expect(screen.getByTestId("attr-tomtom")).toHaveTextContent("ข้อมูลจราจร TomTom");
    expect(screen.queryByTestId("attr-itic")).not.toBeInTheDocument();
  });

  it("URL ที่ไม่ใช่ https หรือมี credential แสดงเป็นข้อความธรรมดา ไม่เป็นลิงก์", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse([
          entry("itic", "iTIC แบบ http", "http://insecure.example.com"),
          entry("osm", "OSM มี credential", "https://user:pass@osm.example.com"),
          entry("tiles", "ไทล์ javascript", "javascript:alert(1)"),
        ]),
      ),
    );
    render(<AttributionBar />);
    expect(await screen.findByText("iTIC แบบ http")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("เรียก /attribution ไม่ได้ก็ยังแสดงข้อความสำรอง (แสดงตลอดเวลา)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    render(<AttributionBar />);
    await Promise.resolve();
    expect(screen.getByTestId("attr-osm")).toHaveTextContent("OpenStreetMap contributors (ODbL)");
  });

  it("แคตตาล็อกว่างกลับไปใช้ข้อความสำรอง", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse([])),
    );
    render(<AttributionBar />);
    await Promise.resolve();
    expect(screen.getByTestId("attr-itic")).toBeInTheDocument();
  });

  it("ลิงก์ภายนอกเปิดแท็บใหม่แบบปลอดภัยและเป็น https เท่านั้น", () => {
    render(<AttributionBar />);
    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.getAttribute("href")).toMatch(/^https:\/\//);
    }
  });

  it("ไม่มีปุ่มปิดหรือซ่อน และเป็น landmark contentinfo", () => {
    render(<AttributionBar />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeVisible();
  });

  it("ผ่าน axe ไม่มี serious หรือ critical", async () => {
    const { container } = render(
      <main>
        <AttributionBar />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
