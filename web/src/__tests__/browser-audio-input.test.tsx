import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  native: false,
  enumerateDevices: vi.fn(),
  getUserMedia: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mocks.native,
  },
}));

import { useBrowserAudioInput } from "@/hooks/useBrowserAudioInput";
import { BrowserAudioInputControl } from "@/components/BrowserAudioInputControl";

describe("browser audio input picker", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let state: ReturnType<typeof useBrowserAudioInput> | null = null;

  function Probe() {
    state = useBrowserAudioInput();
    return (
      <BrowserAudioInputControl
        available={state.browserInputAvailable}
        devices={state.browserInputDevices}
        selectedDeviceId={state.browserInputDeviceId}
        error={state.browserInputError}
        pending={state.browserInputPending}
        disabled={false}
        onChoose={() => void state?.chooseBrowserInput()}
        onSelect={state.setBrowserInputDevice}
      />
    );
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.native = false;
    mocks.enumerateDevices.mockReset().mockResolvedValue([]);
    mocks.getUserMedia.mockReset().mockResolvedValue({
      getTracks: () => [{ stop: vi.fn() }],
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: mocks.enumerateDevices,
        getUserMedia: mocks.getUserMedia,
      },
    });
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) act(() => root.unmount());
    container?.remove();
    Reflect.deleteProperty(navigator, "mediaDevices");
    window.localStorage.clear();
    vi.unstubAllGlobals();
    state = null;
  });

  it("requests microphone permission, lists devices, and remembers the chosen input", async () => {
    mocks.enumerateDevices
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { kind: "audioinput", deviceId: "ugreen-mic", label: "CM564 USB Audio MIC" },
      ]);
    await act(async () => {
      root.render(<Probe />);
      await Promise.resolve();
    });
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Choose microphone");

    await act(async () => state?.chooseBrowserInput());
    expect(mocks.getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Choose microphone");
    await act(async () => {
      container.querySelector("button")?.click();
    });
    const usbOption = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'))
      .find((button) => button.textContent === "CM564 USB Audio MIC");
    expect(usbOption).toBeDefined();
    await act(async () => usbOption?.click());
    expect(state?.browserInputDeviceId).toBe("ugreen-mic");
    expect(window.localStorage.getItem("voice.inputDeviceId")).toBe("ugreen-mic");
  });

  it("does not offer browser input selection on a native platform", async () => {
    mocks.native = true;
    await act(async () => root.render(<Probe />));
    expect(container.querySelector("button, select")).toBeNull();
  });
});
