import { ComtradeRecord } from "./types";
import { parseComtrade } from "./parser";

/**
 * Generator rekaman COMTRADE SINTETIS.
 *
 * Semua gelombang dihitung dari model sinus sederhana (penyulang 20 kV, 50 Hz) plus offset DC
 * yang meluruh saat gangguan. Tidak ada data dari gardu nyata. Noise memakai PRNG ber-seed
 * agar berkas contoh di repo bisa dibuat ulang byte demi byte.
 */

export type SyntheticFault = "AG" | "BC" | "ABC" | "Normal";
export const SYNTHETIC_FAULTS: SyntheticFault[] = ["AG", "BC", "ABC", "Normal"];

export interface SyntheticComtrade {
  cfg: string;
  /** string untuk ASCII, ArrayBuffer untuk BINARY */
  dat: string | ArrayBuffer;
}

const FS = 4000; // Hz
const F0 = 50; // Hz
const DURATION_S = 0.25;
const FAULT_START_S = 0.08;
const FAULT_END_S = 0.16;
const TRIP_DELAY_S = 0.025;
const V_PEAK = (20000 / Math.sqrt(3)) * Math.SQRT2; // fasa-netral, puncak
const I_PEAK = 100;

/** mulberry32: PRNG kecil dan deterministik. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sample {
  ia: number;
  ib: number;
  ic: number;
  va: number;
  vb: number;
  vc: number;
  trip: number;
  cb: number;
}

function synthesize(fault: SyntheticFault, seed: number): Sample[] {
  const rand = prng(seed);
  const n = Math.floor(FS * DURATION_S);
  const w = 2 * Math.PI * F0;
  const out: Sample[] = [];

  for (let s = 0; s < n; s++) {
    const t = s / FS;
    const thA = w * t;
    const thB = thA - (2 * Math.PI) / 3;
    const thC = thA + (2 * Math.PI) / 3;

    let ia = I_PEAK * Math.sin(thA - 0.3);
    let ib = I_PEAK * Math.sin(thB - 0.3);
    let ic = I_PEAK * Math.sin(thC - 0.3);
    let va = V_PEAK * Math.sin(thA);
    let vb = V_PEAK * Math.sin(thB);
    let vc = V_PEAK * Math.sin(thC);
    let trip = 0;
    let cb = 1;

    if (fault !== "Normal") {
      const inFault = t >= FAULT_START_S && t < FAULT_END_S;
      const post = t >= FAULT_END_S;
      const dc = Math.exp(-Math.max(0, t - FAULT_START_S) / 0.03);
      const amp = I_PEAK * 6.5;
      if (t >= FAULT_START_S + TRIP_DELAY_S) trip = 1;
      if (post) cb = 0;

      if (inFault) {
        if (fault === "AG") {
          ia = amp * Math.sin(thA - 1.2) + amp * 0.7 * dc;
          va *= 0.25;
        } else if (fault === "BC") {
          const d = amp * Math.sin(thA - Math.PI / 2 - 1.2) + amp * 0.5 * dc;
          // Arus beban tetap mengalir; gangguan fasa-fasa tidak menambah arus residual.
          ib += d;
          ic -= d;
          const vbc = (vb + vc) * 0.5;
          vb = vbc + (vb - vbc) * 0.2;
          vc = vbc + (vc - vbc) * 0.2;
        } else {
          ia = amp * Math.sin(thA - 1.2) + amp * 0.5 * dc;
          ib = amp * Math.sin(thB - 1.2) - amp * 0.25 * dc;
          ic = amp * Math.sin(thC - 1.2) - amp * 0.25 * dc;
          va *= 0.15;
          vb *= 0.15;
          vc *= 0.15;
        }
      }
      if (post) {
        // PMT terbuka: arus tinggal sisa kecil, tegangan bus kembali normal.
        ia = 2 * Math.sin(thA);
        ib = 2 * Math.sin(thB);
        ic = 2 * Math.sin(thC);
      }
    }

    const noise = () => (rand() - 0.5) * 1.5;
    out.push({ ia: ia + noise(), ib: ib + noise(), ic: ic + noise(), va, vb, vc, trip, cb });
  }
  return out;
}

const STATION = "SYNTHETIC_FEEDER";
const DEVICE = "DEMO_RELAY";

/** Skala BINARY: nilai = raw * a, raw int16. */
const BIN_SCALE = { current: 0.05, voltage: 1.0 };

function buildCfg(fault: SyntheticFault, n: number, format: "ASCII" | "BINARY"): string {
  const ai = format === "BINARY" ? BIN_SCALE.current : 1;
  const av = format === "BINARY" ? BIN_SCALE.voltage : 1;
  const lines = [
    `${STATION}_${fault},${DEVICE},1999`,
    "8,6A,2D",
    `1,IA,A,FEEDER,A,${ai},0,0,-32767,32767,600,5,P`,
    `2,IB,B,FEEDER,A,${ai},0,0,-32767,32767,600,5,P`,
    `3,IC,C,FEEDER,A,${ai},0,0,-32767,32767,600,5,P`,
    `4,VA,A,BUS,V,${av},0,0,-32767,32767,20000,100,P`,
    `5,VB,B,BUS,V,${av},0,0,-32767,32767,20000,100,P`,
    `6,VC,C,BUS,V,${av},0,0,-32767,32767,20000,100,P`,
    "1,TRIP,,RELAY,0",
    "2,52A,,BREAKER,1",
    `${F0}`,
    "1",
    `${FS},${n}`,
    "01/01/2026,00:00:00.000000",
    "01/01/2026,00:00:00.080000",
    format,
    "1",
  ];
  return lines.join("\r\n") + "\r\n";
}

export function generateSyntheticComtrade(
  fault: SyntheticFault,
  format: "ASCII" | "BINARY" = "ASCII",
  seed = 20260101
): SyntheticComtrade {
  const samples = synthesize(fault, seed);
  const n = samples.length;
  const cfg = buildCfg(fault, n, format);

  if (format === "ASCII") {
    const rows = samples.map((p, s) => {
      const tUs = Math.round((s / FS) * 1e6);
      return [
        s + 1,
        tUs,
        p.ia.toFixed(2),
        p.ib.toFixed(2),
        p.ic.toFixed(2),
        p.va.toFixed(1),
        p.vb.toFixed(1),
        p.vc.toFixed(1),
        p.trip,
        p.cb,
      ].join(",");
    });
    return { cfg, dat: rows.join("\r\n") + "\r\n" };
  }

  const bytesPerSample = 8 + 6 * 2 + 2;
  const buf = new ArrayBuffer(n * bytesPerSample);
  const view = new DataView(buf);
  const toI16 = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v)));
  samples.forEach((p, s) => {
    let o = s * bytesPerSample;
    view.setUint32(o, s + 1, true);
    view.setUint32(o + 4, Math.round((s / FS) * 1e6), true);
    o += 8;
    for (const v of [p.ia, p.ib, p.ic]) {
      view.setInt16(o, toI16(v / BIN_SCALE.current), true);
      o += 2;
    }
    for (const v of [p.va, p.vb, p.vc]) {
      view.setInt16(o, toI16(v / BIN_SCALE.voltage), true);
      o += 2;
    }
    view.setUint16(o, (p.trip & 1) | ((p.cb & 1) << 1), true);
  });
  return { cfg, dat: buf };
}

/** Rekaman demo siap pakai (dipakai halaman /record/demo-*). */
export function generateDemoRecord(fault: SyntheticFault = "AG"): ComtradeRecord {
  const { cfg, dat } = generateSyntheticComtrade(fault, "ASCII");
  return parseComtrade(cfg, dat);
}
