// เทสต์ของ AttributionBar แบบส่ง prop `entries` และ `tilesText` (เทสต์ใน src/ui ถูก exclude ใน vite.config)
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Attribution, SourceId } from "@/api/types";
import { ATTRIBUTION_TEXT } from "@/strings";
import { AttributionBar } from "@/ui/components/attribution-bar";

const entry = (source: SourceId, text: string, url: string | null): Attribution => ({
  source,
  text,
  licence: "__TN_FIXTURE__",
  url,
  required_display: true,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AttributionBar", () => {
  it.each([
    ["ไม่ส่ง entries", undefined],
    ["entries = null", null],
    ["entries ว่าง", [] as Attribution[]],
  ])("%s: แสดงข้อความสำรอง OSM, iTIC และผู้ให้ไทล์", (_name, entries) => {
    render(<AttributionBar entries={entries} />);
    expect(screen.getByTestId("attr-osm")).toHaveTextContent(ATTRIBUTION_TEXT.osm);
    expect(screen.getByTestId("attr-itic")).toHaveTextContent(ATTRIBUTION_TEXT.itic);
    expect(screen.getByTestId("attr-tiles")).toHaveTextContent(ATTRIBUTION_TEXT.tiles);
  });

  it("ไม่เรียกเครือข่ายเอง (useAttribution เป็น stub)", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<AttributionBar />);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ส่ง entries: แสดงทุกรายการตามที่ส่ง แทนข้อความสำรอง", () => {
    render(
      <AttributionBar
        entries={[
          entry("osm", "ข้อความ OSM จากแคตตาล็อก", "https://osm.example.com/c"),
          entry("tomtom", "ข้อมูลจราจร TomTom", "https://tomtom.example.com/"),
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "ข้อความ OSM จากแคตตาล็อก" })).toHaveAttribute(
      "href",
      "https://osm.example.com/c",
    );
    expect(screen.getByTestId("attr-tomtom")).toHaveTextContent("ข้อมูลจราจร TomTom");
    expect(screen.queryByTestId("attr-itic")).not.toBeInTheDocument();
  });

  it("URL ที่ไม่ใช่ https หรือมี credential แสดงเป็นข้อความธรรมดา ไม่เป็นลิงก์", () => {
    render(
      <AttributionBar
        entries={[
          entry("itic", "iTIC แบบ http", "http://insecure.example.com"),
          entry("osm", "OSM มี credential", "https://user:pass@osm.example.com"),
          entry("tiles", "ไทล์ javascript", "javascript:alert(1)"),
        ]}
      />,
    );
    expect(screen.getByText("iTIC แบบ http")).toBeInTheDocument();
    expect(screen.getByText("OSM มี credential")).toBeInTheDocument();
    expect(screen.getByText("ไทล์ javascript")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("tilesText แทนรายการ tiles จาก entries เหลือรายการเดียว ไม่เป็นลิงก์", () => {
    render(
      <AttributionBar
        entries={[
          entry("tiles", "ไทล์จาก API", "https://tiles.example.com/"),
          entry("osm", "OSM", null),
        ]}
        tilesText="ไทล์ที่ใช้จริง"
      />,
    );
    expect(screen.getAllByTestId("attr-tiles")).toHaveLength(1);
    expect(screen.getByTestId("attr-tiles")).toHaveTextContent("ไทล์ที่ใช้จริง");
    expect(screen.queryByText("ไทล์จาก API")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("tilesText กับข้อความสำรอง: แทนเฉพาะรายการ tiles", () => {
    render(<AttributionBar tilesText="ไม่ได้แสดงไทล์แผนที่" />);
    expect(screen.getByTestId("attr-tiles").textContent).toBe("ไม่ได้แสดงไทล์แผนที่");
    expect(screen.getByTestId("attr-osm")).toHaveTextContent(ATTRIBUTION_TEXT.osm);
  });

  it("ลิงก์ภายนอกเปิดแท็บใหม่แบบปลอดภัยและเป็น https เท่านั้น", () => {
    render(<AttributionBar />);
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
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
});
