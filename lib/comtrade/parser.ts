import { AnalogChannel, ComtradeRecord, DigitalChannel } from "./types";

/**
 * Parser IEEE C37.111 COMTRADE (revisi 1991, 1999, 2013).
 *
 * Format data yang didukung: ASCII, BINARY (int16), BINARY32 (int32), FLOAT32.
 * Semua kesalahan format dilempar sebagai ComtradeParseError dengan pesan yang bisa
 * ditampilkan langsung ke pengguna, jadi UI tidak perlu menebak arti TypeError.
 */

export class ComtradeParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ComtradeParseError";
  }
}

export const PARSER_LIMITS = {
  maxAnalogChannels: 512,
  maxDigitalChannels: 2048,
  maxSamples: 2_000_000,
  /** samples x channels; ~40 juta angka sudah ratusan MB di memori browser. */
  maxCells: 40_000_000,
} as const;

type DataFormat = "ASCII" | "BINARY" | "BINARY32" | "FLOAT32";

const TIMESTAMP_MISSING = 0xffffffff;
const ASCII_MISSING_1999 = 99999;

interface CfgReader {
  next(label: string): string;
  peek(): string | undefined;
}

function makeReader(lines: string[]): CfgReader {
  let idx = 0;
  return {
    next(label: string) {
      if (idx >= lines.length) {
        throw new ComtradeParseError(
          `Berkas .CFG terpotong: baris "${label}" (baris ke-${idx + 1}) tidak ditemukan.`
        );
      }
      return lines[idx++];
    },
    peek() {
      return lines[idx];
    },
  };
}

const splitCsv = (line: string) => line.split(",").map((s) => s.trim());

function finiteOr(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseCount(token: string | undefined, suffix: "A" | "D"): number {
  if (!token) return 0;
  const m = token.match(new RegExp(`^(\\d+)\\s*${suffix}$`, "i"));
  if (!m) {
    throw new ComtradeParseError(`Jumlah kanal "${token}" di baris ke-2 .CFG tidak valid.`);
  }
  return parseInt(m[1], 10);
}

function parseDataFormat(raw: string | undefined): DataFormat {
  const ft = (raw ?? "ASCII").trim().toUpperCase();
  if (ft === "ASCII" || ft === "BINARY" || ft === "BINARY32" || ft === "FLOAT32") return ft;
  throw new ComtradeParseError(
    `Format data "${raw}" tidak dikenali. Yang didukung: ASCII, BINARY, BINARY32, FLOAT32.`
  );
}

export function parseComtrade(
  cfgContent: string,
  datContent: string | ArrayBuffer
): ComtradeRecord {
  if (typeof cfgContent !== "string" || cfgContent.length === 0) {
    throw new ComtradeParseError("Berkas .CFG kosong.");
  }
  if (cfgContent.includes("\u0000")) {
    throw new ComtradeParseError("Berkas .CFG terlihat biner. Pastikan .CFG dan .DAT tidak tertukar.");
  }

  const cfgLines = cfgContent
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const reader = makeReader(cfgLines);
  const warnings: string[] = [];

  // Baris 1: station_name, rec_dev_id, rev_year
  const line1 = splitCsv(reader.next("nama stasiun"));
  const stationName = (line1[0] || "STATION").slice(0, 128);
  const deviceId = (line1[1] || "RELAY").slice(0, 128);
  const revYear = line1[2] || "1991";

  // Baris 2: TT, ##A, ##D
  const line2 = splitCsv(reader.next("jumlah kanal"));
  const numA = parseCount(line2.find((s) => /a$/i.test(s)), "A");
  const numD = parseCount(line2.find((s) => /d$/i.test(s)), "D");
  const total = parseInt(line2[0], 10);
  if (Number.isFinite(total) && total !== numA + numD) {
    warnings.push(`Total kanal ${total} tidak sama dengan ${numA}A + ${numD}D; memakai ${numA}A dan ${numD}D.`);
  }
  if (numA > PARSER_LIMITS.maxAnalogChannels || numD > PARSER_LIMITS.maxDigitalChannels) {
    throw new ComtradeParseError(`Jumlah kanal terlalu besar (${numA}A, ${numD}D).`);
  }
  if (numA === 0) {
    throw new ComtradeParseError("Rekaman tidak memiliki kanal analog, tidak ada gelombang untuk dianalisis.");
  }

  const analogChannels: AnalogChannel[] = [];
  for (let i = 0; i < numA; i++) {
    const parts = splitCsv(reader.next(`kanal analog ${i + 1}`));
    if (parts.length < 6) {
      throw new ComtradeParseError(`Definisi kanal analog ${i + 1} di .CFG tidak lengkap.`);
    }
    analogChannels.push({
      index: i + 1,
      name: parts[1] || `A${i + 1}`,
      phase: parts[2] || "",
      unit: parts[4] || "",
      a: finiteOr(parts[5], 1),
      b: finiteOr(parts[6], 0),
      data: [],
    });
  }

  const digitalChannels: DigitalChannel[] = [];
  for (let i = 0; i < numD; i++) {
    const parts = splitCsv(reader.next(`kanal digital ${i + 1}`));
    digitalChannels.push({
      index: i + 1,
      name: parts[1] || `D${i + 1}`,
      phase: parts[2] || "",
      data: [],
    });
  }

  const nominalFrequency = finiteOr(reader.next("frekuensi nominal"), 50);
  if (nominalFrequency <= 0 || nominalFrequency > 1000) {
    throw new ComtradeParseError(`Frekuensi nominal ${nominalFrequency} Hz tidak masuk akal.`);
  }

  const nrates = Math.max(0, Math.trunc(finiteOr(reader.next("jumlah sampling rate"), 1)));
  let samplingRate = 0;
  let expectedSamples = 0;
  // Standar: nrates = 0 berarti tanpa rate tetap; tetap ada satu baris "0,endsamp".
  const rateLines = Math.max(1, nrates);
  for (let r = 0; r < rateLines; r++) {
    const parts = splitCsv(reader.next(`sampling rate ${r + 1}`));
    const rate = finiteOr(parts[0], 0);
    const endSamp = Math.trunc(finiteOr(parts[1], 0));
    if (r === 0) samplingRate = rate > 0 ? rate : 0;
    expectedSamples = Math.max(expectedSamples, endSamp);
  }
  if (nrates > 1) {
    warnings.push(`Rekaman memakai ${nrates} sampling rate; waktu sampel diambil dari timestamp.`);
  }

  reader.next("waktu sampel pertama");
  reader.next("waktu trigger");

  const format = parseDataFormat(reader.peek() === undefined ? "ASCII" : reader.next("tipe berkas"));
  const timeMult = reader.peek() !== undefined ? finiteOr(reader.next("timemult"), 1) || 1 : 1;

  if (expectedSamples > PARSER_LIMITS.maxSamples) {
    throw new ComtradeParseError(
      `Rekaman terlalu panjang (${expectedSamples.toLocaleString()} sampel, batas ${PARSER_LIMITS.maxSamples.toLocaleString()}).`
    );
  }

  const rawTimes: number[] = [];
  if (format === "ASCII") {
    const text = typeof datContent === "string" ? datContent : new TextDecoder().decode(datContent);
    parseAsciiDat(text, analogChannels, digitalChannels, rawTimes, warnings);
  } else {
    if (!(datContent instanceof ArrayBuffer)) {
      throw new ComtradeParseError(`.CFG menyatakan format ${format}, tetapi data .DAT bukan biner.`);
    }
    parseBinaryDat(datContent, format, analogChannels, digitalChannels, rawTimes, expectedSamples, warnings);
  }

  const totalSamples = rawTimes.length;
  if (totalSamples === 0) {
    throw new ComtradeParseError("Berkas .DAT tidak berisi sampel yang bisa dibaca.");
  }
  if (expectedSamples > 0 && expectedSamples !== totalSamples) {
    warnings.push(`.CFG menyebut ${expectedSamples} sampel, .DAT berisi ${totalSamples}.`);
  }

  // Timestamp tidak tersedia (0xFFFFFFFF / kosong) atau tidak naik: hitung dari sampling rate
  // sesuai C37.111, t_n = n / fs. Jika rate juga tidak ada, rekaman tidak bisa dipetakan ke waktu.
  const timestamps = rawTimes.map((t) => (t * timeMult) / 1e6);
  const timestampsUsable =
    totalSamples > 1 &&
    rawTimes.every((t) => Number.isFinite(t) && t !== TIMESTAMP_MISSING) &&
    timestamps[totalSamples - 1] > timestamps[0];

  if (!timestampsUsable) {
    if (samplingRate <= 0) {
      throw new ComtradeParseError("Timestamp .DAT tidak tersedia dan .CFG tidak mencantumkan sampling rate.");
    }
    for (let s = 0; s < totalSamples; s++) timestamps[s] = s / samplingRate;
  } else if (samplingRate <= 0) {
    samplingRate = (totalSamples - 1) / (timestamps[totalSamples - 1] - timestamps[0]);
  }

  const timeMs = timestamps.map((t) => t * 1000);
  const mapped = mapStandardChannels(analogChannels, digitalChannels, totalSamples);

  return {
    stationName,
    deviceId,
    revisionYear: revYear,
    nominalFrequency,
    samplingRate,
    totalSamples,
    timestamps,
    timeMs,
    ...mapped,
    rawAnalog: analogChannels,
    rawDigital: digitalChannels,
    warnings,
  };
}

function checkCellBudget(samples: number, channels: number) {
  if (samples > PARSER_LIMITS.maxSamples || samples * Math.max(1, channels) > PARSER_LIMITS.maxCells) {
    throw new ComtradeParseError(
      `Rekaman terlalu besar untuk diproses di browser (${samples.toLocaleString()} sampel x ${channels} kanal).`
    );
  }
}

function parseAsciiDat(
  text: string,
  analog: AnalogChannel[],
  digital: DigitalChannel[],
  rawTimes: number[],
  warnings: string[]
) {
  const numA = analog.length;
  const numD = digital.length;
  const aData = analog.map(() => [] as number[]);
  const dData = digital.map(() => [] as number[]);
  const lastValid = new Array(numA).fill(0);
  let skipped = 0;

  const lines = text.split(/\r?\n/);
  checkCellBudget(lines.length, numA + numD);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(",");
    if (tokens.length < 2 + numA) {
      skipped++;
      continue;
    }

    // tokens[0] = nomor sampel, tokens[1] = timestamp (mikrodetik, sebelum timemult)
    const t = tokens[1].trim();
    rawTimes.push(t === "" ? NaN : Number(t));

    for (let i = 0; i < numA; i++) {
      const raw = tokens[2 + i].trim();
      const v = raw === "" ? NaN : Number(raw);
      // Data hilang (kosong atau 99999 di revisi 1999): pakai nilai valid sebelumnya agar tidak muncul lonjakan palsu.
      if (!Number.isFinite(v) || v === ASCII_MISSING_1999) {
        aData[i].push(lastValid[i]);
      } else {
        const scaled = v * analog[i].a + analog[i].b;
        lastValid[i] = scaled;
        aData[i].push(scaled);
      }
    }
    for (let i = 0; i < numD; i++) {
      const v = Number(tokens[2 + numA + i]);
      dData[i].push(v > 0 ? 1 : 0);
    }
  }

  if (skipped > 0) warnings.push(`${skipped} baris .DAT dilewati karena jumlah kolomnya kurang.`);
  analog.forEach((ch, i) => (ch.data = aData[i]));
  digital.forEach((ch, i) => (ch.data = dData[i]));
}

function parseBinaryDat(
  buffer: ArrayBuffer,
  format: Exclude<DataFormat, "ASCII">,
  analog: AnalogChannel[],
  digital: DigitalChannel[],
  rawTimes: number[],
  expectedSamples: number,
  warnings: string[]
) {
  const view = new DataView(buffer);
  const numA = analog.length;
  const numD = digital.length;
  const analogBytes = format === "BINARY" ? 2 : 4;
  const numDigitalWords = Math.ceil(numD / 16);
  const bytesPerSample = 8 + numA * analogBytes + numDigitalWords * 2;

  let totalSamples = Math.floor(buffer.byteLength / bytesPerSample);
  if (buffer.byteLength % bytesPerSample !== 0) {
    warnings.push(
      `Ukuran .DAT bukan kelipatan ${bytesPerSample} byte per sampel; ${buffer.byteLength % bytesPerSample} byte terakhir diabaikan.`
    );
  }
  if (totalSamples === 0) {
    throw new ComtradeParseError(
      `Berkas .DAT terlalu kecil untuk format ${format} (${bytesPerSample} byte per sampel). Cek apakah .CFG cocok dengan .DAT.`
    );
  }
  if (expectedSamples > 0 && expectedSamples < totalSamples) totalSamples = expectedSamples;
  checkCellBudget(totalSamples, numA + numD);

  const aData = analog.map(() => new Array<number>(totalSamples));
  const dData = digital.map(() => new Array<number>(totalSamples));
  const lastValid = new Array(numA).fill(0);

  let offset = 0;
  for (let s = 0; s < totalSamples; s++) {
    offset += 4; // nomor sampel (uint32)
    rawTimes.push(view.getUint32(offset, true));
    offset += 4;

    for (let i = 0; i < numA; i++) {
      let raw: number;
      let missing: boolean;
      if (format === "BINARY") {
        raw = view.getInt16(offset, true);
        missing = raw === -32768;
      } else if (format === "BINARY32") {
        raw = view.getInt32(offset, true);
        missing = raw === -2147483648;
      } else {
        raw = view.getFloat32(offset, true);
        missing = !Number.isFinite(raw);
      }
      offset += analogBytes;
      if (missing) {
        aData[i][s] = lastValid[i];
      } else {
        const scaled = raw * analog[i].a + analog[i].b;
        lastValid[i] = scaled;
        aData[i][s] = scaled;
      }
    }

    for (let w = 0; w < numDigitalWords; w++) {
      const word = view.getUint16(offset, true);
      offset += 2;
      for (let bit = 0; bit < 16; bit++) {
        const dIdx = w * 16 + bit;
        if (dIdx < numD) dData[dIdx][s] = (word >> bit) & 1;
      }
    }
  }

  analog.forEach((ch, i) => (ch.data = aData[i]));
  digital.forEach((ch, i) => (ch.data = dData[i]));
}

type Quantity = "voltage" | "current" | null;
type Phase = "A" | "B" | "C" | "N" | null;

/** Satuan menentukan besaran lebih dulu; nama kanal hanya dipakai jika satuan kosong/aneh. */
function classifyChannel(ch: AnalogChannel): { quantity: Quantity; scale: number } {
  const unit = ch.unit.trim().toUpperCase();
  if (unit === "A") return { quantity: "current", scale: 1 };
  if (unit === "KA") return { quantity: "current", scale: 1000 };
  if (unit === "V") return { quantity: "voltage", scale: 1 };
  if (unit === "KV") return { quantity: "voltage", scale: 1000 };

  const name = ch.name.trim().toLowerCase();
  if (/^i/.test(name) || /(cur|amp|arus)/.test(name)) return { quantity: "current", scale: 1 };
  if (/^[vu]/.test(name) || /(volt|teg)/.test(name)) return { quantity: "voltage", scale: 1 };
  return { quantity: null, scale: 1 };
}

function matchPhase(ch: AnalogChannel): Phase {
  const p = ch.phase.trim().toUpperCase();
  if (["A", "R", "1", "L1"].includes(p)) return "A";
  if (["B", "S", "2", "L2"].includes(p)) return "B";
  if (["C", "T", "3", "L3"].includes(p)) return "C";
  if (["N", "G", "0", "4", "E", "RES"].includes(p)) return "N";

  // Tanpa kolom fasa: lihat akhiran nama, mis. "IA", "VL1", "UR", "IN".
  const n = ch.name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/(l1|l2|l3)$/.test(n)) return (["A", "B", "C"] as const)[Number(n.slice(-1)) - 1];
  if (/(n|g|e|0|res|neutral)$/.test(n)) return "N";
  if (/(a|r|1)$/.test(n)) return "A";
  if (/(b|s|2)$/.test(n)) return "B";
  if (/(c|t|3)$/.test(n)) return "C";
  return null;
}

function mapStandardChannels(analog: AnalogChannel[], digital: DigitalChannel[], n: number) {
  const zeros = () => new Array<number>(n).fill(0);
  const slots: Record<"voltage" | "current", Record<"A" | "B" | "C" | "N", number[] | null>> = {
    voltage: { A: null, B: null, C: null, N: null },
    current: { A: null, B: null, C: null, N: null },
  };
  const unplaced: Record<"voltage" | "current", number[][]> = { voltage: [], current: [] };

  for (const ch of analog) {
    const { quantity, scale } = classifyChannel(ch);
    if (!quantity) continue;
    const data = scale === 1 ? (ch.data as number[]) : (ch.data as number[]).map((v) => v * scale);
    const phase = matchPhase(ch);
    if (phase && !slots[quantity][phase]) slots[quantity][phase] = data;
    else unplaced[quantity].push(data);
  }

  // Kanal tanpa fasa yang jelas mengisi slot A/B/C yang masih kosong, sesuai urutan di .CFG.
  for (const q of ["voltage", "current"] as const) {
    for (const ph of ["A", "B", "C"] as const) {
      if (!slots[q][ph] && unplaced[q].length > 0) slots[q][ph] = unplaced[q].shift()!;
    }
  }

  const vA = slots.voltage.A ?? zeros();
  const vB = slots.voltage.B ?? zeros();
  const vC = slots.voltage.C ?? zeros();
  const iA = slots.current.A ?? zeros();
  const iB = slots.current.B ?? zeros();
  const iC = slots.current.C ?? zeros();

  // Tanpa kanal netral: hitung residual 3I0 = Ia + Ib + Ic (dan 3V0).
  const iN = slots.current.N ?? iA.map((v, k) => v + iB[k] + iC[k]);
  const vN = slots.voltage.N ?? vA.map((v, k) => v + vB[k] + vC[k]);

  let trip = zeros();
  let breaker52a = zeros();
  let tripFound = false;
  let cbFound = false;
  for (const ch of digital) {
    const name = ch.name.toLowerCase();
    if (!tripFound && /(trip|trp|operat)/.test(name)) {
      trip = ch.data as number[];
      tripFound = true;
    } else if (!cbFound && /(52|cb|breaker|pmt)/.test(name)) {
      breaker52a = ch.data as number[];
      cbFound = true;
    }
  }

  return { vA, vB, vC, vN, iA, iB, iC, iN, trip, breaker52a };
}
