"use client";

import React, { useId, useState } from "react";
import { AlertCircle, FileUp, Loader2 } from "lucide-react";
import { loadComtradeFiles, ParsedComtradeItem, UPLOAD_LIMITS, UploadError } from "../lib/client/loadFiles";

interface DropzoneProps {
  onRecordsLoaded: (items: ParsedComtradeItem[]) => void;
}

export default function Dropzone({ onRecordsLoaded }: DropzoneProps) {
  const inputId = useId();
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | File[]) => {
    setError(null);
    setLoading(true);
    try {
      const items = await loadComtradeFiles(files);
      if (items.length > 0) onRecordsLoaded(items);
    } catch (err) {
      console.error("[upload]", err);
      setError(err instanceof UploadError ? err.message : "Berkas tidak bisa dibaca. Pastikan formatnya COMTRADE .cfg/.dat.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <input
        id={inputId}
        type="file"
        multiple
        accept=".zip,.cfg,.dat"
        className="peer sr-only"
        onChange={(e) => {
          if (e.target.files?.length) handleFiles(e.target.files);
          e.target.value = ""; // pilih berkas yang sama lagi tetap memicu onChange
        }}
        disabled={loading}
      />
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-400 sm:py-12 ${
          dragging ? "border-blue-400 bg-blue-500/5" : "border-slate-700 bg-slate-950 hover:border-slate-500"
        }`}
      >
        {loading ? (
          <Loader2 className="h-7 w-7 animate-spin text-blue-400" aria-hidden="true" />
        ) : (
          <FileUp className="h-7 w-7 text-slate-400" aria-hidden="true" />
        )}
        <span className="text-base font-semibold text-white">
          {loading ? "Membaca berkas…" : "Tarik berkas ke sini, atau klik untuk memilih"}
        </span>
        <span className="max-w-md text-sm leading-relaxed text-slate-400">
          Pasangan <code className="font-mono text-slate-200">.cfg</code> +{" "}
          <code className="font-mono text-slate-200">.dat</code> (pilih keduanya sekaligus) atau satu{" "}
          <code className="font-mono text-slate-200">.zip</code>. ASCII, BINARY, BINARY32, FLOAT32. Maks{" "}
          {UPLOAD_LIMITS.maxFileBytes / 1024 / 1024} MB per berkas.
        </span>
      </label>

      <div aria-live="polite">
        {error && (
          <p className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>
    </div>
  );
}
