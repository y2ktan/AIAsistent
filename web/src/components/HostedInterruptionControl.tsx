"use client";

import { useEffect, useState } from "react";
import { MessageSquareOff } from "lucide-react";

const SPEAKING_STATE_STABILITY_MS = 200;

interface HostedInterruptionControlProps {
  hosted: boolean;
  connected: boolean;
  agentState: string;
  speakerEnabled: boolean;
  interruptionMuted: boolean;
  onInterrupt: () => void;
}

export function HostedInterruptionControl({
  hosted,
  connected,
  agentState,
  speakerEnabled,
  interruptionMuted,
  onInterrupt,
}: HostedInterruptionControlProps) {
  const [stableAgentSpeaking, setStableAgentSpeaking] = useState(agentState === "speaking");

  useEffect(() => {
    const nextAgentSpeaking = agentState === "speaking";
    if (nextAgentSpeaking === stableAgentSpeaking) return;

    const timeout = window.setTimeout(
      () => setStableAgentSpeaking(nextAgentSpeaking),
      SPEAKING_STATE_STABILITY_MS
    );
    return () => window.clearTimeout(timeout);
  }, [agentState, stableAgentSpeaking]);

  if (!hosted) return null;

  const available =
    connected && stableAgentSpeaking && speakerEnabled && !interruptionMuted;

  return (
    <button
      type="button"
      onClick={onInterrupt}
      disabled={!available}
      aria-label="Silence AI Reply Locally to Speak"
      title="Mutes reply playback on this device; ElevenLabs may continue generating."
      className={`flex h-11 w-11 items-center justify-center rounded-full border transition ${
        available
          ? "border-violet-400/50 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25"
          : "cursor-not-allowed border-slate-700/60 bg-slate-800/50 text-slate-500 opacity-40"
      }`}
    >
      <MessageSquareOff className="h-4 w-4" />
    </button>
  );
}
