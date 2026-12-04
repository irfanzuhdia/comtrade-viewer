import React from "react";
import { AlertTriangle } from "lucide-react";
import OscillogramChart from "./OscillogramChart";
import DiagnosticCard from "./DiagnosticCard";
import FeatureMatrix from "./FeatureMatrix";
import {
  ComtradeRecord,
  DiagnosticVerdict,
  EventSegmentation,
  ProtectionFeatures,
} from "../lib/comtrade/types";

interface AnalysisViewProps {
  record: ComtradeRecord;
  diagnosis: DiagnosticVerdict;
  features: ProtectionFeatures;
  segmentation: EventSegmentation;
  /** Tombol aksi di sisi kanan baris judul (simpan, salin tautan, dll.) */
  actions?: React.ReactNode;
  subtitle?: React.ReactNode;
}

export default function AnalysisView({
  record,
  diagnosis,
  features,
  segmentation,
  actions,
  subtitle,
}: AnalysisViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 border-b border-slate-800 pb-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="eyebrow">Rekaman</p>
          <h2 className="mt-1 truncate text-xl font-semibold text-white" title={record.stationName}>
            {record.stationName}
          </h2>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {record.deviceId} · {Math.round(record.samplingRate).toLocaleString("id-ID")} Hz ·{" "}
            {record.nominalFrequency} Hz nominal · {record.totalSamples.toLocaleString("id-ID")} sampel
          </p>
          {subtitle}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {record.warnings && record.warnings.length > 0 && (
        <div className="flex gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-100" role="note">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <div>
            <p className="font-medium">Berkas terbaca, dengan catatan:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-100/80">
              {record.warnings.slice(0, 5).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <OscillogramChart record={record} segmentation={segmentation.hasFault ? segmentation : undefined} />
        </div>
        <DiagnosticCard diagnosis={diagnosis} segmentation={segmentation} />
      </div>

      <FeatureMatrix features={features} />
    </div>
  );
}
