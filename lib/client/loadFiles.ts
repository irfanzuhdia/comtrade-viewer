import JSZip from "jszip";
import { ComtradeParseError, parseComtrade } from "../comtrade/parser";
import { ComtradeRecord } from "../comtrade/types";

/** Batas di sisi browser: semua parsing terjadi di perangkat pengguna. */
export const UPLOAD_LIMITS = {
  maxFileBytes: 50 * 1024 * 1024,
  maxZipBytes: 50 * 1024 * 1024,
  /** total ukuran setelah ekstraksi, penjaga zip bomb */
  maxUnzippedBytes: 200 * 1024 * 1024,
  maxZipEntries: 500,
  maxRecords: 20,
} as const;

export interface ParsedComtradeItem {
  id: string;
  name: string;
  record: ComtradeRecord;
}

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UploadError";
  }
}

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

const baseName = (filename: string) => {
  const name = filename.replace(/\\/g, "/").split("/").pop() || filename;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

const extension = (filename: string) => {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
};

interface Pair {
  label: string;
  cfg: () => Promise<string>;
  dat: () => Promise<ArrayBuffer>;
}

function parsePair(pair: Pair, cfgText: string, dat: ArrayBuffer): ParsedComtradeItem {
  try {
    return { id: crypto.randomUUID(), name: pair.label, record: parseComtrade(cfgText, dat) };
  } catch (err) {
    if (err instanceof ComtradeParseError) throw new UploadError(`${pair.label}: ${err.message}`);
    throw new UploadError(`${pair.label}: berkas tidak bisa dibaca sebagai COMTRADE.`);
  }
}

function pairUp<T>(cfgs: Map<string, T>, dats: Map<string, T>): [T, T][] {
  const pairs: [T, T][] = [];
  for (const [base, cfg] of cfgs) {
    const dat = dats.get(base);
    if (dat) pairs.push([cfg, dat]);
  }
  // Satu .cfg + satu .dat dengan nama berbeda tetap dipasangkan.
  if (pairs.length === 0 && cfgs.size === 1 && dats.size === 1) {
    pairs.push([[...cfgs.values()][0], [...dats.values()][0]]);
  }
  return pairs;
}

async function pairsFromZip(zipFile: File): Promise<Pair[]> {
  if (zipFile.size > UPLOAD_LIMITS.maxZipBytes) {
    throw new UploadError(`${zipFile.name} terlalu besar (maks ${mb(UPLOAD_LIMITS.maxZipBytes)}).`);
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipFile);
  } catch {
    throw new UploadError(`${zipFile.name} bukan arsip ZIP yang valid.`);
  }

  const entries = Object.values(zip.files).filter((f) => {
    const name = f.name.split("/").pop() ?? "";
    return !f.dir && !f.name.startsWith("__MACOSX") && !name.startsWith(".");
  });
  if (entries.length > UPLOAD_LIMITS.maxZipEntries) {
    throw new UploadError(`${zipFile.name} berisi terlalu banyak berkas (${entries.length}).`);
  }

  // Ukuran asli dibaca dari central directory sebelum ekstraksi (field internal JSZip).
  const declared = entries.reduce(
    (sum, f) => sum + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0
  );
  if (declared > UPLOAD_LIMITS.maxUnzippedBytes) {
    throw new UploadError(
      `${zipFile.name} membesar menjadi ${mb(declared)} setelah diekstrak (maks ${mb(UPLOAD_LIMITS.maxUnzippedBytes)}).`
    );
  }

  const cfgs = new Map<string, JSZip.JSZipObject>();
  const dats = new Map<string, JSZip.JSZipObject>();
  for (const entry of entries) {
    const ext = extension(entry.name);
    if (ext === "cfg") cfgs.set(baseName(entry.name).toLowerCase(), entry);
    if (ext === "dat") dats.set(baseName(entry.name).toLowerCase(), entry);
  }

  const pairs = pairUp(cfgs, dats);
  if (pairs.length === 0) {
    throw new UploadError(`${zipFile.name} tidak berisi pasangan .cfg dan .dat.`);
  }
  return pairs.map(([cfg, dat]) => ({
    label: `${zipFile.name} › ${baseName(cfg.name)}`,
    cfg: () => cfg.async("string"),
    dat: () => dat.async("arraybuffer"),
  }));
}

/**
 * Ubah daftar berkas (zip, atau pasangan .cfg/.dat) menjadi rekaman COMTRADE.
 * Melempar UploadError dengan pesan siap tampil.
 */
export async function loadComtradeFiles(fileList: Iterable<File>): Promise<ParsedComtradeItem[]> {
  const files = Array.from(fileList);
  if (files.length === 0) return [];

  for (const f of files) {
    if (f.size > UPLOAD_LIMITS.maxFileBytes) {
      throw new UploadError(`${f.name} terlalu besar (${mb(f.size)}, maks ${mb(UPLOAD_LIMITS.maxFileBytes)}).`);
    }
  }

  const zips = files.filter((f) => extension(f.name) === "zip");
  const loose = files.filter((f) => extension(f.name) !== "zip");
  const unknown = loose.filter((f) => !["cfg", "dat"].includes(extension(f.name)));
  if (unknown.length > 0 && zips.length === 0 && unknown.length === loose.length) {
    throw new UploadError(`Format tidak dikenali: ${unknown.map((f) => f.name).join(", ")}. Gunakan .cfg + .dat atau .zip.`);
  }

  const pairs: Pair[] = [];
  for (const z of zips) pairs.push(...(await pairsFromZip(z)));

  const cfgs = new Map<string, File>();
  const dats = new Map<string, File>();
  for (const f of loose) {
    if (extension(f.name) === "cfg") cfgs.set(baseName(f.name).toLowerCase(), f);
    if (extension(f.name) === "dat") dats.set(baseName(f.name).toLowerCase(), f);
  }
  const loosePairs = pairUp(cfgs, dats);
  if (loosePairs.length === 0 && (cfgs.size > 0 || dats.size > 0)) {
    if (dats.size === 0) throw new UploadError("Berkas .dat belum ikut dipilih. Pilih .cfg dan .dat bersamaan.");
    if (cfgs.size === 0) throw new UploadError("Berkas .cfg belum ikut dipilih. Pilih .cfg dan .dat bersamaan.");
    throw new UploadError("Nama dasar .cfg dan .dat harus sama, mis. gangguan01.cfg dan gangguan01.dat.");
  }
  for (const [cfg, dat] of loosePairs) {
    pairs.push({ label: cfg.name, cfg: () => cfg.text(), dat: () => dat.arrayBuffer() });
  }

  if (pairs.length > UPLOAD_LIMITS.maxRecords) {
    throw new UploadError(`Terlalu banyak rekaman sekaligus (${pairs.length}, maks ${UPLOAD_LIMITS.maxRecords}).`);
  }

  const items: ParsedComtradeItem[] = [];
  for (const pair of pairs) {
    const [cfgText, dat] = await Promise.all([pair.cfg(), pair.dat()]);
    items.push(parsePair(pair, cfgText, dat));
  }
  return items;
}
