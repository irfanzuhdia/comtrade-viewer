import type {
  DiagnosticVerdict,
  ProtectionFeatures,
  SavedDisturbanceRecord,
  WaveformDataPayload,
} from "./comtrade/types";

/**
 * Validasi payload POST /api/records tanpa dependensi tambahan.
 * Hanya field yang dikenal yang disalin; field lain (mis. id, user_email) dibuang.
 */

export const MAX_WAVEFORM_POINTS = 5000;
export const MAX_RECORD_BYTES = 2 * 1024 * 1024; // ~11 deret x 5000 titik masih jauh di bawah ini

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function num(o: Obj, key: string, { min = -1e12, max = 1e12 } = {}): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
    throw new ValidationError(`Field "${key}" harus angka antara ${min} dan ${max}.`);
  }
  return v;
}

function str(o: Obj, key: string, maxLen = 255): string {
  const v = o[key];
  if (typeof v !== "string" || v.trim().length === 0 || v.length > maxLen) {
    throw new ValidationError(`Field "${key}" harus teks 1-${maxLen} karakter.`);
  }
  return v.trim();
}

function numArray(o: Obj, key: string, length?: number, optional = false): number[] | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (!Array.isArray(v) || v.length > MAX_WAVEFORM_POINTS) {
    throw new ValidationError(`Field "waveform_data.${key}" harus array maksimal ${MAX_WAVEFORM_POINTS} angka.`);
  }
  if (length !== undefined && v.length !== length) {
    throw new ValidationError(`Panjang "waveform_data.${key}" tidak sama dengan timeMs.`);
  }
  for (const x of v) {
    if (typeof x !== "number" || !Number.isFinite(x)) {
      throw new ValidationError(`"waveform_data.${key}" berisi nilai bukan angka.`);
    }
  }
  return v as number[];
}

const FEATURE_NUMBER_KEYS: (keyof ProtectionFeatures)[] = [
  "iPkA", "iPkB", "iPkC", "iPkN", "iPkMax", "vSagA", "vSagB", "vSagC", "vSagMin",
  "i1Mag", "i2Mag", "i0Mag", "i2OverI1", "i0OverI1", "v1Mag", "v2Mag", "v0Mag",
  "thdIA", "thdIB", "thdIC", "thdIMax", "thdVA", "thdVB", "thdVC",
  "faultDurationMs", "tripDelayMs", "zAppR", "zAppX", "zAppMag", "zAppDeg",
];

function features(v: unknown): ProtectionFeatures {
  if (!isObj(v)) throw new ValidationError('Field "features" wajib berupa objek.');
  const out: Obj = {};
  for (const k of FEATURE_NUMBER_KEYS) out[k] = num(v, k);
  if (typeof v.hasTrip !== "boolean") throw new ValidationError('"features.hasTrip" harus boolean.');
  out.hasTrip = v.hasTrip;
  return out as unknown as ProtectionFeatures;
}

function diagnosis(v: unknown): DiagnosticVerdict {
  if (!isObj(v)) throw new ValidationError('Field "diagnosis" wajib berupa objek.');
  const severity = v.severity;
  if (severity !== "normal" && severity !== "warning" && severity !== "critical") {
    throw new ValidationError('"diagnosis.severity" tidak valid.');
  }
  const textList = (key: string, max: number) => {
    const arr = v[key];
    if (!Array.isArray(arr) || arr.length > max) throw new ValidationError(`"diagnosis.${key}" tidak valid.`);
    return arr;
  };
  const recommendations = textList("recommendations", 20).map((r) => {
    if (typeof r !== "string" || r.length > 500) throw new ValidationError('"diagnosis.recommendations" tidak valid.');
    return r;
  });
  const keyEvidence = textList("keyEvidence", 20).map((e) => {
    if (!isObj(e)) throw new ValidationError('"diagnosis.keyEvidence" tidak valid.');
    return { label: str(e, "label", 120), value: str(e, "value", 200) };
  });
  if (typeof v.isFault !== "boolean") throw new ValidationError('"diagnosis.isFault" harus boolean.');
  return {
    predictedClass: str(v, "predictedClass", 50),
    classDescription: str(v, "classDescription", 300),
    confidence: num(v, "confidence", { min: 0, max: 1 }),
    isFault: v.isFault,
    severity,
    recommendations,
    keyEvidence,
  };
}

function waveform(v: unknown): WaveformDataPayload {
  if (!isObj(v)) throw new ValidationError('Field "waveform_data" wajib berupa objek.');
  const timeMs = numArray(v, "timeMs")!;
  if (timeMs.length < 2) throw new ValidationError("Gelombang minimal 2 titik.");
  const n = timeMs.length;
  let inFaultIndices: [number, number] | undefined;
  if (v.inFaultIndices !== undefined) {
    const idx = v.inFaultIndices;
    if (
      !Array.isArray(idx) || idx.length !== 2 ||
      !idx.every((x) => Number.isInteger(x) && x >= 0 && x < n)
    ) {
      throw new ValidationError('"waveform_data.inFaultIndices" tidak valid.');
    }
    inFaultIndices = [idx[0], idx[1]];
  }
  return {
    totalSamples: n,
    nominalFrequency: num(v, "nominalFrequency", { min: 1, max: 1000 }),
    timeMs,
    vA: numArray(v, "vA", n)!,
    vB: numArray(v, "vB", n)!,
    vC: numArray(v, "vC", n)!,
    vN: numArray(v, "vN", n, true),
    iA: numArray(v, "iA", n)!,
    iB: numArray(v, "iB", n)!,
    iC: numArray(v, "iC", n)!,
    iN: numArray(v, "iN", n, true),
    trip: numArray(v, "trip", n)!,
    breaker52a: numArray(v, "breaker52a", n)!,
    inFaultIndices,
  };
}

export function parseRecordPayload(
  body: unknown
): Omit<SavedDisturbanceRecord, "id" | "user_email" | "created_at"> {
  if (!isObj(body)) throw new ValidationError("Payload harus berupa objek JSON.");
  return {
    station_name: str(body, "station_name"),
    device_id: str(body, "device_id"),
    fault_type: str(body, "fault_type", 50),
    confidence: num(body, "confidence", { min: 0, max: 1 }),
    fault_inception_ms: num(body, "fault_inception_ms"),
    fault_duration_ms: num(body, "fault_duration_ms", { min: 0 }),
    clearing_time_ms: num(body, "clearing_time_ms"),
    sampling_rate: num(body, "sampling_rate", { min: 1, max: 10_000_000 }),
    v_sag_min: num(body, "v_sag_min"),
    i_peak_max: num(body, "i_peak_max", { min: 0 }),
    features: features(body.features),
    diagnosis: diagnosis(body.diagnosis),
    waveform_data: waveform(body.waveform_data),
  };
}

/** ID rekaman: format baru rec_<uuid>, plus format lama rec_<base36>_<acak>. */
export const RECORD_ID_PATTERN = /^rec_[A-Za-z0-9_-]{6,64}$/;
