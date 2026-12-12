import { describe, expect, it, vi } from "vitest";
import {
  AdaptiveVAD,
  ECHO_GUARD_HOLD_MS,
  ECHO_GUARD_OUTPUT_LEVEL,
  EchoGuard,
  PLAYBACK_LIMITER,
  PLAYBACK_PRE_GAIN,
  VAD_SPEECH_HOLD_MS,
  buildMicrophoneConstraints,
  createVoicePlaybackGraph,
} from "@/lib/audio-focus";

describe("audio focus", () => {
  it("adds voice isolation constraints only when enabled", () => {
    expect(buildMicrophoneConstraints(true)).toMatchObject({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      voiceIsolation: true,
    });
    expect(buildMicrophoneConstraints(false)).not.toHaveProperty("voiceIsolation");
  });

  it("disables echo cancellation for loud speaker capture", () => {
    expect(buildMicrophoneConstraints(true, false)).toMatchObject({ echoCancellation: false });
    expect(buildMicrophoneConstraints(false, false)).toMatchObject({ echoCancellation: false });
  });

  it("boosts playback into a limiter without extra post-gain and releases its output track", () => {
    const source = { connect: vi.fn(), disconnect: vi.fn() };
    const limiter = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
    };
    const preGain = { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 0 } };
    const outputTrack = { stop: vi.fn() };
    const outputStream = { getTracks: () => [outputTrack] };
    const destination = { stream: outputStream };
    const input = { getTracks: () => [] };
    const context = {
      createMediaStreamSource: vi.fn(() => source),
      createDynamicsCompressor: vi.fn(() => limiter),
      createGain: vi.fn(() => preGain),
      createMediaStreamDestination: vi.fn(() => destination),
    };

    const createElement = vi.spyOn(document, "createElement");
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const playback = createVoicePlaybackGraph(
      context as unknown as AudioContext,
      input as unknown as MediaStream
    );
    expect(createElement).toHaveBeenCalledWith("audio");

    expect(playback.stream).toBe(outputStream);
    expect(context.createGain).toHaveBeenCalledOnce();
    expect(limiter).toMatchObject({
      threshold: { value: PLAYBACK_LIMITER.threshold },
      ratio: { value: PLAYBACK_LIMITER.ratio },
    });
    expect(preGain.gain.value).toBe(PLAYBACK_PRE_GAIN);
    expect(source.connect).toHaveBeenCalledWith(preGain);
    expect(preGain.connect).toHaveBeenCalledWith(limiter);
    expect(limiter.connect).toHaveBeenCalledWith(destination);
    const keepAlive = vi.mocked(document.createElement).mock.results[0].value as HTMLAudioElement;
    expect(keepAlive.muted).toBe(true);
    expect(keepAlive.srcObject).toBe(input);

    playback.close();

    expect(keepAlive.srcObject).toBeNull();

    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(preGain.disconnect).toHaveBeenCalledOnce();
    expect(limiter.disconnect).toHaveBeenCalledOnce();
    expect(outputTrack.stop).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });

  it("guards the mic while the agent is audible and for a hold period afterwards", () => {
    const guard = new EchoGuard();
    expect(guard.update(false, 0, 0)).toBe(false);
    expect(guard.update(true, 0, 100)).toBe(true);
    expect(guard.update(false, ECHO_GUARD_OUTPUT_LEVEL * 2, 200)).toBe(true);
    expect(guard.update(false, 0, 200 + ECHO_GUARD_HOLD_MS - 1)).toBe(true);
    expect(guard.update(false, 0, 200 + ECHO_GUARD_HOLD_MS)).toBe(false);
    guard.update(true, 0, 1000);
    guard.reset();
    expect(guard.update(false, 0, 1001)).toBe(false);
  });

  it("interrupts an open VAD segment", () => {
    const vad = new AdaptiveVAD(true);
    for (let tick = 0; tick < 20; tick++) vad.update(0.03, tick * 50);
    [1050, 1100, 1150].forEach((now) => vad.update(0.22, now));
    expect(vad.interrupt()).toBe(true);
    expect(vad.interrupt()).toBe(false);
    expect(vad.update(0.02, 1200).speaking).toBe(false);
  });

  it("does not treat steady noisy-room ambience as speech", () => {
    const vad = new AdaptiveVAD(true);
    for (let tick = 0; tick < 200; tick++) {
      const decision = vad.update(0.05, tick * 50);
      expect(decision.event).toBeNull();
      expect(decision.speaking).toBe(false);
    }
  });

  it("detects near-field speech onset and ends the turn after its 2500ms hangover", () => {
    expect(VAD_SPEECH_HOLD_MS).toBe(2500);
    const vad = new AdaptiveVAD(true);
    for (let tick = 0; tick < 30; tick++) vad.update(0.05, tick * 50);

    const onset = [1550, 1600, 1650]
      .map((now) => vad.update(0.22, now).event)
      .filter(Boolean);
    expect(onset).toEqual(["start"]);

    for (let tick = 0; tick < 49; tick++) {
      const decision = vad.update(0.05, 1700 + tick * 50);
      expect(decision.event).toBeNull();
      expect(decision.speaking).toBe(true);
    }
    expect(vad.update(0.05, 4150).event).toBe("end");
  });

  it("keeps a speech segment open across thinking pauses shorter than 2500ms", () => {
    const vad = new AdaptiveVAD(true);
    for (let tick = 0; tick < 20; tick++) vad.update(0.03, tick * 50);

    expect(vad.update(0.22, 1050).event).toBeNull();
    expect(vad.update(0.22, 1100).event).toBeNull();
    expect(vad.update(0.22, 1150).event).toBe("start");

    // 1800ms pause (< 2500ms) -> segment stays open
    for (let now = 1200; now <= 2950; now += 50) {
      const decision = vad.update(0.02, now);
      expect(decision.event).toBeNull();
      expect(decision.speaking).toBe(true);
    }

    // Speaker resumes thinking out loud -> refreshes hold timer without re-emitting start
    const resume = vad.update(0.22, 3000);
    expect(resume.event).toBeNull();
    expect(resume.speaking).toBe(true);

    // Silence >= 2500ms from 3000ms -> emits end at 5500ms
    expect(vad.update(0.02, 5450).event).toBeNull();
    expect(vad.update(0.02, 5500).event).toBe("end");
  });
});
