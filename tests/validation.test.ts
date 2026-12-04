/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { parseRecordPayload, ValidationError, MAX_WAVEFORM_POINTS } from "../lib/validation";
import { generateDemoRecord } from "../lib/comtrade/samples";
import { extractProtectionFeatures, segmentEvent } from "../lib/features/extractor";
import { diagnoseDisturbance } from "../lib/ai/classifier";

function validPayload() {
  const rec = generateDemoRecord("AG");
  const seg = segmentEvent(rec);
  const features = extractProtectionFeatures(rec, seg);
  const diagnosis = diagnoseDisturbance(features);
  return {
    station_name: rec.stationName,
    device_id: rec.deviceId,
    fault_type: diagnosis.predictedClass,
    confidence: diagnosis.confidence,
    fault_inception_ms: seg.tStartMs,
    fault_duration_ms: seg.durationMs,
    clearing_time_ms: seg.tClearedMs,
    sampling_rate: rec.samplingRate,
    v_sag_min: features.vSagMin,
    i_peak_max: features.iPkMax,
    features,
    diagnosis,
    waveform_data: {
      totalSamples: rec.totalSamples,
      nominalFrequency: rec.nominalFrequency,
      timeMs: rec.timeMs, vA: rec.vA, vB: rec.vB, vC: rec.vC, vN: rec.vN,
      iA: rec.iA, iB: rec.iB, iC: rec.iC, iN: rec.iN,
      trip: rec.trip, breaker52a: rec.breaker52a,
      inFaultIndices: seg.inFaultIndices,
    },
  };
}

describe("parseRecordPayload", () => {
  test("payload dari pipeline analisis diterima", () => {
    expect(parseRecordPayload(validPayload()).fault_type).toBe("AG");
  });

  test("field asing seperti id dan user_email dibuang", () => {
    const out = parseRecordPayload({ ...validPayload(), id: "rec_attacker", user_email: "x@y.z" }) as Record<string, unknown>;
    expect(out.id).toBeUndefined();
    expect(out.user_email).toBeUndefined();
  });

  test("menolak NaN, panjang deret berbeda, dan deret terlalu panjang", () => {
    const nan = validPayload();
    nan.confidence = Number.NaN;
    expect(() => parseRecordPayload(nan)).toThrow(ValidationError);

    const mismatch = validPayload();
    mismatch.waveform_data.iA = mismatch.waveform_data.iA.slice(1);
    expect(() => parseRecordPayload(mismatch)).toThrow(/tidak sama/);

    const huge = validPayload();
    huge.waveform_data.timeMs = new Array(MAX_WAVEFORM_POINTS + 1).fill(0);
    expect(() => parseRecordPayload(huge)).toThrow(ValidationError);
  });

  test("menolak string terlalu panjang dan severity tak dikenal", () => {
    const long = validPayload();
    long.station_name = "x".repeat(300);
    expect(() => parseRecordPayload(long)).toThrow(ValidationError);

    const sev = validPayload();
    (sev.diagnosis as { severity: string }).severity = "<script>";
    expect(() => parseRecordPayload(sev)).toThrow(ValidationError);
  });
});
