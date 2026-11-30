// ตัวสลับพื้นหลังแผนที่ (ฟังก์ชันล้วน): loadingPrimary → primary → fallback → blank
// ทุกครั้งที่เปลี่ยนแหล่งจะเพิ่มเลขรอบ เหตุการณ์ของรอบก่อนถูกทิ้ง (แผนที่ใช้ตัวเดิม เปลี่ยนเฉพาะ style)

export type BasemapState = "loadingPrimary" | "primary" | "fallback" | "blank";

export interface BasemapConfig {
  /** เวลารอให้แหล่งปัจจุบันโหลดเสร็จก่อนสลับ นับเฉพาะตอนแท็บมองเห็นอยู่ */
  loadTimeoutMs: number;
  /** จำนวนไทล์ที่พลาดภายในช่วงเวลา tileWindowMs โดยไม่มีไทล์สำเร็จคั่น ที่ทำให้สลับ */
  tileFailureLimit: number;
  tileWindowMs: number;
}

export const DEFAULT_BASEMAP_CONFIG: BasemapConfig = {
  loadTimeoutMs: 20_000,
  tileFailureLimit: 5,
  tileWindowMs: 10_000,
};

export interface BasemapSnapshot {
  state: BasemapState;
  round: number;
  /** แหล่งของรอบนี้โหลดเสร็จแล้ว */
  loaded: boolean;
  /** เวลา (ms) ของไทล์ที่พลาดซึ่งยังอยู่ในช่วงนับ ล้างเมื่อมีไทล์โหลดสำเร็จ */
  tileFailures: readonly number[];
  /** รอบนี้มีไทล์ของผู้ให้โหลดสำเร็จแล้วก่อนนับว่าโหลดเสร็จ */
  tileSucceeded?: boolean;
}

export type BasemapAction =
  | { type: "load"; round: number }
  | { type: "error"; round: number; tile: boolean; at: number }
  | { type: "timeout"; round: number }
  | { type: "tileLoaded"; round: number }
  | { type: "retry" };

export const INITIAL_BASEMAP: BasemapSnapshot = {
  state: "loadingPrimary",
  round: 0,
  loaded: false,
  tileFailures: [],
};

function start(state: BasemapState, round: number): BasemapSnapshot {
  return { state, round, loaded: false, tileFailures: [] };
}

function stepDown(current: BasemapSnapshot): BasemapSnapshot {
  return start(current.state === "fallback" ? "blank" : "fallback", current.round + 1);
}

/** ไทล์ของผู้ให้แผนที่ที่โหลดสำเร็จ: ชั้น GeoJSON ของระบบ (เช่นเส้นทาง) ไม่นับเป็นความสำเร็จของแหล่งแผนที่ */
export function isProviderTile(event: unknown): boolean {
  const data = event as {
    dataType?: string;
    tile?: { state?: string };
    source?: { type?: string };
  } | null;
  return (
    data?.dataType === "source" && data.tile?.state === "loaded" && data.source?.type !== "geojson"
  );
}

export function reduceBasemap(
  current: BasemapSnapshot,
  action: BasemapAction,
  config: BasemapConfig = DEFAULT_BASEMAP_CONFIG,
): BasemapSnapshot {
  if (action.type === "retry") return start("loadingPrimary", current.round + 1);
  // พื้นว่างเป็นขั้นสุดท้าย ออกได้ด้วยการลองใหม่เท่านั้น
  if (action.round !== current.round || current.state === "blank") return current;

  switch (action.type) {
    case "load":
      if (current.loaded) return current;
      // MapLibre นับไทล์ที่พลาดว่าจบแล้ว style จึง "โหลดครบ" ได้แม้ไม่มีไทล์สักใบ
      // ถ้ามีแต่ไทล์พลาดยังไม่รับ ปล่อยให้ไทล์สำเร็จที่ตามมาหรือ timeout ตัดสิน (ไม่มีไทล์ให้โหลดเลยรับได้)
      if (current.tileFailures.length > 0 && !current.tileSucceeded) return current;
      return {
        ...current,
        loaded: true,
        state: current.state === "loadingPrimary" ? "primary" : current.state,
      };
    case "timeout":
      return current.loaded ? current : stepDown(current);
    case "tileLoaded":
      if (current.tileFailures.length === 0 && (current.loaded || current.tileSucceeded)) {
        return current;
      }
      return { ...current, tileFailures: [], tileSucceeded: true };
    case "error": {
      // ไม่ใช่ไทล์: ถ้ายังโหลดไม่เสร็จถือว่า style ล้ม ถ้าโหลดแล้วใช้แผนที่เดิมต่อ
      if (!action.tile) return current.loaded ? current : stepDown(current);
      const tileFailures = [
        ...current.tileFailures.filter((at) => action.at - at < config.tileWindowMs),
        action.at,
      ];
      if (tileFailures.length >= config.tileFailureLimit) return stepDown(current);
      return { ...current, tileFailures };
    }
  }
}
