import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: false,
  selectAudioOutput: vi.fn(async () => ({
    deviceId: "speaker-output",
    label: "Phone speaker",
  })),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mocks.native,
    isPluginAvailable: () => false,
  },
  registerPlugin: () => ({}),
}));

import { useBrowserAudioOutput } from "@/hooks/useBrowserAudioOutput";
import { BrowserAudioOutputControl } from "@/components/BrowserAudioOutputControl";

describe("browser audio output picker", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let state: ReturnType<typeof useBrowserAudioOutput> | null = null;
  let setSinkId: ReturnType<typeof vi.fn>;
  let originalMediaDevices: PropertyDescriptor | undefined;
  let originalSetSinkId: PropertyDescriptor | undefined;

  function Probe({ active }: { active: boolean }) {
    state = useBrowserAudioOutput(active);
    return (
      <>
        <audio data-voice-output />
        <BrowserAudioOutputControl
          available={state.browserOutputAvailable}
          selectedDevice={state.browserOutputDevice}
          error={state.browserOutputError}
          pending={state.browserOutputPending}
          onChoose={() => void state?.chooseBrowserOutput()}
        />
      </>
    );
  }

  function createRootForTest() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }

  function enableBrowserOutputApi() {
    originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    originalSetSinkId = Object.getOwnPropertyDescriptor(HTMLAudioElement.prototype, "setSinkId");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { selectAudioOutput: mocks.selectAudioOutput },
    });
    setSinkId = vi.fn(async () => {});
    Object.defineProperty(HTMLAudioElement.prototype, "setSinkId", {
      configurable: true,
      value: setSinkId,
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.native = false;
    mocks.selectAudioOutput.mockReset().mockResolvedValue({
      deviceId: "speaker-output",
      label: "Phone speaker",
    });
    enableBrowserOutputApi();
  });

  afterEach(() => {
    if (root) act(() => root.unmount());
    container?.remove();
    if (originalMediaDevices) Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
    else Reflect.deleteProperty(navigator, "mediaDevices");
    if (originalSetSinkId) Object.defineProperty(HTMLAudioElement.prototype, "setSinkId", originalSetSinkId);
    else Reflect.deleteProperty(HTMLAudioElement.prototype, "setSinkId");
    vi.unstubAllGlobals();
    state = null;
  });

  it("prompts for an output and applies it to voice audio, then restores default on call end", async () => {
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    expect(state?.browserOutputAvailable).toBe(true);

    await act(async () => state?.chooseBrowserOutput());
    expect(mocks.selectAudioOutput).toHaveBeenCalledOnce();
    expect(setSinkId).toHaveBeenCalledWith("speaker-output");
    expect(state?.browserOutputDevice).toBe("Phone speaker");

    await act(async () => root.render(<Probe active={false} />));
    expect(setSinkId).toHaveBeenLastCalledWith("");
    expect(state?.browserOutputDevice).toBeNull();
  });

  it("applies a selected device to a hosted audio element added later", async () => {
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    await act(async () => state?.chooseBrowserOutput());

    const hostedAudio = document.createElement("audio");
    hostedAudio.autoplay = true;
    Object.defineProperty(hostedAudio, "srcObject", { configurable: true, value: {} });
    await act(async () => {
      document.body.appendChild(hostedAudio);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(setSinkId).toHaveBeenLastCalledWith("speaker-output");
    hostedAudio.remove();
  });

  it("restores original output when applying a selected device fails", async () => {
    createRootForTest();
    setSinkId.mockRejectedValueOnce(new Error("sink denied"));
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    const audio = container.querySelector("audio");
    expect(audio).not.toBeNull();
    Object.defineProperty(audio, "sinkId", { configurable: true, value: "original-output" });

    await act(async () => state?.chooseBrowserOutput());
    expect(setSinkId).toHaveBeenNthCalledWith(1, "speaker-output");
    expect(setSinkId).toHaveBeenNthCalledWith(2, "original-output");
    expect(state?.browserOutputDevice).toBeNull();
    expect(state?.browserOutputError).toBe("sink denied");
  });

  it("does not apply an output if the call ends while the browser picker is open", async () => {
    let resolveDevice: ((device: { deviceId: string; label: string }) => void) | undefined;
    mocks.selectAudioOutput.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveDevice = resolve;
      }),
    );
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });

    let request: Promise<void> | undefined;
    await act(async () => {
      request = state?.chooseBrowserOutput();
      await Promise.resolve();
    });
    await act(async () => root.render(<Probe active={false} />));
    await act(async () => {
      resolveDevice?.({ deviceId: "speaker-output", label: "Phone speaker" });
      await request;
    });
    expect(setSinkId).not.toHaveBeenCalled();
    expect(state?.browserOutputDevice).toBeNull();
  });

  it("does not offer the picker when browser APIs are missing or running natively", async () => {
    createRootForTest();
    Reflect.deleteProperty(HTMLAudioElement.prototype, "setSinkId");
    await act(async () => root.render(<Probe active />));
    expect(state?.browserOutputAvailable).toBe(false);
    expect(container.querySelector("button")).toBeNull();

    Object.defineProperty(HTMLAudioElement.prototype, "setSinkId", {
      configurable: true,
      value: setSinkId,
    });
    mocks.native = true;
    await act(async () => root.render(<Probe active />));
    expect(state?.browserOutputAvailable).toBe(false);
  });

  it("surfaces picker errors and clearly labels the best-effort control", async () => {
    createRootForTest();
    mocks.selectAudioOutput.mockRejectedValueOnce(new Error("selection blocked"));
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    await act(async () => state?.chooseBrowserOutput());
    expect(state?.browserOutputError).toBe("selection blocked");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("selection blocked");
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Choose audio output (best effort)");
  });
});
