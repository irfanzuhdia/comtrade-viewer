"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, ExternalLink, Loader2, Save, X } from "lucide-react";
import Navbar from "@/components/Navbar";
import Dropzone from "@/components/Dropzone";
import AnalysisView from "@/components/AnalysisView";
import { loadComtradeFiles, ParsedComtradeItem } from "@/lib/client/loadFiles";
import { analyzeRecord, compactWaveform } from "@/lib/client/analyze";
import { fetchSampleFiles, SAMPLE_FILES, SampleFile } from "@/lib/client/samples";
import { SessionUser, useGoogleSignIn } from "@/lib/client/useGoogleSignIn";

interface SavedInfo {
  id: string;
  shareUrl: string;
}

export default function HomePage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [items, setItems] = useState<ParsedComtradeItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [sampleLoading, setSampleLoading] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedInfo | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { signIn, isSigningIn, signInError, isConfigured } = useGoogleSignIn(setUser);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((j) => setUser(j.user ?? null))
      .catch(() => setUser(null));
  }, []);

  const active = items[activeIndex] ?? null;
  const analysis = useMemo(() => (active ? analyzeRecord(active.record) : null), [active]);

  const showItems = (next: ParsedComtradeItem[]) => {
    setItems(next);
    setActiveIndex(0);
    setSaved(null);
    setSaveError(null);
  };

  const loadSample = async (sample: SampleFile) => {
    setSampleError(null);
    setSampleLoading(sample.base);
    try {
      showItems(await loadComtradeFiles(await fetchSampleFiles(sample)));
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : "Gagal memuat contoh.");
    } finally {
      setSampleLoading(null);
    }
  };

  const handleSave = async () => {
    if (!active || !analysis) return;
    setSaving(true);
    setSaveError(null);
    const { record } = active;
    const { segmentation, features, diagnosis } = analysis;
    try {
      const res = await fetch("/api/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          station_name: record.stationName,
          device_id: record.deviceId,
          fault_type: diagnosis.predictedClass,
          confidence: diagnosis.confidence,
          fault_inception_ms: segmentation.tStartMs,
          fault_duration_ms: segmentation.durationMs,
          clearing_time_ms: segmentation.tClearedMs,
          sampling_rate: record.samplingRate,
          v_sag_min: features.vSagMin,
          i_peak_max: features.iPkMax,
          features,
          diagnosis,
          waveform_data: compactWaveform(
            record,
            segmentation.hasFault ? segmentation.inFaultIndices : undefined
          ),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.id) throw new Error(json.error || "Rekaman gagal disimpan.");
      setSaved({ id: json.id, shareUrl: json.shareUrl });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Rekaman gagal disimpan.");
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async () => {
    if (!saved) return;
    await navigator.clipboard.writeText(`${window.location.origin}${saved.shareUrl}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        {!active && (
          <section className="grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-start">
            <div className="space-y-5 pt-2">
              <p className="eyebrow">IEEE C37.111 · COMTRADE</p>
              <h1 className="text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                Baca rekaman gangguan relay tanpa membuka software vendor.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-300">
                Unggah berkas dari relay atau DFR, lalu lihat osilogram tegangan dan arus, kapan gangguan mulai
                dan clear, komponen simetris, serta dugaan jenis gangguannya.
              </p>
              <p className="max-w-xl border-l-2 border-slate-700 pl-3 text-sm leading-relaxed text-slate-400">
                Berkas dibaca di browser Anda. Tidak ada data yang dikirim ke server kecuali Anda menekan{" "}
                <span className="text-slate-200">Simpan & buat tautan</span>.
              </p>
            </div>

            <div className="panel space-y-5 p-4 sm:p-5">
              <Dropzone onRecordsLoaded={showItems} />

              <div>
                <h2 className="text-sm font-semibold text-white">Belum punya berkas? Coba rekaman sintetis</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Gelombang hasil model penyulang 20 kV, bukan rekaman gardu nyata.
                </p>
                <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {SAMPLE_FILES.map((s) => (
                    <li key={s.base} className="flex items-stretch overflow-hidden rounded-lg border border-slate-800">
                      <button
                        type="button"
                        onClick={() => loadSample(s)}
                        disabled={sampleLoading !== null}
                        className="flex flex-1 items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-800 disabled:opacity-60"
                      >
                        <span className="w-14 font-mono text-sm font-semibold text-blue-300">{s.code}</span>
                        <span className="min-w-0">
                          <span className="block text-sm text-slate-100">{s.label}</span>
                          <span className="block font-mono text-[11px] text-slate-500">{s.format}</span>
                        </span>
                        {sampleLoading === s.base && (
                          <Loader2 className="ml-auto h-4 w-4 animate-spin text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                      <a
                        href={`/samples/${s.base}.cfg`}
                        download
                        className="flex items-center border-l border-slate-800 px-3 text-slate-500 transition-colors hover:bg-slate-800 hover:text-slate-200"
                        aria-label={`Unduh ${s.base}.cfg (pasangan .dat ada di folder yang sama)`}
                        title="Unduh .cfg"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
                {sampleError && <p className="mt-2 text-sm text-red-300">{sampleError}</p>}
              </div>
            </div>
          </section>
        )}

        {items.length > 1 && (
          <nav aria-label="Rekaman dalam berkas" className="flex flex-wrap gap-2">
            {items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={idx === activeIndex}
                onClick={() => {
                  setActiveIndex(idx);
                  setSaved(null);
                  setSaveError(null);
                }}
                className={`max-w-xs truncate rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                  idx === activeIndex
                    ? "border-slate-500 bg-slate-800 text-white"
                    : "border-slate-800 text-slate-400 hover:bg-slate-900 hover:text-white"
                }`}
              >
                {item.name}
              </button>
            ))}
          </nav>
        )}

        {active && analysis && (
          <AnalysisView
            record={active.record}
            {...analysis}
            subtitle={<p className="mt-1 truncate font-mono text-[11px] text-slate-500">{active.name}</p>}
            actions={
              <>
                {saved ? (
                  <>
                    <Link href={saved.shareUrl} className="btn-primary">
                      Buka tautan <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <button type="button" onClick={copyLink} className="btn-secondary">
                      {copied ? (
                        <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      )}
                      {copied ? "Tersalin" : "Salin tautan"}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={handleSave} disabled={saving} className="btn-primary">
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4" aria-hidden="true" />
                    )}
                    {saving ? "Menyimpan…" : "Simpan & buat tautan"}
                  </button>
                )}
                <button type="button" onClick={() => showItems([])} className="btn-ghost">
                  <X className="h-4 w-4" aria-hidden="true" /> Ganti berkas
                </button>
              </>
            }
          />
        )}

        {active && (
          <div aria-live="polite" className="space-y-2">
            {saveError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-200">{saveError}</p>
            )}
            {saved && (
              <p className="text-sm text-slate-300">
                Tersimpan sebagai <code className="font-mono text-slate-100">{saved.id}</code>. Siapa pun yang
                punya tautannya bisa melihat analisis ini.
              </p>
            )}
            {!user && !saved && (
              <p className="text-sm text-slate-400">
                Menyimpan tanpa masuk tetap menghasilkan tautan, tapi rekaman tidak muncul di riwayat Anda.{" "}
                {isConfigured && (
                  <button
                    type="button"
                    onClick={signIn}
                    disabled={isSigningIn}
                    className="font-medium text-blue-300 underline underline-offset-2 hover:text-blue-200"
                  >
                    {isSigningIn ? "Menghubungkan…" : "Masuk dengan Google"}
                  </button>
                )}
              </p>
            )}
            {signInError && <p className="text-sm text-red-300">{signInError}</p>}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-800 py-6 text-center text-xs text-slate-500">
        Klasifikasi berbasis aturan untuk membantu analisis awal. Keputusan operasi tetap di tangan engineer proteksi.
      </footer>
    </div>
  );
}
