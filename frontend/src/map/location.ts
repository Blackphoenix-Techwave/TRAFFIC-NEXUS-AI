// จุดเดียวที่เรียกตำแหน่งของเบราว์เซอร์: เรียกเมื่อผู้ใช้กดเท่านั้น ครั้งละหนึ่งค่า
// ไม่เก็บถาวร ไม่ log และไม่ส่งออก

export interface GeoPosition {
  lat: number;
  lng: number;
}

export type LocationFailure = "denied" | "unavailable" | "timeout" | "unsupported";

export type LocationResult =
  { ok: true; point: GeoPosition } | { ok: false; reason: LocationFailure };

export const LOCATION_TIMEOUT_MS = 10_000;

// รหัสของ GeolocationPositionError
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

function reasonOf(code: number): LocationFailure {
  if (code === PERMISSION_DENIED) return "denied";
  return code === TIMEOUT ? "timeout" : "unavailable";
}

export function requestLocation(
  geolocation: Pick<Geolocation, "getCurrentPosition"> | undefined = globalThis.navigator
    ?.geolocation,
): Promise<LocationResult> {
  if (!geolocation) return Promise.resolve({ ok: false, reason: "unsupported" });
  return new Promise((resolve) => {
    try {
      geolocation.getCurrentPosition(
        ({ coords }) =>
          resolve({ ok: true, point: { lat: coords.latitude, lng: coords.longitude } }),
        (error) => resolve({ ok: false, reason: reasonOf(error.code) }),
        { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 0 },
      );
    } catch {
      resolve({ ok: false, reason: "unavailable" });
    }
  });
}
