"use client";

import { Phone, Volume2 } from "lucide-react";
import type { AudioOutputRoute } from "@/lib/native-audio-route";

interface NativeOutputRouteControlProps {
  available: boolean;
  route: AudioOutputRoute;
  error: string | null;
  pending: boolean;
  onToggle: () => void;
}

export function NativeOutputRouteControl({
  available,
  route,
  error,
  pending,
  onToggle,
}: NativeOutputRouteControlProps) {
  if (!available) return null;

  const external = route === "external";
  const label = external
    ? "Audio output managed by connected headset"
    : route === "speaker"
      ? "Switch to handset receiver"
      : "Switch to loudspeaker";

  return (
    <>
      <button
        onClick={onToggle}
        disabled={external || pending}
        aria-label={label}
        aria-pressed={route === "speaker"}
        title={label}
        className={`flex h-11 w-11 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
          route === "speaker"
            ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
            : "border-slate-600/60 bg-slate-800/80 text-white hover:bg-slate-700"
        }`}
      >
        {route === "speaker" ? <Volume2 className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
      </button>
      {error && (
        <span role="alert" className="sr-only">
          Audio route error: {error}
        </span>
      )}
    </>
  );
}
