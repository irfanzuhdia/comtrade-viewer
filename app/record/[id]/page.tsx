"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Loader2, Share2 } from "lucide-react";
import Navbar from "@/components/Navbar";
import AnalysisView from "@/components/AnalysisView";
import { generateDemoRecord, SYNTHETIC_FAULTS, SyntheticFault } from "@/lib/comtrade/samples";
import { analyzeRecord } from "@/lib/client/analyze";
import { segmentEvent } from "@/lib/features/extractor";
import {
  ComtradeRecord,
  EventSegmentation,
  SavedDisturbanceRecord,
  reconstructRecordFromSaved,
} from "@/lib/comtrade/types";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; saved: Omit<SavedDisturbanceRecord, "waveform_data">; record: ComtradeRecord; demo: boolean };

/** Segmentasi untuk rekaman tersimpan: pakai indeks yang ikut disimpan, atau hitung ulang. */
function savedSegmentation(saved: SavedDisturbanceRecord, record: ComtradeRecord): EventSegmentation {
  const idx = saved.waveform_data?.inFaultIndices;
  if (saved.diagnosis?.isFault && idx && idx[0] < idx[1]) {
    return {
      hasFault: true,
      tStartMs: saved.fault_inception_ms,
      tClearedMs: saved.clearing_time_ms,
      durationMs: saved.fault_duration_ms,
      inFaultIndices: idx,
    };
  }
  return segmentEvent(record);
}

export default function RecordDetailPage() {
  const params = useParams();
  const id = Array.isArray(params?.id) ? params.id[0] : (params?.id as string);
  const [fetched, setFetched] = useState<{ id: string; state: State } | null>(null);
  const [copied, setCopied] = useState(false);

  // Demo dihitung di browser dan tidak pernah menyentuh basis data.
  const demoState = useMemo<State | null>(() => {
    if (!id?.startsWith("demo-")) return null;
    const type = id.slice(5) as SyntheticFault;
    const record = generateDemoRecord(SYNTHETIC_FAULTS.includes(type) ? type : "AG");
    const a = analyzeRecord(record);
    return {
      status: "ready",
      demo: true,
      record,
      saved: {
        id,
        station_name: record.stationName,
        device_id: record.deviceId,
        fault_type: a.diagnosis.predictedClass,
        confidence: a.diagnosis.confidence,
        fault_inception_ms: a.segmentation.tStartMs,
        fault_duration_ms: a.segmentation.durationMs,
        clearing_time_ms: a.segmentation.tClearedMs,
        sampling_rate: record.samplingRate,
        v_sag_min: a.features.vSagMin,
        i_peak_max: a.features.iPkMax,
        features: a.features,
        diagnosis: a.diagnosis,
      },
    };
  }, [id]);

  useEffect(() => {
    if (!id || id.startsWith("demo-")) return;
    const controller = new AbortController();
    fetch(`/api/records/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.data) throw new Error(json.error || "Rekaman tidak ditemukan.");
        const saved = json.data as SavedDisturbanceRecord;
        setFetched({ id, state: { status: "ready", demo: false, saved, record: reconstructRecordFromSaved(saved) } });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setFetched({
          id,
          state: { status: "error", message: err instanceof Error ? err.message : "Gagal memuat rekaman." },
        });
      });
    return () => controller.abort();
  }, [id]);

  const state = useMemo<State>(
    () => demoState ?? (fetched?.id === id ? fetched.state : { status: "loading" }),
    [demoState, fetched, id]
  );

  const segmentation = useMemo(() => {
    if (state.status !== "ready") return null;
    if (state.demo) return segmentEvent(state.record);
    return savedSegmentation(state.saved as SavedDisturbanceRecord, state.record);
  }, [state]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Link href="/history" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Riwayat
        </Link>

        {state.status === "loading" && (
          <div className="panel flex items-center justify-center gap-3 p-16 text-sm text-slate-400" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memuat rekaman…
          </div>
        )}

        {state.status === "error" && (
          <div className="panel space-y-4 p-8 text-center" role="alert">
            <h1 className="text-lg font-semibold text-white">Rekaman tidak bisa dibuka</h1>
            <p className="text-sm text-slate-400">{state.message}</p>
            <Link href="/" className="btn-secondary">
              Analisis berkas lain
            </Link>
          </div>
        )}

        {state.status === "ready" && segmentation && (
          <AnalysisView
            record={state.record}
            diagnosis={state.saved.diagnosis}
            features={state.saved.features}
            segmentation={segmentation}
            subtitle={
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                {state.demo ? "Demo sintetis, tidak tersimpan" : id}
                {state.saved.created_at && ` · ${new Date(state.saved.created_at).toLocaleString("id-ID")}`}
              </p>
            }
            actions={
              <button type="button" onClick={copyLink} className="btn-secondary">
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                ) : (
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                )}
                {copied ? "Tersalin" : "Salin tautan"}
              </button>
            }
          />
        )}
      </main>
    </div>
  );
}
