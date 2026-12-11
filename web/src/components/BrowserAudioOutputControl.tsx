"use client";

import { Headphones } from "lucide-react";

interface BrowserAudioOutputControlProps {
  available: boolean;
  selectedDevice: string | null;
  error: string | null;
  pending: boolean;
  onChoose: () => void;
}

export function BrowserAudioOutputControl({
  available,
  selectedDevice,
  error,
  pending,
  onChoose,
}: BrowserAudioOutputControlProps) {
  if (!available) return null;

  const label = selectedDevice
    ? `Audio output: ${selectedDevice}. Choose another output (best effort)`
    : "Choose audio output (best effort)";

  return (
    <>
      <button
        onClick={onChoose}
        disabled={pending}
        aria-label={label}
        aria-pressed={selectedDevice !== null}
        title={`${label}. Available devices depend on your browser.`}
        className={`flex h-11 w-11 items-center justify-center rounded-full border transition disabled:cursor-wait disabled:opacity-50 ${
          selectedDevice
            ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
            : "border-slate-600/60 bg-slate-800/80 text-white hover:bg-slate-700"
        }`}
      >
        <Headphones className="h-4 w-4" />
      </button>
      {error && (
        <span role="alert" className="sr-only">
          Audio output selection error: {error}
        </span>
      )}
    </>
  );
}
