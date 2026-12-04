export interface AnalogChannel {
  index: number;
  name: string;
  phase: string;
  unit: string;
  a: number; // multiplier
  b: number; // offset
  data: Float64Array | number[];
}

export interface DigitalChannel {
  index: number;
  name: string;
  phase: string;
  data: Int8Array | number[];
}

export interface ComtradeRecord {
  stationName: string;
  deviceId: string;
  revisionYear: string;
  nominalFrequency: number;
  samplingRate: number;
  totalSamples: number;
  timestamps: number[]; // in seconds
  timeMs: number[];     // in milliseconds
  // Standard mapped analog channels
  vA: number[];
  vB: number[];
  vC: number[];
  vN: number[];
  iA: number[];
  iB: number[];
  iC: number[];
  iN: number[];
  // Standard mapped digital channels
  trip: number[];
  breaker52a: number[];
  rawAnalog: AnalogChannel[];
  rawDigital: DigitalChannel[];
  /** Catatan non-fatal dari parser, mis. baris rusak yang dilewati. */
  warnings?: string[];
}

export interface EventSegmentation {
  hasFault: boolean;
  tStartMs: number;
  tClearedMs: number;
  durationMs: number;
  inFaultIndices: [number, number];
}

export interface SymmetricalComponents {
  positiveMag: number;
  negativeMag: number;
  zeroMag: number;
  unbalanceRatio: number; // I2 / I1
  zeroRatio: number;      // I0 / I1
}

export interface ProtectionFeatures {
  // Peak currents
  iPkA: number;
  iPkB: number;
  iPkC: number;
  iPkN: number;
  iPkMax: number;
  // Voltage sags
  vSagA: number;
  vSagB: number;
  vSagC: number;
  vSagMin: number;
  // Symmetrical components
  i1Mag: number;
  i2Mag: number;
  i0Mag: number;
  i2OverI1: number;
  i0OverI1: number;
  v1Mag: number;
  v2Mag: number;
  v0Mag: number;
  // Harmonics & THD
  thdIA: number;
  thdIB: number;
  thdIC: number;
  thdIMax: number;
  thdVA: number;
  thdVB: number;
  thdVC: number;
  // Durations & flags
  faultDurationMs: number;
  hasTrip: boolean;
  tripDelayMs: number;
  // Apparent impedance
  zAppR: number;
  zAppX: number;
  zAppMag: number;
  zAppDeg: number;
}

export interface DiagnosticVerdict {
  predictedClass: string;
  classDescription: string;
  confidence: number; // 0.0 to 1.0 (cAI)
  isFault: boolean;
  severity: "normal" | "warning" | "critical";
  recommendations: string[];
  keyEvidence: { label: string; value: string }[];
}

export interface WaveformDataPayload {
  totalSamples: number;
  nominalFrequency: number;
  timeMs: number[];
  vA: number[];
  vB: number[];
  vC: number[];
  vN?: number[];
  iA: number[];
  iB: number[];
  iC: number[];
  iN?: number[];
  trip: number[];
  breaker52a: number[];
  inFaultIndices?: [number, number];
}

export interface SavedDisturbanceRecord {
  id: string;
  station_name: string;
  device_id: string;
  fault_type: string;
  confidence: number;
  fault_inception_ms: number;
  fault_duration_ms: number;
  clearing_time_ms: number;
  sampling_rate: number;
  v_sag_min: number;
  i_peak_max: number;
  features: ProtectionFeatures;
  diagnosis: DiagnosticVerdict;
  waveform_data: WaveformDataPayload;
  user_email?: string;
  created_at?: string;
}

export function reconstructRecordFromSaved(saved: SavedDisturbanceRecord): ComtradeRecord {
  const wf = saved.waveform_data;
  const sRate = saved.sampling_rate || 1000;
  const numSamples = wf.totalSamples || (wf.timeMs ? wf.timeMs.length : 0);

  let timeMs = wf.timeMs;
  const isInvalidTime =
    !timeMs ||
    timeMs.length === 0 ||
    timeMs.every((t) => Math.abs(t - timeMs[0]) < 1e-3) ||
    timeMs.some((t) => t >= 4294000);

  if (isInvalidTime && sRate > 0) {
    timeMs = Array.from({ length: numSamples }, (_, i) => (i / sRate) * 1000.0);
  }

  return {
    stationName: saved.station_name,
    deviceId: saved.device_id,
    revisionYear: "2026",
    nominalFrequency: wf.nominalFrequency || 50,
    samplingRate: sRate,
    totalSamples: numSamples,
    timestamps: timeMs.map((t) => t / 1000),
    timeMs,
    vA: wf.vA,
    vB: wf.vB,
    vC: wf.vC,
    vN: wf.vN || new Array(numSamples).fill(0),
    iA: wf.iA,
    iB: wf.iB,
    iC: wf.iC,
    iN: wf.iN || new Array(numSamples).fill(0),
    trip: wf.trip,
    breaker52a: wf.breaker52a,
    rawAnalog: [],
    rawDigital: [],
  };
}
