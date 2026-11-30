// Types and client for docs/contract/API.md (HD2). This file is the source of truth for the web side.
// types.ts / generated/ come from the earlier design and do not match this contract.
//
// Privacy: requests that carry coordinates use POST only, so coordinates never appear in URLs or logs.

export type LonLat = [number, number];

export type DataLabel = "SIMULATED" | "GENERIC_ASSUMPTION" | "DEMO_DATA" | "LIVE" | (string & {});

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "OUT_OF_AREA"
  | "PIN_REQUIRED"
  | "PIN_INVALID"
  | "NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "STALE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "AI_UNAVAILABLE"
  | "CITY_UNAVAILABLE"
  | "NO_ROUTE"
  | "NETWORK"
  | (string & {});

export interface Attribution {
  name: string;
  license?: string;
  url?: string;
}

export interface Config {
  ai: { configured: boolean; model: string | null };
  serviceArea: [number, number, number, number];
  attribution: Attribution[];
  cityAvailable: boolean;
  distributionEnabled: boolean;
  operatorPinRequired: boolean;
}

export interface Place {
  id: string;
  name: string;
  nameEn?: string | null;
  kind: "road" | "district" | "place" | (string & {});
  lonlat: LonLat;
}

export interface LineString {
  type: "LineString";
  coordinates: LonLat[];
}

export interface Route {
  id: string; // r1..r4
  geometry: LineString;
  distanceM: number;
  freeFlowS: number;
  roadNames: string[];
  overlapPct: number;
  segmentIds?: number[];
  steps?: unknown[];
}

export type EvidenceKind = "incident" | "weather" | "event" | "history" | "camera" | "report" | "load";

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  textTh: string;
  observedAt: string | null;
  ageS: number | null;
  source: string;
  labels: DataLabel[];
  unconfirmed: boolean;
}

export interface Candidate {
  id: string;
  geometry: LineString;
  distanceM: number;
  freeFlowS: number;
  roadNames: string[];
  overlapPct: number;
  evidenceIds: string[];
  activeTrips: number | { user: number; simulated: number };
  // from the AI and the bounds
  delayFactor?: number;
  estimatedS?: number;
  share?: number;
  appliedShare?: number;
  reasonTh?: string;
}

export type SourceState = "ok" | "unavailable" | "stale" | "none_nearby";

export interface Policy {
  id: string;
  corridorId: string;
  createdAt: string;
  validUntil: string;
  by: "ai";
  candidates: Candidate[];
  summaryTh: string;
  adjustments: string[];
  evidence: Evidence[];
  sources: { kind: string; status: SourceState; noteTh?: string }[];
  trigger: string | null;
}

export interface Suggestion {
  policyId: string;
  route: Route;
  reasonTh: string;
  savedS: number | null; // may be negative: do not present as "saved"
  createdAt: string;
}

export type TripStatus = "active" | "arrived" | "cancelled" | "expired";

export interface Trip {
  id: string;
  source: "user" | "simulated";
  status: TripStatus;
  distributed: boolean;
  policyId: string | null;
  route: Route;
  reasonTh: string;
  labels: DataLabel[];
  createdAt: string;
  expiresAt: string;
  suggestion: Suggestion | null;
}

export type JobStatus = "queued" | "running" | "done" | "failed";
export type TraceStep = "context" | "ai" | "bounds" | "assign" | (string & {});

export interface Job {
  id: string;
  status: JobStatus;
  kind: "decide" | "refresh" | "testload" | (string & {});
  trace: { step: TraceStep; status: string; atS: number; noteTh?: string }[];
  mode: string | null;
  tripId: string | null;
  policyId: string | null;
  error?: { code: ApiErrorCode; message: string };
}

export type CreateTripResult = { jobId: string } | { trip: Trip };

// ---------------------------------------------------------------- client

export class ApiError extends Error {
  constructor(public code: ApiErrorCode, message: string, public status: number) {
    super(message);
    this.name = "ApiError";
  }
}

const BASE = "/api";

async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown,
                       headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(err?.code ?? "INTERNAL", err?.message ?? "เซิร์ฟเวอร์ตอบผิดรูปแบบ", res.status);
  }
  return data as T;
}

const pinHeader = (pin?: string): Record<string, string> => (pin ? { "x-operator-pin": pin } : {});

export const api = {
  config: () => call<Config>("GET", "/config"),
  search: (q: string) => call<{ places: Place[] }>("POST", "/search", { q }),

  createTrip: (from: LonLat, to: LonLat) => call<CreateTripResult>("POST", "/trips", { from, to }),
  trip: (id: string) => call<{ trip: Trip; policy: Policy | null }>("GET", `/trips/${encodeURIComponent(id)}`),
  acceptSuggestion: (id: string) => call<{ trip: Trip }>("POST", `/trips/${encodeURIComponent(id)}/accept-suggestion`),
  dismissSuggestion: (id: string) => call<{ trip: Trip }>("POST", `/trips/${encodeURIComponent(id)}/dismiss-suggestion`),
  arrive: (id: string) => call<{ trip: Trip }>("POST", `/trips/${encodeURIComponent(id)}/arrive`),
  cancel: (id: string) => call<{ trip: Trip }>("POST", `/trips/${encodeURIComponent(id)}/cancel`),

  job: (id: string) => call<Job>("GET", `/jobs/${encodeURIComponent(id)}`),

  incidents: () => call<{ incidents: unknown[] }>("GET", "/incidents"),
  reportIncident: (lonlat: LonLat, text: string) => call<unknown>("POST", "/incidents", { lonlat, text }),

  // operator (HD5)
  distribution: (pin?: string) => call<unknown>("GET", "/distribution", undefined, pinHeader(pin)),
  setDistribution: (enabled: boolean, pin?: string) =>
    call<{ enabled: boolean }>("POST", "/distribution/enabled", { enabled }, pinHeader(pin)),
  refreshCorridor: (id: string, pin?: string) =>
    call<{ jobId: string }>("POST", `/distribution/corridors/${encodeURIComponent(id)}/refresh`, undefined, pinHeader(pin)),
  testload: (from: LonLat, to: LonLat, count: number, pin?: string) =>
    call<unknown>("POST", "/testload", { from, to, count }, pinHeader(pin)),
  clearTestload: (pin?: string) => call<{ removed: number }>("DELETE", "/testload", undefined, pinHeader(pin)),
};

/** Poll a job until it finishes. Stops when the signal aborts. */
export async function waitForJob(id: string, onUpdate?: (job: Job) => void, signal?: AbortSignal,
                                 intervalMs = 500): Promise<Job> {
  for (;;) {
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    const job = await api.job(id);
    onUpdate?.(job);
    if (job.status === "done" || job.status === "failed") return job;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
