import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { logger } from "./logger";

import {
  DEFAULT_BASEMAP_CONFIG,
  INITIAL_BASEMAP,
  isProviderTile,
  reduceBasemap,
  type BasemapAction,
  type BasemapConfig,
  type BasemapSnapshot,
  type BasemapState,
} from "./basemap-machine";
import {
  nameLabelLayers,
  providerFor,
  providerOf,
  providerOfStyle,
  styleFor,
  tilesAttribution,
  THAI_NAME,
  type StyleProbe,
} from "./styles";

export type { BasemapState } from "./basemap-machine";

/** เหตุการณ์ error ของแผนที่ ใช้เฉพาะรูป ไม่อ่านข้อความ (ข้อความมี URL) */
export interface BasemapErrorEvent {
  tile?: unknown;
  /** แหล่งข้อมูลที่ผิดพลาด (มีเมื่อ error มาจากแหล่งข้อมูล) */
  source?: unknown;
  error?: { name?: string };
  /** แผนที่ที่ยิงเหตุการณ์ ใช้ตรวจว่า style ของแหล่งปัจจุบันติดตั้งแล้วหรือยัง */
  target?: unknown;
}

/** ส่วนของแผนที่ที่ใช้ตรวจว่า style ปัจจุบันโหลดเสร็จจริง */
export interface LoadProbe {
  isStyleLoaded(): boolean | void;
  getStyle(): StyleProbe | undefined;
}

export interface LabelTarget extends Pick<LoadProbe, "getStyle"> {
  setLayoutProperty(layerId: string, name: "text-field", value: typeof THAI_NAME): unknown;
}

export interface UseBasemapOptions extends Partial<BasemapConfig> {
  /** นาฬิกาสำหรับนับช่วงเวลาของไทล์ที่พลาด */
  now?: () => number;
}

export interface Basemap {
  state: BasemapState;
  /** เพิ่มเมื่อสลับแหล่งหรือลองใหม่ */
  round: number;
  mapStyle: ReturnType<typeof styleFor>;
  tilesText: string;
  /**
   * เรียกจากเหตุการณ์ load, idle และ render: นับว่าโหลดเสร็จเมื่อ style ที่ติดตั้งอยู่เป็นของ
   * แหล่งปัจจุบันและโหลดครบแล้ว (event load ของ MapLibre ยิงครั้งเดียวต่อแผนที่ จึงใช้อย่างเดียวไม่ได้)
   */
  onProgress: (map: LoadProbe) => void;
  /** เรียกจากเหตุการณ์ styledata: เปลี่ยนป้ายชื่อของแหล่งหลักเป็นชื่อไทยก่อน ครั้งเดียวต่อรอบ */
  onStyleData: (map: LabelTarget) => void;
  onError: (event: BasemapErrorEvent) => void;
  /** เหตุการณ์ data ของแผนที่: ไทล์ของแหล่งปัจจุบันที่โหลดสำเร็จเริ่มนับไทล์พลาดใหม่ */
  onData: (event: unknown) => void;
  retry: () => void;
}

/**
 * นับเวลาเฉพาะช่วงที่แท็บมองเห็นอยู่: แท็บที่ซ่อนไม่ได้ requestAnimationFrame แผนที่จึงยิง load ไม่ได้
 * คืนฟังก์ชันยกเลิกซึ่งล้างทั้ง timer และ listener
 */
function startVisibleTimeout(onTimeout: () => void, ms: number): () => void {
  let remaining = ms;
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const pause = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(0, remaining - (Date.now() - startedAt));
  };
  const sync = () => {
    if (document.visibilityState !== "visible") return pause();
    if (timer !== null) return;
    startedAt = Date.now();
    timer = setTimeout(onTimeout, remaining);
  };

  sync();
  document.addEventListener("visibilitychange", sync);
  return () => {
    document.removeEventListener("visibilitychange", sync);
    pause();
  };
}

/** เหตุการณ์ที่ระบุแหล่งข้อมูลซึ่งไม่ใช่ของผู้ให้รายปัจจุบัน (ชั้นของผู้เรียก หรือพื้นหลังก่อนหน้า) */
function fromOtherSource(source: unknown, state: BasemapState): boolean {
  return source !== undefined && providerOf(source) !== providerFor(state);
}

/** style ที่ติดตั้งอยู่บนแผนที่เป็นของแหล่งปัจจุบันแล้ว */
function isCurrentStyleInstalled(target: unknown, state: BasemapState): boolean {
  const map = target as Partial<Pick<LoadProbe, "getStyle">> | null | undefined;
  const style = map?.getStyle?.();
  return style !== undefined && providerOfStyle(style) === providerFor(state);
}

/** ตัวเลือกอ่านครั้งแรกครั้งเดียว */
export function useBasemap(options: UseBasemapOptions = {}): Basemap {
  const [{ config, now }] = useState(() => {
    const { now: clock = Date.now, ...overrides } = options;
    return { config: { ...DEFAULT_BASEMAP_CONFIG, ...overrides }, now: clock };
  });
  const [reducer] = useState(
    () => (current: BasemapSnapshot, action: BasemapAction) =>
      reduceBasemap(current, action, config),
  );
  const [{ state, round, loaded }, dispatch] = useReducer(reducer, INITIAL_BASEMAP);
  const waiting = state !== "blank" && !loaded;

  useEffect(() => {
    if (!waiting) return;
    return startVisibleTimeout(() => dispatch({ type: "timeout", round }), config.loadTimeoutMs);
  }, [waiting, round, config]);

  useEffect(() => {
    if (state === "fallback") logger.warn("map.load-failed", "E-UI-MAP-FALLBACK");
    if (state === "blank") logger.warn("map.load-failed", "E-UI-MAP-BLANK");
  }, [state]);

  const onProgress = useCallback(
    (map: LoadProbe) => {
      if (!waiting || map.isStyleLoaded() !== true) return;
      // style ของแหล่งก่อนหน้าที่ยังติดตั้งอยู่ไม่นับเป็นของแหล่งปัจจุบัน
      if (providerOfStyle(map.getStyle()) !== providerFor(state)) return;
      dispatch({ type: "load", round });
    },
    [waiting, state, round],
  );

  const localizedRound = useRef<number | null>(null);

  const onStyleData = useCallback(
    (map: LabelTarget) => {
      if (providerFor(state) !== "primary" || localizedRound.current === round) return;
      const style = map.getStyle();
      if (providerOfStyle(style) !== "primary") return;
      // ตั้งก่อนแก้ เพราะ setLayoutProperty ทำให้เกิด styledata อีก
      localizedRound.current = round;
      for (const id of nameLabelLayers(style)) map.setLayoutProperty(id, "text-field", THAI_NAME);
    },
    [state, round],
  );

  // เหตุการณ์ data มาถี่ จึง dispatch เฉพาะไทล์สำเร็จแรกของรอบ หรือเมื่อมีไทล์พลาดค้างให้ล้าง
  const failedRound = useRef<number | null>(null);
  const succeededRound = useRef<number | null>(null);

  const onError = useCallback(
    (event: BasemapErrorEvent) => {
      // คำขอที่แผนที่ยกเลิกเองไม่นับ
      if (event.error?.name === "AbortError") return;
      // ชั้นข้อมูลของผู้เรียก และแหล่งของพื้นหลังก่อนหน้า ไม่ใช่ความล้มเหลวของแหล่งปัจจุบัน
      if (fromOtherSource(event.source, state)) return;
      const tile = event.tile !== undefined;
      logger.warn("map.error", tile ? "E-UI-MAP-TILE" : "E-UI-MAP-SOURCE");
      // ไม่มีทั้งไทล์และแหล่ง ขณะ style ปัจจุบันติดตั้งแล้ว (เช่น ชั้นของผู้เรียกไม่ผ่านการตรวจ, sprite)
      // ไม่ใช่ style ล้ม: ถ้าแหล่งใช้ไม่ได้จริง timeout จะสลับเอง
      if (!tile && event.source === undefined && isCurrentStyleInstalled(event.target, state)) return;
      if (tile) failedRound.current = round;
      dispatch({ type: "error", round, tile, at: now() });
    },
    [state, round, now],
  );

  const onData = useCallback(
    (event: unknown) => {
      if (succeededRound.current === round && failedRound.current !== round) return;
      if (!isProviderTile(event)) return;
      if (fromOtherSource((event as { source?: unknown }).source, state)) return;
      succeededRound.current = round;
      failedRound.current = null;
      dispatch({ type: "tileLoaded", round });
    },
    [state, round],
  );

  const retry = useCallback(() => dispatch({ type: "retry" }), []);

  return {
    state,
    round,
    mapStyle: styleFor(state),
    tilesText: tilesAttribution(state),
    onProgress,
    onStyleData,
    onError,
    onData,
    retry,
  };
}
