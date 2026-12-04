import React from "react";
import { DiagnosticVerdict, EventSegmentation } from "../lib/comtrade/types";

interface DiagnosticCardProps {
  diagnosis: DiagnosticVerdict;
  segmentation: EventSegmentation;
}

/** Arti singkat kode kelas, untuk pembaca yang belum hafal notasinya. */
const CLASS_HINT: Record<string, string> = {
  AG: "fasa A ke tanah",
  BG: "fasa B ke tanah",
  CG: "fasa C ke tanah",
  AB: "fasa A ke fasa B",
  BC: "fasa B ke fasa C",
  CA: "fasa C ke fasa A",
  ABG: "dua fasa ke tanah",
  BCG: "dua fasa ke tanah",
  CAG: "dua fasa ke tanah",
  ABC: "tiga fasa simetris",
  Normal: "tidak ada gangguan",
};

export default function DiagnosticCard({ diagnosis, segmentation }: DiagnosticCardProps) {
  const isFault = diagnosis.isFault;
  const score = Math.round(diagnosis.confidence * 100);

  return (
    <section className="panel flex flex-col gap-5 p-5" aria-labelledby="diagnosis-heading">
      <div>
        <p className="eyebrow" id="diagnosis-heading">
          Klasifikasi gangguan
        </p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <p className={`font-mono text-4xl font-semibold tracking-tight ${isFault ? "text-red-300" : "text-emerald-300"}`}>
              {diagnosis.predictedClass}
            </p>
            <p className="mt-1 text-sm text-slate-300">{CLASS_HINT[diagnosis.predictedClass] ?? diagnosis.classDescription}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-lg font-semibold text-slate-100">{score}%</p>
            <p className="text-[11px] text-slate-500">skor aturan</p>
          </div>
        </div>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={score}
          aria-label="Skor keyakinan aturan"
        >
          <div className="h-full rounded-full bg-slate-300" style={{ width: `${score}%` }} />
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          Hasil dari aturan berbasis fisika proteksi, bukan model terlatih. Skor adalah heuristik, bukan probabilitas.
        </p>
      </div>

      {segmentation.hasFault && (
        <dl className="grid grid-cols-3 divide-x divide-slate-800 rounded-lg border border-slate-800 text-center">
          {(
            [
              ["Mulai", segmentation.tStartMs],
              ["Durasi", segmentation.durationMs],
              ["Clear", segmentation.tClearedMs],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="px-2 py-2.5">
              <dt className="text-[11px] text-slate-500">{label}</dt>
              <dd className="font-mono text-sm font-semibold text-slate-100">
                {value.toFixed(1)}
                <span className="text-slate-500"> ms</span>
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div>
        <h3 className="eyebrow mb-2">Bukti</h3>
        <dl className="divide-y divide-slate-800 text-sm">
          {diagnosis.keyEvidence.map((ev) => (
            <div key={ev.label} className="flex items-baseline justify-between gap-3 py-1.5">
              <dt className="text-slate-400">{ev.label}</dt>
              <dd className="text-right font-mono text-slate-100">{ev.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <h3 className="eyebrow mb-2">Langkah tindak lanjut</h3>
        <ul className="space-y-1.5 text-sm leading-relaxed text-slate-300">
          {diagnosis.recommendations.map((rec) => (
            <li key={rec} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-500" aria-hidden="true" />
              <span>{rec}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
