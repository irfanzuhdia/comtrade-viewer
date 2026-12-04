"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ComtradeRecord, EventSegmentation } from "../lib/comtrade/types";
import { ChevronLeft, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

interface OscillogramChartProps {
  record: ComtradeRecord;
  segmentation?: EventSegmentation;
}

const PHASE = { a: "#ef5350", b: "#f2b93b", c: "#4f9cf0", n: "#4cc38a" };
const PAD = { l: 62, r: 16, t: 14, b: 30 };
const MIN_SPAN = 20;

function maxAbsRange(arrays: number[][], s: number, e: number, floor: number): number {
  let m = floor;
  for (const arr of arrays) {
    for (let i = s; i <= e; i++) {
      const v = Math.abs(arr[i] ?? 0);
      if (v > m) m = v;
    }
  }
  return m;
}

/** Batas sumbu yang "bulat" agar label mudah dibaca (1, 2, 2.5, 5 x 10^n). */
function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * p;
}

export default function OscillogramChart({ record, segmentation }: OscillogramChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const helpId = useId();
  const last = Math.max(1, record.totalSamples - 1);

  const [width, setWidth] = useState(900);
  const [viewRange, setViewRange] = useState<[number, number]>([0, last]);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const dragRef = useRef<{ x: number; range: [number, number]; pointerId: number } | null>(null);

  const height = width < 640 ? 380 : 460;
  const chartW = Math.max(10, width - PAD.l - PAD.r);

  // Rekaman baru: kembali ke tampilan penuh. Disesuaikan saat render, bukan di effect.
  const [shownRecord, setShownRecord] = useState(record);
  if (shownRecord !== record) {
    setShownRecord(record);
    setViewRange([0, last]);
    setHoverIdx(null);
  }

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clampRange = useCallback(
    (start: number, end: number): [number, number] => {
      let span = Math.max(MIN_SPAN, Math.min(last, end - start));
      let s = Math.round(start);
      if (s < 0) s = 0;
      if (s + span > last) s = Math.max(0, last - span);
      span = Math.min(span, last - s);
      return [s, s + span];
    },
    [last]
  );

  const zoom = useCallback(
    (factor: number, centerIdx?: number) => {
      setViewRange(([s, e]) => {
        const center = centerIdx ?? (s + e) / 2;
        const half = ((e - s) * factor) / 2;
        return clampRange(center - half, center + half);
      });
    },
    [clampRange]
  );

  const pan = useCallback(
    (ratio: number) => {
      setViewRange(([s, e]) => {
        const shift = Math.round((e - s) * ratio) || Math.sign(ratio);
        return clampRange(s + shift, e + shift);
      });
    },
    [clampRange]
  );

  const reset = () => {
    setViewRange([0, last]);
    setHoverIdx(null);
  };

  const idxAtX = useCallback(
    (clientX: number): number | null => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const x = clientX - rect.left;
      if (x < PAD.l || x > PAD.l + chartW) return null;
      const [s, e] = viewRange;
      return Math.round(s + ((x - PAD.l) / chartW) * (e - s));
    },
    [chartW, viewRange]
  );

  // Roda mouse: Ctrl/⌘ + scroll = zoom, Shift + scroll atau geser horizontal trackpad = pan.
  // Scroll vertikal biasa dibiarkan menggulir halaman.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, idxAtX(e.clientX) ?? undefined);
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const d = e.shiftKey ? e.deltaY : e.deltaX;
        pan((d / 100) * 0.15);
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoom, pan, idxAtX]);

  const scales = useMemo(() => {
    const [s, e] = viewRange;
    const vMax = maxAbsRange([record.vA, record.vB, record.vC], s, e, 1) / 1000;
    const iMax = maxAbsRange([record.iA, record.iB, record.iC], s, e, 1);
    return { vLimit: niceCeil(vMax * 1.1), iLimit: niceCeil(iMax * 1.1) };
  }, [record, viewRange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const availH = height - PAD.t - PAD.b;
    const [sIdx, eIdx] = viewRange;
    const span = Math.max(1, eIdx - sIdx);
    const getX = (idx: number) => PAD.l + ((idx - sIdx) / span) * chartW;

    ctx.fillStyle = "#0e1013";
    ctx.fillRect(0, 0, width, height);

    // Canvas tidak memahami var(--...), jadi ambil nama font dari variabel next/font.
    const rootStyle = getComputedStyle(document.documentElement);
    const monoFont = rootStyle.getPropertyValue("--font-plex-mono").trim() || "ui-monospace, monospace";
    const sansFont = rootStyle.getPropertyValue("--font-plex-sans").trim() || "system-ui, sans-serif";

    const p1H = availH * 0.42;
    const p2H = availH * 0.42;
    const p3H = availH - p1H - p2H;
    const y1 = PAD.t;
    const y2 = y1 + p1H;
    const y3 = y2 + p2H;

    // Daerah gangguan
    if (segmentation?.hasFault) {
      const [fs, fe] = segmentation.inFaultIndices;
      const xs = Math.max(PAD.l, getX(fs));
      const xe = Math.min(PAD.l + chartW, getX(fe));
      if (xe > PAD.l && xs < PAD.l + chartW) {
        ctx.fillStyle = "rgba(239, 83, 80, 0.09)";
        ctx.fillRect(xs, PAD.t, Math.max(2, xe - xs), availH);
        ctx.strokeStyle = "rgba(239, 83, 80, 0.55)";
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xs + 0.5, PAD.t);
        ctx.lineTo(xs + 0.5, PAD.t + availH);
        ctx.moveTo(xe + 0.5, PAD.t);
        ctx.lineTo(xe + 0.5, PAD.t + availH);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Grid waktu
    ctx.font = `10px ${monoFont}`;
    ctx.textAlign = "center";
    const grids = width < 640 ? 4 : 8;
    for (let g = 0; g <= grids; g++) {
      const gx = Math.round(PAD.l + (g / grids) * chartW) + 0.5;
      ctx.strokeStyle = "#1d2127";
      ctx.beginPath();
      ctx.moveTo(gx, PAD.t);
      ctx.lineTo(gx, PAD.t + availH);
      ctx.stroke();
      const t = record.timeMs[Math.round(sIdx + (g / grids) * span)] ?? 0;
      ctx.fillStyle = "#828a96";
      ctx.fillText(`${t.toFixed(1)}`, gx, height - 12);
    }
    ctx.textAlign = "right";
    ctx.fillText("ms", width - 2, height - 2);

    // Pemisah panel dan garis nol
    ctx.strokeStyle = "#272c33";
    for (const y of [y2, y3]) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, Math.round(y) + 0.5);
      ctx.lineTo(PAD.l + chartW, Math.round(y) + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = "#3a4048";
    for (const y of [y1 + p1H / 2, y2 + p2H / 2]) {
      ctx.beginPath();
      ctx.moveTo(PAD.l, Math.round(y) + 0.5);
      ctx.lineTo(PAD.l + chartW, Math.round(y) + 0.5);
      ctx.stroke();
    }

    /**
     * Gambar deret. Jika sampel per piksel > 2, gambar garis min-max per kolom piksel
     * agar tetap cepat dan puncak gangguan tidak hilang karena downsampling.
     */
    const plot = (data: number[], color: string, toY: (v: number) => number, lw = 1.3, dash: number[] = []) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.beginPath();
      const perPx = span / chartW;
      if (perPx <= 2) {
        for (let i = sIdx; i <= eIdx; i++) {
          const x = getX(i);
          const y = toY(data[i] ?? 0);
          if (i === sIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        for (let px = 0; px < chartW; px++) {
          const a = Math.floor(sIdx + px * perPx);
          const b = Math.min(eIdx, Math.floor(sIdx + (px + 1) * perPx));
          let lo = Infinity;
          let hi = -Infinity;
          for (let i = a; i <= b; i++) {
            const v = data[i] ?? 0;
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          const x = PAD.l + px;
          if (px === 0) ctx.moveTo(x, toY(lo));
          ctx.lineTo(x, toY(lo));
          ctx.lineTo(x, toY(hi));
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const { vLimit, iLimit } = scales;
    const toV = (v: number) => y1 + p1H / 2 - (v / 1000 / vLimit) * (p1H / 2 - 4);
    const toI = (v: number) => y2 + p2H / 2 - (v / iLimit) * (p2H / 2 - 4);

    plot(record.vA, PHASE.a, toV);
    plot(record.vB, PHASE.b, toV);
    plot(record.vC, PHASE.c, toV);
    plot(record.iA, PHASE.a, toI);
    plot(record.iB, PHASE.b, toI);
    plot(record.iC, PHASE.c, toI);
    if (record.iN.some((v) => Math.abs(v) > 0.5)) plot(record.iN, PHASE.n, toI, 1, [4, 3]);

    const digY = (on: boolean, row: number) => {
      const rowH = p3H / 2;
      return y3 + row * rowH + (on ? 6 : rowH - 4);
    };
    plot(record.trip.map((v) => (v > 0 ? 1 : 0)), "#ef5350", (v) => digY(v > 0, 0), 1.6);
    plot(record.breaker52a.map((v) => (v > 0 ? 1 : 0)), "#9aa1ac", (v) => digY(v > 0, 1), 1.4);

    // Label sumbu
    ctx.textAlign = "right";
    ctx.fillStyle = "#9aa1ac";
    ctx.fillText(`+${vLimit} kV`, PAD.l - 6, y1 + 10);
    ctx.fillText(`-${vLimit} kV`, PAD.l - 6, y1 + p1H - 4);
    ctx.fillText(`+${iLimit} A`, PAD.l - 6, y2 + 12);
    ctx.fillText(`-${iLimit} A`, PAD.l - 6, y2 + p2H - 4);
    ctx.fillText("TRIP", PAD.l - 6, y3 + p3H * 0.3);
    ctx.fillText("52a", PAD.l - 6, y3 + p3H * 0.8);

    ctx.textAlign = "left";
    ctx.fillStyle = "#cfd3d8";
    ctx.font = `600 11px ${sansFont}`;
    ctx.fillText("Tegangan", PAD.l + 8, y1 + 14);
    ctx.fillText("Arus", PAD.l + 8, y2 + 16);

    if (hoverIdx !== null && hoverIdx >= sIdx && hoverIdx <= eIdx) {
      const hx = Math.round(getX(hoverIdx)) + 0.5;
      ctx.strokeStyle = "#cfd3d8";
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, PAD.t);
      ctx.lineTo(hx, PAD.t + availH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [record, viewRange, hoverIdx, segmentation, width, height, chartW, scales]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, range: viewRange, pointerId: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const [s, en] = drag.range;
      const shift = ((e.clientX - drag.x) / chartW) * (en - s);
      setViewRange(clampRange(s - shift, en - shift));
      return;
    }
    if (e.pointerType === "mouse") setHoverIdx(idxAtX(e.clientX));
  };
  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(-0.15),
      ArrowRight: () => pan(0.15),
      "+": () => zoom(0.7),
      "=": () => zoom(0.7),
      "-": () => zoom(1 / 0.7),
      "0": reset,
      Home: () => setViewRange(([s, en]) => clampRange(0, en - s)),
      End: () => setViewRange(([s, en]) => clampRange(last - (en - s), last)),
    };
    const act = actions[e.key];
    if (act) {
      e.preventDefault();
      act();
    }
  };

  const [sIdx, eIdx] = viewRange;
  const activeIdx = hoverIdx ?? (segmentation?.hasFault ? segmentation.inFaultIndices[0] : eIdx);
  const fmt = (v: number | undefined, d: number) => (v === undefined ? "–" : v.toFixed(d));
  const summary = `Osilogram ${record.stationName}, ${record.totalSamples} sampel pada ${Math.round(
    record.samplingRate
  )} Hz. Menampilkan ${fmt(record.timeMs[sIdx], 1)} sampai ${fmt(record.timeMs[eIdx], 1)} milidetik.${
    segmentation?.hasFault
      ? ` Gangguan terdeteksi dari ${segmentation.tStartMs.toFixed(1)} sampai ${segmentation.tClearedMs.toFixed(1)} milidetik.`
      : ""
  }`;

  const iconBtn =
    "rounded-md p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-40";

  return (
    <section className="panel space-y-3 p-3 sm:p-4" aria-label="Osilogram">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300" aria-label="Legenda">
          {(
            [
              ["A / R", PHASE.a],
              ["B / S", PHASE.b],
              ["C / T", PHASE.c],
              ["Netral (3I0)", PHASE.n],
            ] as const
          ).map(([label, color]) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-sm" style={{ background: color }} aria-hidden="true" />
              {label}
            </li>
          ))}
          {segmentation?.hasFault && (
            <li className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm border border-red-400/60 bg-red-500/10" aria-hidden="true" />
              Durasi gangguan
            </li>
          )}
        </ul>

        <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
          <button type="button" className={iconBtn} onClick={() => pan(-0.25)} disabled={sIdx <= 0} aria-label="Geser ke kiri">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className={iconBtn} onClick={() => pan(0.25)} disabled={eIdx >= last} aria-label="Geser ke kanan">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="mx-1 h-5 w-px bg-slate-800" aria-hidden="true" />
          <button type="button" className={iconBtn} onClick={() => zoom(0.6)} disabled={eIdx - sIdx <= MIN_SPAN} aria-label="Perbesar">
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className={iconBtn} onClick={() => zoom(1 / 0.6)} disabled={sIdx === 0 && eIdx === last} aria-label="Perkecil">
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className={iconBtn} onClick={reset} aria-label="Tampilkan seluruh rekaman">
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        tabIndex={0}
        role="img"
        aria-label={summary}
        aria-describedby={helpId}
        onKeyDown={onKeyDown}
        className="relative w-full touch-pan-y overflow-hidden rounded-lg border border-slate-800"
      >
        <canvas
          ref={canvasRef}
          className="block cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => setHoverIdx(null)}
        />
      </div>
      <p id={helpId} className="text-[11px] leading-relaxed text-slate-500">
        Seret untuk menggeser. Ctrl/⌘ + scroll untuk zoom. Dengan keyboard: fokus ke grafik, lalu ← → geser, + − zoom,
        0 kembali ke tampilan penuh.
      </p>

      <dl className="grid grid-cols-4 gap-x-3 gap-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs sm:grid-cols-7">
        <div className="col-span-4 sm:col-span-1">
          <dt className="text-slate-500">t (ms)</dt>
          <dd className="font-semibold text-white">{fmt(record.timeMs[activeIdx], 2)}</dd>
        </div>
        {(
          [
            ["VA", record.vA, PHASE.a, "kV"],
            ["VB", record.vB, PHASE.b, "kV"],
            ["VC", record.vC, PHASE.c, "kV"],
            ["IA", record.iA, PHASE.a, "A"],
            ["IB", record.iB, PHASE.b, "A"],
            ["IC", record.iC, PHASE.c, "A"],
          ] as const
        ).map(([label, data, color, unit]) => (
          <div key={label}>
            <dt style={{ color }}>{label}</dt>
            <dd className="text-slate-200">
              {unit === "kV" ? fmt((data[activeIdx] ?? 0) / 1000, 2) : fmt(data[activeIdx], 1)}
              <span className="text-slate-500"> {unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
