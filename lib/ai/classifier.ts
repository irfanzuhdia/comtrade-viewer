import { DiagnosticVerdict, ProtectionFeatures } from "../comtrade/types";

/**
 * Klasifikasi jenis gangguan berbasis aturan (rule-based), bukan model machine learning.
 *
 * Aturan memakai besaran fisika proteksi: arus puncak per fasa, sag tegangan, dan rasio
 * komponen simetris I2/I1 serta I0/I1. Ambang batas dipilih untuk penyulang distribusi
 * dan belum dikalibrasi terhadap dataset gangguan nyata. Nilai `confidence` adalah skor
 * heuristik tetap per cabang aturan, bukan probabilitas terkalibrasi.
 */
export function diagnoseDisturbance(features: ProtectionFeatures): DiagnosticVerdict {
  const {
    iPkA, iPkB, iPkC, iPkN, iPkMax,
    vSagA, vSagB, vSagC, vSagMin,
    i1Mag, i2Mag, i0Mag, i2OverI1, i0OverI1,
    faultDurationMs, hasTrip
  } = features;

  // 1. Normal / No Fault Condition
  if (vSagMin > 0.85 && iPkMax < 180 && i2OverI1 < 0.15 && i0OverI1 < 0.15) {
    return {
      predictedClass: "Normal",
      classDescription: "Normal Operating State (No Fault Detected)",
      confidence: 0.99,
      isFault: false,
      severity: "normal",
      recommendations: [
        "Besaran arus dan tegangan masih dalam batas normal.",
        "Tidak diperlukan tindakan pemeliharaan segera.",
      ],
      keyEvidence: [
        { label: "Tegangan minimum", value: `${(vSagMin * 100).toFixed(1)}% pra-gangguan` },
        { label: "Arus puncak", value: `${iPkMax.toFixed(1)} A` },
        { label: "Ketidakseimbangan I2/I1", value: `${(i2OverI1 * 100).toFixed(1)}%` },
        { label: "Urutan nol I0/I1", value: `${(i0OverI1 * 100).toFixed(1)}%` },
      ],
    };
  }

  // Determine affected phases based on current surge and voltage dip
  const thrCurrent = Math.max(140.0, i1Mag * 1.5);
  const thrSag = 0.70;

  const aInvolved = iPkA > thrCurrent || vSagA < thrSag;
  const bInvolved = iPkB > thrCurrent || vSagB < thrSag;
  const cInvolved = iPkC > thrCurrent || vSagC < thrSag;
  const groundInvolved = i0OverI1 > 0.18 || (iPkN > 40 && i0Mag > 15);

  let predictedClass = "Unknown";
  let classDescription = "Unclassified Disturbance";
  let confidence = 0.92;

  // 2. Three-Phase Symmetrical Fault (ABC)
  if (aInvolved && bInvolved && cInvolved && !groundInvolved && i2OverI1 < 0.25) {
    predictedClass = "ABC";
    classDescription = "Three-Phase Symmetrical Fault (A-B-C)";
    confidence = 0.99;
  }
  // 3. Double Line-to-Ground (LLG)
  else if (groundInvolved && [aInvolved, bInvolved, cInvolved].filter(Boolean).length >= 2) {
    if (aInvolved && bInvolved && !cInvolved) {
      predictedClass = "ABG";
      classDescription = "Double Line-to-Ground Fault (A-B-G)";
    } else if (bInvolved && cInvolved && !aInvolved) {
      predictedClass = "BCG";
      classDescription = "Double Line-to-Ground Fault (B-C-G)";
    } else if (cInvolved && aInvolved && !bInvolved) {
      predictedClass = "CAG";
      classDescription = "Double Line-to-Ground Fault (C-A-G)";
    } else {
      predictedClass = "ABG";
      classDescription = "Multi-phase Ground Fault";
    }
    confidence = 0.96;
  }
  // 4. Line-to-Line (LL)
  else if (!groundInvolved && [aInvolved, bInvolved, cInvolved].filter(Boolean).length >= 2) {
    if (aInvolved && bInvolved) {
      predictedClass = "AB";
      classDescription = "Line-to-Line Isolated Fault (A-B)";
    } else if (bInvolved && cInvolved) {
      predictedClass = "BC";
      classDescription = "Line-to-Line Isolated Fault (B-C)";
    } else if (cInvolved && aInvolved) {
      predictedClass = "CA";
      classDescription = "Line-to-Line Isolated Fault (C-A)";
    } else {
      predictedClass = "BC";
      classDescription = "Phase-to-Phase Fault";
    }
    confidence = 0.97;
  }
  // 5. Single Line-to-Ground (SLG)
  else if (groundInvolved || [aInvolved, bInvolved, cInvolved].filter(Boolean).length === 1) {
    // Pick the most severe phase
    const scores = [
      { ph: "A", score: iPkA * (1.0 / Math.max(0.1, vSagA)) },
      { ph: "B", score: iPkB * (1.0 / Math.max(0.1, vSagB)) },
      { ph: "C", score: iPkC * (1.0 / Math.max(0.1, vSagC)) },
    ];
    scores.sort((x, y) => y.score - x.score);
    const topPh = scores[0].ph;

    predictedClass = `${topPh}G`;
    classDescription = `Single Line-to-Ground Fault (Phase ${topPh}-Ground)`;
    confidence = 0.98;
  } else {
    predictedClass = "AG";
    classDescription = "Transient Asymmetric Disturbance (Likely AG)";
    confidence = 0.85;
  }

  const recommendations = [
    `Cocokkan dengan setting dan koordinasi relay untuk gangguan ${predictedClass}.`,
    `Periksa isolator, konduktor fasa yang terlibat, dan sistem pentanahan.`,
    hasTrip
      ? `Sinyal TRIP terekam; gangguan clear dalam ${faultDurationMs.toFixed(1)} ms.`
      : `Tidak ada sinyal TRIP di kanal digital. Pastikan kanal trip ikut direkam, lalu audit kerja proteksi.`,
  ];

  return {
    predictedClass,
    classDescription,
    confidence,
    isFault: true,
    severity: "critical",
    recommendations,
    keyEvidence: [
      { label: "Arus urutan nol I0", value: `${i0Mag.toFixed(1)} A (${(i0OverI1 * 100).toFixed(1)}% I1)` },
      { label: "Arus urutan negatif I2", value: `${i2Mag.toFixed(1)} A (${(i2OverI1 * 100).toFixed(1)}% I1)` },
      { label: "Arus gangguan puncak", value: `${iPkMax.toFixed(1)} A` },
      { label: "Tegangan minimum", value: `${(vSagMin * 100).toFixed(1)}% pra-gangguan` },
      { label: "Durasi hingga clear", value: `${faultDurationMs.toFixed(1)} ms` },
    ],
  };
}
