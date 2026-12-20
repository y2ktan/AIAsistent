import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostedInterruptionControl } from "@/components/HostedInterruptionControl";

type Props = ComponentProps<typeof HostedInterruptionControl>;

describe("hosted interruption control", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const defaults: Props = {
    hosted: true,
    connected: true,
    agentState: "speaking",
    speakerEnabled: true,
    interruptionMuted: false,
    onInterrupt: vi.fn(),
  };

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });

  async function render(props: Partial<Props> = {}) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<HostedInterruptionControl {...defaults} {...props} />));
  }

  afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("offers a local-only tap fallback during a hosted agent reply", async () => {
    const onInterrupt = vi.fn();
    await render({ onInterrupt });
    const button = container.querySelector<HTMLButtonElement>(
      '[aria-label="Silence AI Reply Locally to Speak"]'
    );
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(false);
    expect(button?.title).toContain("ElevenLabs may continue generating");
    await act(async () => button?.click());
    expect(onInterrupt).toHaveBeenCalledOnce();
  });

  it.each([
    ["backend mode", { hosted: false }],
  ])("omits the hosted-only fallback for %s", async (_reason, props) => {
    await render(props);
    expect(container.querySelector('[aria-label="Silence AI Reply Locally to Speak"]')).toBeNull();
  });

  it.each([
    ["disconnected call", { connected: false }],
    ["agent listening", { agentState: "listening" }],
    ["speaker already muted", { speakerEnabled: false }],
    ["local interruption mute already active", { interruptionMuted: true }],
  ])("keeps the hosted fallback visible but disabled for %s", async (_reason, props) => {
    await render(props);
    const button = container.querySelector<HTMLButtonElement>(
      '[aria-label="Silence AI Reply Locally to Speak"]'
    );
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(true);
    expect(button?.className).toContain("opacity-40");
    await act(async () => button?.click());
    expect(defaults.onInterrupt).not.toHaveBeenCalled();
  });

  it("ignores brief agent-state changes but applies sustained changes", async () => {
    vi.useFakeTimers();
    await render();
    const button = container.querySelector<HTMLButtonElement>(
      '[aria-label="Silence AI Reply Locally to Speak"]'
    );

    await act(async () =>
      root.render(<HostedInterruptionControl {...defaults} agentState="listening" />)
    );
    await act(async () => vi.advanceTimersByTimeAsync(100));
    await act(async () =>
      root.render(<HostedInterruptionControl {...defaults} agentState="speaking" />)
    );
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(button?.disabled).toBe(false);

    await act(async () =>
      root.render(<HostedInterruptionControl {...defaults} agentState="listening" />)
    );
    await act(async () => vi.advanceTimersByTimeAsync(199));
    expect(button?.disabled).toBe(false);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(button?.disabled).toBe(true);
  });
});
