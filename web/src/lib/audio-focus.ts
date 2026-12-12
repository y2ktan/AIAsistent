export interface AudioFocusGraph {
  stream: MediaStream;
  analyser: AnalyserNode | null;
  gate: GainNode | null;
  close: () => void;
}

export interface VoicePlaybackGraph {
  stream: MediaStream;
  close: () => void;
}

export interface VADDecision {
  event: "start" | "end" | null;
  speaking: boolean;
  noiseFloor: number;
  startThreshold: number;
  holdThreshold: number;
}

// Disabling echo cancellation keeps mobile browsers out of voice-call audio
// (Android MODE_IN_COMMUNICATION), so replies play at media volume.
export function buildMicrophoneConstraints(
  audioFocusEnabled: boolean,
  echoCancellation = true
): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {
    echoCancellation,
    noiseSuppression: true,
    autoGainControl: true,
  };
  if (audioFocusEnabled) {
    (constraints as MediaTrackConstraints & { voiceIsolation: boolean }).voiceIsolation = true;
  }
  return constraints;
}

export function supportsLoudSpeakerMode(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile) return true;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS Safari reports a desktop Mac user agent.
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

export async function ensureAudioContextRunning(context: AudioContext, timeoutMs = 1000): Promise<boolean> {
  if (context.state === "running") return true;
  try {
    await Promise.race([
      context.resume(),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    return false;
  }
  return (context.state as AudioContextState) === "running";
}

// The compressor's automatic makeup gain (~+5.7 dB here) plus the pre-gain
// lifts quiet speech while the high ratio keeps peaks below 0 dBFS.
export const PLAYBACK_PRE_GAIN = 2;
export const PLAYBACK_LIMITER = {
  threshold: -10,
  knee: 3,
  ratio: 20,
  attack: 0.002,
  release: 0.1,
} as const;

// Chrome only pulls remote WebRTC audio into Web Audio while that stream is
// playing in a media element, so the source is kept attached but muted.
function keepRemoteStreamFlowing(stream: MediaStream): () => void {
  if (typeof document === "undefined") return () => {};
  const element = document.createElement("audio");
  element.muted = true;
  element.autoplay = true;
  element.srcObject = stream;
  void element.play?.()?.catch?.(() => {});
  return () => {
    element.pause?.();
    element.srcObject = null;
  };
}

export function createVoicePlaybackGraph(
  context: AudioContext,
  input: MediaStream,
  { keepSourceAlive = true }: { keepSourceAlive?: boolean } = {}
): VoicePlaybackGraph {
  if (typeof context.createMediaStreamDestination !== "function") {
    return { stream: input, close: () => {} };
  }

  let source: MediaStreamAudioSourceNode | null = null;
  let preGain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;
  let destination: MediaStreamAudioDestinationNode | null = null;
  let sourceConnected = false;
  let preGainConnected = false;
  let limiterConnected = false;
  let stopKeepAlive = () => {};

  const release = () => {
    stopKeepAlive();
    if (sourceConnected) source?.disconnect();
    if (preGainConnected) preGain?.disconnect();
    if (limiterConnected) limiter?.disconnect();
    destination?.stream.getTracks().forEach((track) => track.stop());
  };

  try {
    source = context.createMediaStreamSource(input);
    preGain = context.createGain();
    limiter = context.createDynamicsCompressor();
    destination = context.createMediaStreamDestination();

    preGain.gain.value = PLAYBACK_PRE_GAIN;
    limiter.threshold.value = PLAYBACK_LIMITER.threshold;
    limiter.knee.value = PLAYBACK_LIMITER.knee;
    limiter.ratio.value = PLAYBACK_LIMITER.ratio;
    limiter.attack.value = PLAYBACK_LIMITER.attack;
    limiter.release.value = PLAYBACK_LIMITER.release;

    source.connect(preGain);
    sourceConnected = true;
    preGain.connect(limiter);
    preGainConnected = true;
    limiter.connect(destination);
    limiterConnected = true;
    if (keepSourceAlive) stopKeepAlive = keepRemoteStreamFlowing(input);

    return { stream: destination.stream, close: release };
  } catch {
    release();
    console.warn("Voice playback enhancement failed; using the original audio stream.");
    return { stream: input, close: () => {} };
  }
}

export const ECHO_GUARD_HOLD_MS = 600;
export const ECHO_GUARD_OUTPUT_LEVEL = 0.03;

// Half-duplex guard for capture without echo cancellation: the microphone
// is held closed while the assistant is audible plus a short tail.
export class EchoGuard {
  private audibleUntil = 0;

  constructor(private readonly holdMs = ECHO_GUARD_HOLD_MS) {}

  update(agentSpeaking: boolean, outputLevel: number, nowMs: number): boolean {
    if (agentSpeaking || outputLevel > ECHO_GUARD_OUTPUT_LEVEL) {
      this.audibleUntil = nowMs + this.holdMs;
      return true;
    }
    return nowMs < this.audibleUntil;
  }

  reset() {
    this.audibleUntil = 0;
  }
}

export function createAudioFocusGraph(
  context: AudioContext,
  input: MediaStream,
  enabled: boolean
): AudioFocusGraph {
  if (!enabled || typeof context.createMediaStreamDestination !== "function") {
    return { stream: input, analyser: null, gate: null, close: () => {} };
  }

  try {
    const source = context.createMediaStreamSource(input);
    const highpass = context.createBiquadFilter();
    const presence = context.createBiquadFilter();
    const lowpass = context.createBiquadFilter();
    const analyser = context.createAnalyser();
    const compressor = context.createDynamicsCompressor();
    const gate = context.createGain();
    const destination = context.createMediaStreamDestination();

    highpass.type = "highpass";
    highpass.frequency.value = 95;
    highpass.Q.value = 0.707;

    presence.type = "peaking";
    presence.frequency.value = 1800;
    presence.gain.value = 2.5;
    presence.Q.value = 1;

    lowpass.type = "lowpass";
    lowpass.frequency.value = 3800;
    lowpass.Q.value = 0.707;

    analyser.fftSize = 256;

    compressor.threshold.value = -24;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    gate.gain.value = 0.08;
    source.connect(highpass);
    highpass.connect(presence);
    presence.connect(lowpass);
    lowpass.connect(analyser);
    analyser.connect(compressor);
    compressor.connect(gate);
    gate.connect(destination);

    return {
      stream: destination.stream,
      analyser,
      gate,
      close: () => {
        source.disconnect();
        highpass.disconnect();
        presence.disconnect();
        lowpass.disconnect();
        analyser.disconnect();
        compressor.disconnect();
        gate.disconnect();
      },
    };
  } catch {
    return { stream: input, analyser: null, gate: null, close: () => {} };
  }
}

export function setAudioFocusSpeechGate(
  graph: AudioFocusGraph,
  speaking: boolean,
  context: AudioContext
) {
  if (!graph.gate) return;
  const target = speaking ? 1 : 0.08;
  graph.gate.gain.cancelScheduledValues(context.currentTime);
  graph.gate.gain.setTargetAtTime(target, context.currentTime, speaking ? 0.008 : 0.04);
}

export const VAD_SPEECH_HOLD_MS = 2500;

export class AdaptiveVAD {
  private noiseFloor = 0.015;
  private speaking = false;
  private onsetTicks = 0;
  private lastSpeechAt = 0;
  private calibrationTicks = 0;

  constructor(
    private readonly enabled = true,
    private readonly speechHoldMs = VAD_SPEECH_HOLD_MS
  ) {}

  update(rms: number, nowMs: number): VADDecision {
    const startThreshold = this.enabled
      ? Math.max(0.03, this.noiseFloor * 2.5 + 0.015)
      : 0.03;
    const holdThreshold = this.enabled
      ? Math.max(0.022, this.noiseFloor * 1.8 + 0.008)
      : 0.03;

    let event: VADDecision["event"] = null;

    if (!this.speaking) {
      if (this.calibrationTicks < 10) {
        this.updateNoiseFloor(rms);
        this.calibrationTicks += 1;
      } else if (rms > startThreshold) {
        this.onsetTicks += 1;
        if (this.onsetTicks >= 3) {
          this.speaking = true;
          this.lastSpeechAt = nowMs;
          this.onsetTicks = 0;
          event = "start";
        }
      } else {
        this.onsetTicks = 0;
        this.updateNoiseFloor(rms);
      }
    } else if (rms > holdThreshold) {
      this.lastSpeechAt = nowMs;
    } else if (nowMs - this.lastSpeechAt >= this.speechHoldMs) {
      this.speaking = false;
      this.onsetTicks = 0;
      event = "end";
      this.updateNoiseFloor(rms);
    }

    return {
      event,
      speaking: this.speaking,
      noiseFloor: this.noiseFloor,
      startThreshold,
      holdThreshold,
    };
  }

  interrupt(): boolean {
    const wasSpeaking = this.speaking;
    this.speaking = false;
    this.onsetTicks = 0;
    return wasSpeaking;
  }

  private updateNoiseFloor(rms: number) {
    if (!this.enabled) return;
    const clamped = Math.max(0.008, Math.min(0.12, rms));
    const alpha = clamped < this.noiseFloor ? 0.15 : 0.04;
    this.noiseFloor += (clamped - this.noiseFloor) * alpha;
  }
}
