"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { AgentState } from "@/hooks/useVoiceAgentRTC";

interface AssistantAvatarProps {
  state: AgentState;
  getAudioEnergy: () => { micLevel: number; speakerLevel: number };
  imageSrc?: string;
}

const STATE_COLORS: Record<AgentState, string> = {
  idle: "#64748B",
  listening: "#22D3EE",
  retrieving: "#34D399",
  thinking: "#A78BFA",
  speaking: "#FBBF24",
};

export function AssistantAvatar({
  state,
  getAudioEnergy,
  imageSrc = "/api/v1/assistant-avatar",
}: AssistantAvatarProps) {
  const mouthRef = useRef<SVGEllipseElement | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageSrc]);

  useEffect(() => {
    if (state !== "speaking") {
      if (mouthRef.current) mouthRef.current.setAttribute("ry", "1.5");
      return;
    }

    let frame = 0;
    const animateMouth = (timestamp: number) => {
      const { speakerLevel } = getAudioEnergy();
      const fallbackMotion = 0.16 + (Math.sin(timestamp / 75) + 1) * 0.09;
      const opening = Math.min(1, Math.max(fallbackMotion, 0.14 + speakerLevel * 2.2));

      if (mouthRef.current) {
        mouthRef.current.setAttribute("ry", (1.5 + opening * 6.5).toFixed(2));
      }
      frame = requestAnimationFrame(animateMouth);
    };

    frame = requestAnimationFrame(animateMouth);
    return () => cancelAnimationFrame(frame);
  }, [state, getAudioEnergy]);

  const accent = STATE_COLORS[state];

  return (
    <div className="flex flex-col items-center gap-4" data-testid="assistant-avatar">
      <div
        role="img"
        aria-label={`Assistant avatar, ${state}`}
        className="relative h-72 w-72 overflow-hidden rounded-full border border-white/15 bg-slate-900"
        style={{
          background: `radial-gradient(circle, ${accent}22 0%, ${accent}08 58%, transparent 72%)`,
          filter: `drop-shadow(0 0 28px ${accent}33)`,
        }}
      >
        <Image
          src={imageFailed ? "/assistant-avatar.jpg" : imageSrc}
          alt=""
          draggable={false}
          fill
          unoptimized
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
        <svg viewBox="0 0 240 240" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <ellipse
            ref={mouthRef}
            data-testid="assistant-mouth"
            cx="120"
            cy="130"
            rx="23"
            ry="1.5"
            fill="#632C36"
            fillOpacity="0.92"
            stroke="#E8B7AA"
            strokeOpacity="0.8"
            strokeWidth="1.6"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/15" />
      </div>
      <span className="rounded-full border border-white/10 bg-slate-950/60 px-3 py-1 text-[10px] font-medium uppercase tracking-[0.24em] text-slate-300">
        {state === "speaking" ? "Speaking" : state === "listening" ? "Listening" : state}
      </span>
    </div>
  );
}
