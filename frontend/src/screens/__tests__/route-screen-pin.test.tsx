import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fakeMaps, theMap } from "@/map/__tests__/fake-map";
import { ENDPOINT_TEXT, INCIDENT_TEXT } from "@/map/strings";
import { RouteScreen } from "../route-screen";
import { SCREEN_STRINGS } from "../strings";
import type { TripEndpoints } from "../trip-types";
import { useTripResult } from "../use-trip-result";

vi.mock("react-map-gl/maplibre", async () => (await import("@/map/__tests__/fake-map")).rglModule());
vi.mock("@/hooks/useAttribution", () => ({ useAttribution: () => null }));

const S = SCREEN_STRINGS.trip;

function Harness({ onValue }: { onValue: (v: TripEndpoints) => void }) {
  const [value, setValue] = useState<TripEndpoints>({ from: null, to: null });
  const trip = useTripResult();
  return (
    <RouteScreen
      value={value}
      onChange={(v) => {
        onValue(v);
        setValue(v);
      }}
      result={trip.state}
      onRequested={trip.start}
    />
  );
}

describe("RouteScreen: ปักหมุดต้นทางและปลายทางบนแผนที่", () => {
  it("แผนที่ซ่อนอยู่จนกดปุ่ม", async () => {
    render(<Harness onValue={vi.fn()} />);
    expect(screen.queryByRole("region", { name: ENDPOINT_TEXT.mapLabel })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: S.pickOnMap }));
    expect(screen.getByRole("region", { name: ENDPOINT_TEXT.mapLabel })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: S.hideMap }));
    expect(screen.queryByRole("region", { name: ENDPOINT_TEXT.mapLabel })).not.toBeInTheDocument();
  });

  it("ปักต้นทางแล้วปลายทาง ช่องแสดง จุดที่เลือกบนแผนที่ และขอเดินทางได้", async () => {
    fakeMaps.length = 0;
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);
    expect(screen.getByRole("button", { name: S.submit })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: S.pickOnMap }));
    const center = screen.getByRole("button", { name: INCIDENT_TEXT.useCenter });
    await waitFor(() => expect(center).toBeEnabled());

    theMap().center = { lng: 100.5, lat: 13.75 };
    await userEvent.click(center);
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toHaveValue(ENDPOINT_TEXT.pickedName);

    theMap().center = { lng: 100.6, lat: 13.8 };
    await userEvent.click(center);
    expect(onValue).toHaveBeenLastCalledWith({
      from: { label: ENDPOINT_TEXT.pickedName, lonlat: [100.5, 13.75] },
      to: { label: ENDPOINT_TEXT.pickedName, lonlat: [100.6, 13.8] },
    });
    expect(screen.getByRole("button", { name: S.submit })).toBeEnabled();
  });
});
