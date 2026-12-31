"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConversation } from "@elevenlabs/react";
import { apiFetch } from "@/lib/api-client";
import { useBrowserAudioOutput } from "@/hooks/useBrowserAudioOutput";
import { useBrowserAudioInput } from "@/hooks/useBrowserAudioInput";
import { useNativeAudioRoute } from "@/hooks/useNativeAudioRoute";
import {
  EchoGuard,
  createVoicePlaybackGraph,
  ensureAudioContextRunning,
  supportsLoudSpeakerMode,
} from "@/lib/audio-focus";
import {
  normalizeAssistantName,
  type TranscriptItem,
  type VoiceAgentSession,
} from "./useVoiceAgentRTC";

export function useHostedVoiceAgent(name: string): VoiceAgentSession {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [interruptionMuted, setInterruptionMuted] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loudSpeakerAvailable, setLoudSpeakerAvailable] = useState(false);
  const [loudSpeaker, setLoudSpeaker] = useState(false);
  const [loudSpeakerPending, setLoudSpeakerPending] = useState(false);
  const [echoGuardActive, setEchoGuardActive] = useState(false);
  const browserAudioOutput = useBrowserAudioOutput(connected);
  const browserAudioInput = useBrowserAudioInput();
  const nativeAudioRoute = useNativeAudioRoute(connected);
  const phase = useRef<"idle" | "token" | "sdk" | "connected" | "ending">("idle");
  const generation = useRef(0);
  const mounted = useRef(true);
  const tokenRequest = useRef<AbortController | null>(null);
  const tokenDeadline = useRef<number | null>(null);
  const authRequest = useRef<AbortController | null>(null);
  const micIntent = useRef(true);
  const speakerIntent = useRef(true);
  const interruptionMuteRef = useRef(false);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const playbackContext = useRef<AudioContext | null>(null);
  const loudSpeakerPendingRef = useRef(false);
  const echoGuardRef = useRef(false);
  const echoGuardInstance = useRef<EchoGuard | null>(null);
  const loudSpeakerRef = useRef(false);
  const isSpeakingRef = useRef(false);

  const upsert = useCallback((item: TranscriptItem, append = false) => {
    setTranscripts((previous) => {
      const index = previous.findIndex((entry) => entry.id === item.id);
      if (index < 0) return [...previous, item];
      return previous.map((entry, i) => i === index
        ? { ...item, text: append ? entry.text + item.text : item.text }
        : entry);
    });
  }, []);
  const responseID = (event: { event_id: number; response_id?: string }) =>
    `assistant:${event.response_id ?? event.event_id}`;

  const conversation = useConversation({
    micMuted: !micEnabled || echoGuardActive,
    volume: speakerEnabled && !interruptionMuted ? 1 : 0,
  });
  const {
    startSession, endSession, setMuted, setVolume, getInputVolume, getOutputVolume, changeInputDevice,
  } = conversation;
  isSpeakingRef.current = conversation.isSpeaking;

  const setTemporaryPlaybackMute = useCallback((muted: boolean) => {
    if (interruptionMuteRef.current === muted) return;
    interruptionMuteRef.current = muted;
    setInterruptionMuted(muted);
    if (muted && loudSpeakerRef.current && micIntent.current) {
      echoGuardInstance.current?.update(true, 0, performance.now());
      echoGuardRef.current = true;
      setEchoGuardActive(true);
      setMuted(true);
    }
    if (phase.current === "connected") {
      setVolume({ volume: speakerIntent.current && !muted ? 1 : 0 });
    }
  }, [setMuted, setVolume]);

  const interruptPlayback = useCallback(() => {
    if (phase.current !== "connected" || !speakerIntent.current) return;
    setTemporaryPlaybackMute(true);
  }, [setTemporaryPlaybackMute]);

  const closePlaybackContext = useCallback(() => {
    playbackContext.current?.close().catch(() => {});
    playbackContext.current = null;
  }, []);

  const reset = useCallback(() => {
    phase.current = "idle";
    interruptionMuteRef.current = false;
    setInterruptionMuted(false);
    closePlaybackContext();
    echoGuardRef.current = false;
    tokenRequest.current?.abort();
    tokenRequest.current = null;
    if (tokenDeadline.current !== null) window.clearTimeout(tokenDeadline.current);
    tokenDeadline.current = null;
    authRequest.current?.abort();
    authRequest.current = null;
    if (mounted.current) {
      setConnected(false);
      setConnecting(false);
      setLoudSpeaker(false);
      loudSpeakerRef.current = false;
      setEchoGuardActive(false);
    }
  }, [closePlaybackContext]);

  const stopCall = useCallback(() => {
    generation.current++;
    authRequest.current?.abort();
    tokenRequest.current?.abort();
    if (tokenDeadline.current !== null) window.clearTimeout(tokenDeadline.current);
    tokenDeadline.current = null;
    if (phase.current === "idle") return;
    const pendingToken = phase.current === "token";
    phase.current = "ending";
    if (mounted.current) {
      setConnected(false);
      setConnecting(true);
    }
    endSession();
    if (pendingToken) reset();
  }, [endSession, reset]);

  const startCall = useCallback(async () => {
    if (phase.current !== "idle") return;
    const current = ++generation.current;
    let receivedAgentResponse = false;
    const controller = new AbortController();
    tokenRequest.current = controller;
    phase.current = "token";
    setConnecting(true);
    setErrorMsg(null);
    setTranscripts([]);
    interruptionMuteRef.current = false;
    setInterruptionMuted(false);
    closePlaybackContext();
    const AudioCtx = window.AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    // Created inside the click handler so mobile browsers allow it to start.
    if (AudioCtx) {
      try {
        playbackContext.current = new AudioCtx();
        void playbackContext.current.resume().catch(() => {});
      } catch {
        playbackContext.current = null;
      }
    }
    const timeout = window.setTimeout(() => {
      if (mounted.current && current === generation.current && phase.current === "token") {
        setErrorMsg("Hosted access timed out. Check connectivity and start again.");
        reset();
      }
    }, 20_000);
    tokenDeadline.current = timeout;
    try {
      const access = await apiFetch<{ conversationToken: string; conversationId: string; mode: string }>(
        "/api/v1/elevenlabs/conversation-token",
        { method: "POST", body: "{}", signal: controller.signal, cache: "no-store" }
      );
      if (!mounted.current || current !== generation.current || controller.signal.aborted) return;
      if (!access.conversationToken || !access.conversationId || access.mode !== "elevenlabs_agent") {
        throw new Error("Invalid hosted access. Refresh and start again.");
      }
      phase.current = "sdk";
      startSession({
        conversationToken: access.conversationToken,
        connectionType: "webrtc",
        inputDeviceId: browserAudioInput.browserInputDeviceId ?? undefined,
        initialMicMuted: !micIntent.current,
        initialVolume: speakerIntent.current ? 1 : 0,
        sessionSignal: controller.signal,
        workletPaths: { rawAudioProcessor: "/elevenlabs/rawAudioProcessor.js" },
        processPlaybackStream: async (stream) => {
          const context = playbackContext.current;
          if (!context || !(await ensureAudioContextRunning(context))) return null;
          if (playbackContext.current !== context) return null;
          // The SDK keeps the raw stream on LiveKit's (muted) element.
          const graph = createVoicePlaybackGraph(context, stream, { keepSourceAlive: false });
          return graph.stream === stream ? null : { stream: graph.stream, close: graph.close };
        },
        onPlaybackError: () => {
          if (mounted.current && current === generation.current) {
            setErrorMsg("The browser could not play reply audio. End the call and start again to retry playback.");
            stopCall();
          }
        },
        onConnect: () => {
          if (!mounted.current || current !== generation.current) {
            endSession();
            return;
          }
          phase.current = "connected";
          tokenRequest.current = null;
          setMuted(!micIntent.current || echoGuardRef.current);
          setVolume({ volume: speakerIntent.current && !interruptionMuteRef.current ? 1 : 0 });
          setConnected(true);
          setConnecting(false);
        },
        onDisconnect: (details) => {
          if (current !== generation.current && phase.current !== "ending") return;
          if (mounted.current && details.reason === "error") {
            setErrorMsg("Hosted voice disconnected. Check microphone permission and connectivity, then start again.");
          } else if (mounted.current && current === generation.current && details.reason === "agent" && !receivedAgentResponse) {
            setErrorMsg("ElevenLabs ended the call before replying. Check agent availability and account credits in the ElevenLabs dashboard.");
          }
          reset();
        },
        onStatusChange: ({ status }) => {
          if (status === "disconnecting" && current === generation.current && mounted.current) {
            phase.current = "ending";
            setConnected(false);
            setConnecting(true);
          }
          if (status === "disconnected" && phase.current === "ending") reset();
        },
        onModeChange: ({ mode }) => {
          if (mode === "listening") setTemporaryPlaybackMute(false);
        },
        onError: () => {
          if (!mounted.current || current !== generation.current) return;
          setErrorMsg("Hosted voice failed. Check microphone permission, audio playback, and connectivity, then start again.");
          endSession();
          reset();
        },
        onMessage: (message) => {
          if (!mounted.current || current !== generation.current) return;
          if (message.role === "agent" && message.message) receivedAgentResponse = true;
          upsert({
            id: message.role === "user" ? `user:${message.event_id}` : responseID(message),
            role: message.role === "user" ? "user" : "assistant",
            text: message.message,
            isPartial: false,
          });
        },
        onAgentChatResponsePart: (part) => {
          if (!mounted.current || current !== generation.current) return;
          if (part.text) receivedAgentResponse = true;
          upsert({ id: responseID(part), role: "assistant", text: part.text, isPartial: part.type !== "stop" }, part.type !== "start");
        },
        onAgentResponseCorrection: (correction) => {
          if (!mounted.current || current !== generation.current) return;
          if (correction.corrected_agent_response) receivedAgentResponse = true;
          upsert({ id: responseID(correction), role: "assistant", text: correction.corrected_agent_response, isPartial: false });
        },
      });
    } catch (error) {
      if (mounted.current && current === generation.current && !controller.signal.aborted) {
        setErrorMsg(error instanceof Error ? error.message : "Hosted access failed. Start again.");
        reset();
      }
    } finally {
      window.clearTimeout(timeout);
      if (tokenDeadline.current === timeout) tokenDeadline.current = null;
    }
  }, [
    startSession, endSession, setMuted, setVolume, stopCall, reset, upsert,
    closePlaybackContext, setTemporaryPlaybackMute,
    browserAudioInput.browserInputDeviceId,
  ]);

  useEffect(() => {
    if (!connected) return;
    const current = generation.current;
    let active = true;
    async function revalidate() {
      if (authRequest.current || !active) return;
      const controller = new AbortController();
      authRequest.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 10_000);
      try {
        const session = await apiFetch<{ user: { isActive: boolean } }>("/api/v1/auth/me", {
          signal: controller.signal, cache: "no-store",
        });
        if (!session.user?.isActive) throw new Error("Inactive session");
      } catch {
        if (active && mounted.current && current === generation.current) {
          setErrorMsg("Application access could not be verified. The hosted call has ended.");
          stopCall();
        }
      } finally {
        window.clearTimeout(timeout);
        if (authRequest.current === controller) authRequest.current = null;
      }
    }
    const timer = window.setInterval(() => void revalidate(), 30_000);
    const foreground = () => {
      if (document.visibilityState === "visible") void revalidate();
    };
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("focus", foreground);
    return () => {
      active = false;
      window.clearInterval(timer);
      authRequest.current?.abort();
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("focus", foreground);
    };
  }, [connected, stopCall]);

  useEffect(() => {
    mounted.current = true;
    const invalidate = () => generation.current++;
    return () => {
      mounted.current = false;
      invalidate();
      tokenRequest.current?.abort();
      if (tokenDeadline.current !== null) window.clearTimeout(tokenDeadline.current);
      authRequest.current?.abort();
      endSession();
      closePlaybackContext();
    };
  }, [endSession, closePlaybackContext]);

  useEffect(() => {
    setLoudSpeakerAvailable(supportsLoudSpeakerMode());
  }, []);

  // Without echo cancellation the mic would hear the agent, so loud mode is half-duplex.
  useEffect(() => {
    if (!connected || !loudSpeaker) return;
    const guard = new EchoGuard();
    echoGuardInstance.current = guard;
    const timer = window.setInterval(() => {
      const locallyMuted = interruptionMuteRef.current;
      const active = speakerIntent.current && guard.update(
        !locallyMuted && isSpeakingRef.current,
        locallyMuted ? 0 : getOutputVolume(),
        performance.now()
      );
      if (active === echoGuardRef.current) return;
      echoGuardRef.current = active;
      setEchoGuardActive(active);
    }, 50);
    return () => {
      window.clearInterval(timer);
      if (echoGuardInstance.current === guard) echoGuardInstance.current = null;
      echoGuardRef.current = false;
      setEchoGuardActive(false);
    };
  }, [connected, loudSpeaker, getOutputVolume]);

  const toggleLoudSpeaker = useCallback(async () => {
    if (phase.current !== "connected" || loudSpeakerPendingRef.current) return;
    const current = generation.current;
    const next = !loudSpeaker;
    loudSpeakerPendingRef.current = true;
    setLoudSpeakerPending(true);
    try {
      await changeInputDevice({ echoCancellation: !next });
      if (mounted.current && current === generation.current) {
        loudSpeakerRef.current = next;
        setLoudSpeaker(next);
      }
    } catch {
      if (mounted.current && current === generation.current) {
        setErrorMsg("Could not switch the speaker mode. The previous microphone mode was restored.");
      }
    } finally {
      loudSpeakerPendingRef.current = false;
      if (mounted.current) setLoudSpeakerPending(false);
    }
  }, [changeInputDevice, loudSpeaker]);

  const toggleMic = useCallback(() => {
    micIntent.current = !micIntent.current;
    setMicEnabled(micIntent.current);
    if (phase.current === "connected") setMuted(!micIntent.current || echoGuardRef.current);
  }, [setMuted]);
  const toggleSpeaker = useCallback(() => {
    if (interruptionMuteRef.current) {
      setTemporaryPlaybackMute(false);
      return;
    }
    speakerIntent.current = !speakerIntent.current;
    setSpeakerEnabled(speakerIntent.current);
    if (phase.current === "connected") setVolume({ volume: speakerIntent.current ? 1 : 0 });
  }, [setVolume, setTemporaryPlaybackMute]);
  const getAudioEnergy = useCallback(() => ({
    micLevel: micIntent.current && phase.current === "connected" ? getInputVolume() : 0,
    speakerLevel: speakerIntent.current && !interruptionMuteRef.current && phase.current === "connected" ? getOutputVolume() : 0,
  }), [getInputVolume, getOutputVolume]);

  return {
    connected, connecting, assistantName: normalizeAssistantName(name),
    agentState: connected ? (conversation.isSpeaking ? "speaking" : "listening") : "idle",
    micEnabled, speakerEnabled, cameraEnabled: false, transcripts, citations: [],
    activeTool: null, errorMsg, permissionPrompt: null, remoteAudioRef, videoPreviewRef,
    startCall, stopCall, toggleMic, toggleSpeaker, toggleCamera: async () => {}, getAudioEnergy,
    interruptionMuted, interruptPlayback,
    loudSpeakerAvailable, loudSpeaker, loudSpeakerPending, toggleLoudSpeaker,
    ...browserAudioOutput,
    ...browserAudioInput,
    ...nativeAudioRoute,
  };
}
