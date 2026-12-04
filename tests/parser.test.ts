/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "fs";
import { ComtradeParseError, parseComtrade, PARSER_LIMITS } from "../lib/comtrade/parser";
import { generateSyntheticComtrade, SYNTHETIC_FAULTS } from "../lib/comtrade/samples";
import { extractProtectionFeatures, segmentEvent } from "../lib/features/extractor";
import { diagnoseDisturbance } from "../lib/ai/classifier";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("parseComtrade: berkas valid", () => {
  test("ASCII sebagai ArrayBuffer tetap diparse sebagai ASCII (bukan biner)", () => {
    const { cfg, dat } = generateSyntheticComtrade("AG", "ASCII");
    const rec = parseComtrade(cfg, enc(dat as string));
    expect(rec.totalSamples).toBe(1000);
    expect(rec.samplingRate).toBe(4000);
    expect(rec.timeMs[1]).toBeCloseTo(0.25, 6);
    expect(Math.max(...rec.iA.map(Math.abs))).toBeGreaterThan(600);
    expect(rec.trip.some((v) => v === 1)).toBe(true);
    expect(rec.warnings).toEqual([]);
  });

  test("BINARY dan ASCII menghasilkan gelombang yang sama (dalam resolusi kuantisasi)", () => {
    const a = parseComtrade(generateSyntheticComtrade("BC", "ASCII").cfg, generateSyntheticComtrade("BC", "ASCII").dat);
    const bin = generateSyntheticComtrade("BC", "BINARY");
    const b = parseComtrade(bin.cfg, bin.dat);
    expect(b.totalSamples).toBe(a.totalSamples);
    for (let i = 0; i < a.totalSamples; i += 37) {
      expect(Math.abs(b.iB[i] - a.iB[i])).toBeLessThan(0.05);
      expect(Math.abs(b.vA[i] - a.vA[i])).toBeLessThan(1);
    }
    expect(b.breaker52a[0]).toBe(1);
    expect(b.breaker52a[b.totalSamples - 1]).toBe(0);
  });

  test("timestamp 0xFFFFFFFF dihitung ulang dari sampling rate", () => {
    const bin = generateSyntheticComtrade("Normal", "BINARY");
    const view = new DataView(bin.dat as ArrayBuffer);
    for (let s = 0; s < 1000; s++) view.setUint32(s * 22 + 4, 0xffffffff, true);
    const rec = parseComtrade(bin.cfg, bin.dat);
    expect(rec.timeMs[4]).toBeCloseTo(1, 6);
  });

  test("satuan kV/kA dinormalisasi ke V/A", () => {
    const cfg = ["S,R,1999", "2,2A,0D", "1,UL1,,,kV,1,0,0,-1,1,1,1,P", "2,IL1,,,kA,1,0,0,-1,1,1,1,P", "50", "1", "1000,2", "x", "x", "ASCII", "1"].join("\n");
    const rec = parseComtrade(cfg, "1,0,10,0.5\n2,1000,11,0.6\n");
    expect(rec.vA[0]).toBe(10000);
    expect(rec.iA[1]).toBeCloseTo(600, 6);
  });
});

describe("parseComtrade: berkas rusak", () => {
  const { cfg, dat } = generateSyntheticComtrade("AG", "ASCII");

  test("CFG terpotong memberi ComtradeParseError yang jelas", () => {
    const truncated = cfg.split("\r\n").slice(0, 5).join("\n");
    expect(() => parseComtrade(truncated, dat)).toThrow(ComtradeParseError);
    expect(() => parseComtrade(truncated, dat)).toThrow(/terpotong/);
  });

  test("jumlah kanal tidak valid", () => {
    expect(() => parseComtrade(cfg.replace("8,6A,2D", "8,XA,2D"), dat)).toThrow(ComtradeParseError);
  });

  test("format data tidak dikenal", () => {
    expect(() => parseComtrade(cfg.replace("ASCII", "EBCDIC"), dat)).toThrow(/tidak dikenali/);
  });

  test("CFG dan DAT tertukar", () => {
    const bin = generateSyntheticComtrade("AG", "BINARY");
    const asText = new TextDecoder().decode(bin.dat as ArrayBuffer);
    expect(() => parseComtrade(asText, cfg)).toThrow(ComtradeParseError);
  });

  test("DAT biner terlalu kecil", () => {
    const bin = generateSyntheticComtrade("AG", "BINARY");
    expect(() => parseComtrade(bin.cfg, new ArrayBuffer(10))).toThrow(/terlalu kecil/);
  });

  test("baris DAT rusak dilewati dengan peringatan, nilai hilang tidak jadi lonjakan", () => {
    const lines = (dat as string).trim().split("\r\n");
    lines[10] = "garbage";
    lines[11] = lines[11].replace(/^(\d+,\d+,)[^,]+/, "$199999");
    const rec = parseComtrade(cfg, lines.join("\n"));
    expect(rec.totalSamples).toBe(999);
    expect(rec.warnings?.some((w) => w.includes("dilewati"))).toBe(true);
    expect(Math.abs(rec.iA[10])).toBeLessThan(200);
  });

  test("rekaman melebihi batas sampel ditolak sebelum dialokasikan", () => {
    const huge = cfg.replace(/4000,1000/, `4000,${PARSER_LIMITS.maxSamples + 1}`);
    expect(() => parseComtrade(huge, dat)).toThrow(/terlalu panjang/);
  });
});

describe("analisis end-to-end pada rekaman sintetis", () => {
  const expected: Record<string, string> = { AG: "AG", BC: "BC", ABC: "ABC", Normal: "Normal" };
  for (const fault of SYNTHETIC_FAULTS) {
    test(`gangguan ${fault} terklasifikasi sebagai ${expected[fault]}`, () => {
      const { cfg, dat } = generateSyntheticComtrade(fault, "ASCII");
      const rec = parseComtrade(cfg, dat);
      const seg = segmentEvent(rec);
      const verdict = diagnoseDisturbance(extractProtectionFeatures(rec, seg));
      expect(verdict.predictedClass).toBe(expected[fault]);
      expect(seg.hasFault).toBe(fault !== "Normal");
    });
  }

  test("ekstraksi fitur tidak stack overflow pada rekaman 600 ribu sampel", () => {
    const n = 600_000;
    const sine = Array.from({ length: n }, (_, i) => 100 * Math.sin((2 * Math.PI * 50 * i) / 10000));
    const { cfg, dat } = generateSyntheticComtrade("Normal", "ASCII");
    const rec = parseComtrade(cfg, dat);
    const big = { ...rec, totalSamples: n, timeMs: sine.map((_, i) => i / 10), samplingRate: 10000, iA: sine, iB: sine, iC: sine, iN: sine, vA: sine, vB: sine, vC: sine, vN: sine, trip: new Array(n).fill(0) };
    expect(() => extractProtectionFeatures(big, { hasFault: true, tStartMs: 0, tClearedMs: 59999, durationMs: 59999, inFaultIndices: [0, n - 1] })).not.toThrow();
  });
});

describe("berkas contoh di public/samples", () => {
  const read = (name: string) => readFileSync(`${import.meta.dir}/../public/samples/${name}`);
  const cases = [
    ["synthetic-ag-ascii", "AG"],
    ["synthetic-bc-binary", "BC"],
    ["synthetic-abc-ascii", "ABC"],
    ["synthetic-normal-ascii", "Normal"],
  ] as const;
  for (const [base, expectedClass] of cases) {
    test(`${base} terbaca dan terklasifikasi ${expectedClass}`, () => {
      const cfg = read(`${base}.cfg`).toString("utf8");
      const datBuf = read(`${base}.dat`);
      const dat = datBuf.buffer.slice(datBuf.byteOffset, datBuf.byteOffset + datBuf.byteLength) as ArrayBuffer;
      const rec = parseComtrade(cfg, dat);
      const verdict = diagnoseDisturbance(extractProtectionFeatures(rec, segmentEvent(rec)));
      expect(verdict.predictedClass).toBe(expectedClass);
    });
  }
});

describe("segmentasi waktu gangguan", () => {
  // Model sintetis: gangguan mulai 80 ms, PMT membuka 160 ms.
  for (const fault of ["AG", "BC", "ABC"] as const) {
    test(`${fault}: onset dan clear dalam ±3 ms dari model`, () => {
      const { cfg, dat } = generateSyntheticComtrade(fault, "ASCII");
      const seg = segmentEvent(parseComtrade(cfg, dat));
      expect(seg.hasFault).toBe(true);
      expect(Math.abs(seg.tStartMs - 80)).toBeLessThanOrEqual(3);
      expect(Math.abs(seg.tClearedMs - 160)).toBeLessThanOrEqual(3);
    });
  }
});
