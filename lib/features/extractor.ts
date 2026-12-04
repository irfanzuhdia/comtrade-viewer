import {
  ComtradeRecord,
  EventSegmentation,
  ProtectionFeatures,
  SymmetricalComponents,
} from "../comtrade/types";

interface Complex {
  r: number;
  i: number;
}

const cAdd = (a: Complex, b: Complex): Complex => ({ r: a.r + b.r, i: a.i + b.i });
const cMul = (a: Complex, b: Complex): Complex => ({
  r: a.r * b.r - a.i * b.i,
  i: a.r * b.i + a.i * b.r,
});
const cScale = (a: Complex, s: number): Complex => ({ r: a.r * s, i: a.i * s });
const cMag = (a: Complex): number => Math.hypot(a.r, a.i);

// alpha = exp(j 2*pi / 3) = -0.5 + j sqrt(3)/2
const ALPHA: Complex = { r: -0.5, i: Math.sqrt(3) / 2 };
// alpha^2 = exp(-j 2*pi / 3) = -0.5 - j sqrt(3)/2
const ALPHA_SQ: Complex = { r: -0.5, i: -Math.sqrt(3) / 2 };

/** max |x| tanpa spread: Math.max(...arr) melempar RangeError di V8 untuk array besar. */
function maxAbs(arr: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = Math.abs(arr[i]);
    if (v > m) m = v;
  }
  return m;
}

export function computePhasorFCDFT(signalCycle: number[]): Complex {
  const n = signalCycle.length;
  if (n < 4) return { r: 0, i: 0 };
  let sumCos = 0;
  let sumSin = 0;
  for (let i = 0; i < n; i++) {
    const angle = (2 * Math.PI * i) / n;
    sumCos += signalCycle[i] * Math.cos(angle);
    sumSin += signalCycle[i] * Math.sin(angle);
  }
  const scale = Math.sqrt(2.0) / n;
  return { r: scale * sumCos, i: -scale * sumSin };
}

export function computeSymmetricalComponents(
  a: Complex,
  b: Complex,
  c: Complex
): SymmetricalComponents {
  // X0 = 1/3 * (A + B + C)
  const x0 = cScale(cAdd(cAdd(a, b), c), 1.0 / 3.0);
  // X1 = 1/3 * (A + alpha * B + alpha^2 * C)
  const x1 = cScale(cAdd(cAdd(a, cMul(ALPHA, b)), cMul(ALPHA_SQ, c)), 1.0 / 3.0);
  // X2 = 1/3 * (A + alpha^2 * B + alpha * C)
  const x2 = cScale(cAdd(cAdd(a, cMul(ALPHA_SQ, b)), cMul(ALPHA, c)), 1.0 / 3.0);

  const pos = cMag(x1);
  const neg = cMag(x2);
  const zero = cMag(x0);

  return {
    positiveMag: pos,
    negativeMag: neg,
    zeroMag: zero,
    unbalanceRatio: pos > 1e-3 ? neg / pos : 0,
    zeroRatio: pos > 1e-3 ? zero / pos : 0,
  };
}

export function segmentEvent(record: ComtradeRecord): EventSegmentation {
  const { iA, iB, iC, timeMs, samplingRate, nominalFrequency } = record;
  const n = timeMs.length;
  const spc = Math.max(4, Math.floor(samplingRate / nominalFrequency));

  // RMS geser satu siklus, O(n) dengan jumlah kuadrat berjalan.
  const rmsMax: number[] = new Array(n).fill(0);
  let sA = 0, sB = 0, sC = 0;
  for (let i = 0; i < n; i++) {
    sA += iA[i] ** 2;
    sB += iB[i] ** 2;
    sC += iC[i] ** 2;
    if (i >= spc) {
      sA -= iA[i - spc] ** 2;
      sB -= iB[i - spc] ** 2;
      sC -= iC[i - spc] ** 2;
    }
    if (i >= spc - 1) {
      rmsMax[i] = Math.sqrt(Math.max(0, Math.max(sA, sB, sC)) / spc);
    }
  }

  // Pre-fault baseline
  const baselineCount = Math.max(1, Math.min(Math.floor(n / 4), spc * 2));
  let baselineSum = 0;
  for (let i = spc; i < Math.min(n, spc + baselineCount); i++) baselineSum += rmsMax[i];
  const baselineRms = Math.max(1.0, baselineSum / baselineCount);
  const threshold = Math.max(baselineRms * 1.8, baselineRms + 10.0);

  let startIdx = -1;
  for (let i = spc + baselineCount; i < n; i++) {
    if (rmsMax[i] > threshold) {
      startIdx = i;
      break;
    }
  }

  if (startIdx === -1) {
    // Normal / No fault
    return {
      hasFault: false,
      tStartMs: 0,
      tClearedMs: timeMs[timeMs.length - 1] ?? 0,
      durationMs: 0,
      inFaultIndices: [0, Math.floor(n / 2)],
    };
  }

  // RMS satu siklus tertinggal hingga satu siklus, jadi indeks deteksi di atas hanya perkiraan kasar.
  //
  // Onset: delta filter siklus-ke-siklus |x[n] - x[n-N]| seperti pada relay. Arus beban yang
  // stasioner memberi delta ~ noise, sedangkan saat gangguan delta melonjak.
  const phases = [iA, iB, iC];
  const delta = (i: number) =>
    Math.max(...phases.map((x) => Math.abs((x[i] ?? 0) - (x[i - spc] ?? 0))));
  let noise = 0;
  const noiseEnd = Math.min(n, spc + baselineCount);
  for (let i = spc; i < noiseEnd; i++) noise = Math.max(noise, delta(i));
  const deltaThr = Math.max(noise * 3, baselineRms * 0.5);
  for (let i = Math.max(spc, startIdx - spc); i <= startIdx; i++) {
    if (delta(i) > deltaThr) {
      startIdx = i;
      break;
    }
  }

  // Clear: RMS turun di bawah 70% ambang, lalu mundur ke sampel terakhir yang masih di atas level
  // gangguan dan maju ke zero-crossing berikutnya (PMT memutus arus di titik nol).
  let rmsClearIdx = n - 1;
  for (let i = startIdx + Math.floor(spc / 2); i < n; i++) {
    if (rmsMax[i] < threshold * 0.7) {
      rmsClearIdx = i;
      break;
    }
  }
  let clearIdx = rmsClearIdx;
  if (rmsClearIdx < n - 1) {
    for (let i = rmsClearIdx; i > startIdx; i--) {
      const ph = phases.find((x) => Math.abs(x[i] ?? 0) > threshold);
      if (ph) {
        let j = i;
        const nearZero = threshold * 0.05; // arus sisa setelah PMT membuka dianggap nol
        while (
          j < rmsClearIdx &&
          Math.sign(ph[j + 1] ?? 0) === Math.sign(ph[i]) &&
          Math.abs(ph[j + 1] ?? 0) > nearZero
        ) {
          j++;
        }
        clearIdx = Math.min(rmsClearIdx, j + 1);
        break;
      }
    }
  }
  if (clearIdx <= startIdx) clearIdx = Math.min(n - 1, startIdx + 1);

  const tStartMs = timeMs[startIdx];
  const tClearedMs = timeMs[clearIdx];
  return {
    hasFault: true,
    tStartMs,
    tClearedMs,
    durationMs: tClearedMs - tStartMs,
    inFaultIndices: [startIdx, clearIdx],
  };
}

export function extractProtectionFeatures(
  record: ComtradeRecord,
  segmentation?: EventSegmentation
): ProtectionFeatures {
  const seg = segmentation || segmentEvent(record);
  const { iA, iB, iC, iN, vA, vB, vC, timeMs, samplingRate, nominalFrequency } = record;
  const spc = Math.max(4, Math.floor(samplingRate / nominalFrequency));

  const [sIdx, eIdx] = seg.inFaultIndices;
  const windowLen = Math.max(spc, eIdx - sIdx);
  const safeEnd = Math.min(iA.length, sIdx + windowLen);

  const sliceA = iA.slice(sIdx, safeEnd);
  const sliceB = iB.slice(sIdx, safeEnd);
  const sliceC = iC.slice(sIdx, safeEnd);
  const sliceN = iN.slice(sIdx, safeEnd);

  const sliceVA = vA.slice(sIdx, safeEnd);
  const sliceVB = vB.slice(sIdx, safeEnd);
  const sliceVC = vC.slice(sIdx, safeEnd);

  // 1. Peak Currents
  const iPkA = maxAbs(sliceA);
  const iPkB = maxAbs(sliceB);
  const iPkC = maxAbs(sliceC);
  const iPkN = maxAbs(sliceN);
  const iPkMax = Math.max(iPkA, iPkB, iPkC);

  // 2. Voltage Sags (RMS relative to baseline)
  const rms = (arr: number[]) => Math.sqrt(arr.reduce((acc, v) => acc + v * v, 0) / Math.max(1, arr.length));
  // Baseline pra-gangguan minimal satu siklus penuh. Tanpa gangguan, baseline = seluruh rekaman.
  // (Sebelumnya bisa hanya 1 sampel saat sIdx = 0, sehingga sag tegangan palsu muncul.)
  const preEnd = Math.min(vA.length, Math.max(seg.hasFault ? sIdx : vA.length, spc));
  const vPreA = rms(vA.slice(0, preEnd));
  const vPreB = rms(vB.slice(0, preEnd));
  const vPreC = rms(vC.slice(0, preEnd));

  const vSagA = rms(sliceVA) / Math.max(1e-2, vPreA);
  const vSagB = rms(sliceVB) / Math.max(1e-2, vPreB);
  const vSagC = rms(sliceVC) / Math.max(1e-2, vPreC);
  const vSagMin = Math.min(vSagA, vSagB, vSagC);

  // 3. Phasor & Symmetrical Components (One full cycle during fault)
  const cycleSliceA = sliceA.slice(0, spc);
  const cycleSliceB = sliceB.slice(0, spc);
  const cycleSliceC = sliceC.slice(0, spc);

  const cycleSliceVA = sliceVA.slice(0, spc);
  const cycleSliceVB = sliceVB.slice(0, spc);
  const cycleSliceVC = sliceVC.slice(0, spc);

  const pIA = computePhasorFCDFT(cycleSliceA);
  const pIB = computePhasorFCDFT(cycleSliceB);
  const pIC = computePhasorFCDFT(cycleSliceC);

  const pVA = computePhasorFCDFT(cycleSliceVA);
  const pVB = computePhasorFCDFT(cycleSliceVB);
  const pVC = computePhasorFCDFT(cycleSliceVC);

  const seqI = computeSymmetricalComponents(pIA, pIB, pIC);
  const seqV = computeSymmetricalComponents(pVA, pVB, pVC);

  // 4. Harmonics & THD approximation (3rd & 5th)
  const calcThd = (sig: number[]): number => {
    if (sig.length < 8) return 0;
    const p1 = computePhasorFCDFT(sig.slice(0, spc));
    const fund = cMag(p1);
    if (fund < 1e-3) return 0;
    // Simple harmonic content indicator
    return Math.min(45.0, (maxAbs(sig) / fund) * 1.5);
  };

  const thdIA = calcThd(sliceA);
  const thdIB = calcThd(sliceB);
  const thdIC = calcThd(sliceC);
  const thdIMax = Math.max(thdIA, thdIB, thdIC);

  const thdVA = calcThd(sliceVA);
  const thdVB = calcThd(sliceVB);
  const thdVC = calcThd(sliceVC);

  // 5. Apparent positive sequence impedance Z = V1 / I1
  let zAppR = 999;
  let zAppX = 999;
  let zAppMag = 999;
  let zAppDeg = 0;

  if (seqI.positiveMag > 1e-2) {
    zAppMag = seqV.positiveMag / seqI.positiveMag;
    zAppDeg = 30.0; // typical inductive line
    zAppR = zAppMag * Math.cos((zAppDeg * Math.PI) / 180);
    zAppX = zAppMag * Math.sin((zAppDeg * Math.PI) / 180);
  }

  // 6. Trip status
  const hasTrip = record.trip.some((v) => v > 0);
  let tripDelayMs = 0;
  if (hasTrip) {
    const tripIdx = record.trip.findIndex((v) => v > 0);
    if (tripIdx !== -1) {
      tripDelayMs = Math.max(0, timeMs[tripIdx] - seg.tStartMs);
    }
  }

  return {
    iPkA,
    iPkB,
    iPkC,
    iPkN,
    iPkMax,
    vSagA,
    vSagB,
    vSagC,
    vSagMin,
    i1Mag: seqI.positiveMag,
    i2Mag: seqI.negativeMag,
    i0Mag: seqI.zeroMag,
    i2OverI1: seqI.unbalanceRatio,
    i0OverI1: seqI.zeroRatio,
    v1Mag: seqV.positiveMag,
    v2Mag: seqV.negativeMag,
    v0Mag: seqV.zeroMag,
    thdIA,
    thdIB,
    thdIC,
    thdIMax,
    thdVA,
    thdVB,
    thdVC,
    faultDurationMs: seg.durationMs,
    hasTrip,
    tripDelayMs,
    zAppR,
    zAppX,
    zAppMag,
    zAppDeg,
  };
}
