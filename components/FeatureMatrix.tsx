import React from "react";
import { ProtectionFeatures } from "../lib/comtrade/types";

type Row = [label: string, value: string, tone?: string];

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
      <h3 className="eyebrow mb-2">{title}</h3>
      <dl className="space-y-1 font-mono text-xs">
        {rows.map(([label, value, tone]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="font-sans text-slate-400">{label}</dt>
            <dd className={tone ?? "text-slate-100"}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function FeatureMatrix({ features: f }: { features: ProtectionFeatures }) {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <section className="panel p-5" aria-labelledby="features-heading">
      <h2 id="features-heading" className="mb-1 text-sm font-semibold text-white">
        Besaran proteksi
      </h2>
      <p className="mb-4 text-xs text-slate-500">
        Dihitung dari satu siklus pertama di jendela gangguan (DFT siklus penuh, komponen simetris Fortescue).
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Group
          title="Arus urutan"
          rows={[
            ["I1 positif", `${f.i1Mag.toFixed(1)} A`],
            ["I2 negatif", `${f.i2Mag.toFixed(1)} A`],
            ["I0 nol", `${f.i0Mag.toFixed(1)} A`],
            ["I2 / I1", pct(f.i2OverI1)],
            ["I0 / I1", pct(f.i0OverI1)],
          ]}
        />
        <Group
          title="Tegangan urutan"
          rows={[
            ["V1 positif", `${(f.v1Mag / 1000).toFixed(2)} kV`],
            ["V2 negatif", `${(f.v2Mag / 1000).toFixed(2)} kV`],
            ["V0 nol", `${(f.v0Mag / 1000).toFixed(2)} kV`],
            ["Tegangan min.", pct(f.vSagMin), f.vSagMin < 0.7 ? "text-red-300" : undefined],
          ]}
        />
        <Group
          title="Arus puncak"
          rows={[
            ["Fasa A", `${f.iPkA.toFixed(1)} A`],
            ["Fasa B", `${f.iPkB.toFixed(1)} A`],
            ["Fasa C", `${f.iPkC.toFixed(1)} A`],
            ["Netral", `${f.iPkN.toFixed(1)} A`],
          ]}
        />
        <Group
          title="Impedansi & waktu"
          rows={[
            ["|Z| semu", f.zAppMag >= 999 ? "–" : `${f.zAppMag.toFixed(2)} Ω`],
            ["Durasi gangguan", `${f.faultDurationMs.toFixed(1)} ms`],
            ["Tunda trip", f.hasTrip ? `${f.tripDelayMs.toFixed(1)} ms` : "–"],
            ["Status trip", f.hasTrip ? "TRIP" : "tidak ada", f.hasTrip ? "text-red-300" : "text-slate-400"],
          ]}
        />
      </div>
    </section>
  );
}
