import { ComtradeRecord, DiagnosticVerdict, EventSegmentation, ProtectionFeatures, WaveformDataPayload } from "../comtrade/types";
import { extractProtectionFeatures, segmentEvent } from "../features/extractor";
import { diagnoseDisturbance } from "../ai/classifier";

export interface Analysis {
  segmentation: EventSegmentation;
  features: ProtectionFeatures;
  diagnosis: DiagnosticVerdict;
}

export function analyzeRecord(record: ComtradeRecord): Analysis {
  const segmentation = segmentEvent(record);
  const features = extractProtectionFeatures(record, segmentation);
  return { segmentation, features, diagnosis: diagnoseDisturbance(features) };
}

const MAX_STORED_POINTS = 4000;
const round2 = (v: number) => Math.round((v || 0) * 100) / 100;

/** Perkecil gelombang untuk disimpan: maksimal 4000 titik, 2 desimal. */
export function compactWaveform(rec: ComtradeRecord, inFault?: [number, number]): WaveformDataPayload {
  const len = rec.timeMs.length;
  const stride = Math.max(1, Math.ceil(len / MAX_STORED_POINTS));
  const idx: number[] = [];
  for (let i = 0; i < len; i += stride) idx.push(i);
  if (idx[idx.length - 1] !== len - 1) idx.push(len - 1);

  const pick = (arr: number[], round = true) => idx.map((i) => (round ? round2(arr[i]) : arr[i] || 0));
  return {
    totalSamples: idx.length,
    nominalFrequency: rec.nominalFrequency,
    timeMs: pick(rec.timeMs),
    vA: pick(rec.vA),
    vB: pick(rec.vB),
    vC: pick(rec.vC),
    vN: pick(rec.vN),
    iA: pick(rec.iA),
    iB: pick(rec.iB),
    iC: pick(rec.iC),
    iN: pick(rec.iN),
    trip: pick(rec.trip, false),
    breaker52a: pick(rec.breaker52a, false),
    inFaultIndices: inFault
      ? [Math.min(idx.length - 1, Math.floor(inFault[0] / stride)), Math.min(idx.length - 1, Math.floor(inFault[1] / stride))]
      : undefined,
  };
}
