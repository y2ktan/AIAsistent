import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  available: true,
  native: false,
  listener: null as null | ((result: { route: "receiver" | "speaker" | "external" | "unknown" }) => void),
  addListener: vi.fn(async (_event: string, callback: (result: { route: "receiver" | "speaker" | "external" | "unknown" }) => void) => {
    mocks.listener = callback;
    return { remove: vi.fn() };
  }),
  getOutputRoute: vi.fn(async () => ({ route: "receiver" as const, available: true })),
  setOutputRoute: vi.fn(async ({ route }: { route: "receiver" | "speaker" }) => ({ route })),
  resetOutputRoute: vi.fn(async () => ({ route: "receiver" as const })),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mocks.native,
    isPluginAvailable: () => mocks.available,
  },
  registerPlugin: () => ({
    addListener: mocks.addListener,
    getOutputRoute: mocks.getOutputRoute,
    setOutputRoute: mocks.setOutputRoute,
    resetOutputRoute: mocks.resetOutputRoute,
  }),
}));

import { useNativeAudioRoute } from "@/hooks/useNativeAudioRoute";
import { NativeOutputRouteControl } from "@/components/NativeOutputRouteControl";

describe("native audio route", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let state: ReturnType<typeof useNativeAudioRoute> | null = null;

  function Probe({ active }: { active: boolean }) {
    state = useNativeAudioRoute(active);
    return <span>{state.outputRoute}</span>;
  }

  function createRootForTest() {
    container = document.createElement("div");
    root = createRoot(container);
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });

  afterEach(() => {
    if (root) act(() => root.unmount());
    vi.unstubAllGlobals();
    state = null;
    mocks.available = true;
    mocks.native = false;
    mocks.listener = null;
    mocks.addListener.mockClear();
    mocks.getOutputRoute.mockClear();
    mocks.setOutputRoute.mockReset().mockImplementation(async ({ route }) => ({ route }));
    mocks.resetOutputRoute.mockClear();
  });

  it("switches the native route and restores it when the call ends", async () => {
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });

    expect(state?.outputRouteAvailable).toBe(true);
    await act(async () => state?.toggleOutputRoute());
    expect(mocks.setOutputRoute).toHaveBeenCalledWith({ route: "speaker" });
    expect(state?.outputRoute).toBe("speaker");

    await act(async () => root.render(<Probe active={false} />));
    expect(mocks.resetOutputRoute).toHaveBeenCalledTimes(1);
    expect(state?.outputRoute).toBe("receiver");
  });

  it("keeps an external route selected and surfaces route failures", async () => {
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    act(() => mocks.listener?.({ route: "external" }));
    expect(state?.outputRoute).toBe("external");
    await act(async () => state?.toggleOutputRoute());
    expect(mocks.setOutputRoute).not.toHaveBeenCalled();

    act(() => mocks.listener?.({ route: "receiver" }));
    mocks.setOutputRoute.mockRejectedValueOnce(new Error("route denied"));
    await act(async () => state?.toggleOutputRoute());
    expect(state?.outputRouteError).toBe("route denied");
  });

  it("releases an app-owned route when the voice view unmounts", async () => {
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    await act(async () => state?.toggleOutputRoute());

    await act(async () => root.unmount());
    expect(mocks.resetOutputRoute).toHaveBeenCalledTimes(1);
  });

  it("cleans up if a route request finishes after the call ends", async () => {
    let resolveRoute: ((result: { route: "receiver" | "speaker" }) => void) | undefined;
    mocks.setOutputRoute.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveRoute = resolve;
      }),
    );
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });

    await act(async () => {
      const request = state?.toggleOutputRoute();
      await Promise.resolve();
      root.render(<Probe active={false} />);
      resolveRoute?.({ route: "speaker" });
      await request;
    });
    expect(mocks.resetOutputRoute).toHaveBeenCalledTimes(1);
  });

  it("does not enable the bridge in a browser", async () => {
    mocks.available = false;
    createRootForTest();
    await act(async () => root.render(<Probe active />));
    expect(state?.outputRouteAvailable).toBe(false);
    expect(mocks.getOutputRoute).not.toHaveBeenCalled();
  });

  it("hides route switching on non-handset native devices", async () => {
    mocks.getOutputRoute.mockResolvedValueOnce({ route: "receiver", available: false });
    createRootForTest();
    await act(async () => {
      root.render(<Probe active />);
      await Promise.resolve();
    });
    expect(state?.outputRouteAvailable).toBe(false);
    await act(async () => state?.toggleOutputRoute());
    expect(mocks.setOutputRoute).not.toHaveBeenCalled();
  });

  it("exposes accessible route labels and route errors", () => {
    createRootForTest();
    act(() => root.render(
      <NativeOutputRouteControl available={false} route="receiver" error={null} pending={false} onToggle={vi.fn()} />,
    ));
    expect(container.querySelector("button")).toBeNull();

    act(() => root.render(
      <NativeOutputRouteControl available route="speaker" error="route denied" pending={false} onToggle={vi.fn()} />,
    ));
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Switch to handset receiver");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("route denied");

    act(() => root.render(
      <NativeOutputRouteControl available route="receiver" error={null} pending={false} onToggle={vi.fn()} />,
    ));
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe("Switch to loudspeaker");
  });
});
