/** Berkas contoh SINTETIS di /public/samples (dibuat oleh scripts/generate-samples.ts). */
export const SAMPLE_FILES = [
  { base: "synthetic-ag-ascii", label: "Fasa A ke tanah", code: "AG", format: "ASCII" },
  { base: "synthetic-bc-binary", label: "Fasa B ke C", code: "BC", format: "BINARY" },
  { base: "synthetic-abc-ascii", label: "Tiga fasa", code: "ABC", format: "ASCII" },
  { base: "synthetic-normal-ascii", label: "Kondisi normal", code: "Normal", format: "ASCII" },
] as const;

export type SampleFile = (typeof SAMPLE_FILES)[number];

export async function fetchSampleFiles(sample: SampleFile): Promise<File[]> {
  const get = async (ext: string) => {
    const res = await fetch(`/samples/${sample.base}.${ext}`);
    if (!res.ok) throw new Error(`Berkas contoh ${sample.base}.${ext} tidak ditemukan.`);
    return new File([await res.blob()], `${sample.base}.${ext}`);
  };
  return Promise.all([get("cfg"), get("dat")]);
}
