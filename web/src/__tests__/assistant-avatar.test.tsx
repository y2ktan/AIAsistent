import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantAvatar } from "@/components/AssistantAvatar";

describe("assistant avatar", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let nextFrame = 0;
  let frames: Map<number, FrameRequestCallback>;
  const getAudioEnergy = vi.fn(() => ({ micLevel: 0, speakerLevel: 0 }));

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    frames = new Map();
    nextFrame = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    getAudioEnergy.mockClear();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("moves its mouth with assistant output while speaking and identifies its current state", async () => {
    await act(async () => root.render(
      <AssistantAvatar state="speaking" getAudioEnergy={getAudioEnergy} />
    ));
    expect(container.querySelector('[aria-label="Assistant avatar, speaking"]')).not.toBeNull();

    await act(async () => {
      const [id, callback] = Array.from(frames.entries())[0];
      frames.delete(id);
      callback(70);
    });
    const mouth = container.querySelector<SVGEllipseElement>('[data-testid="assistant-mouth"]');
    const quietOpening = Number(mouth?.getAttribute("ry"));
    expect(quietOpening).toBeGreaterThan(0);

    getAudioEnergy.mockReturnValue({ micLevel: 0, speakerLevel: 0.3 });
    await act(async () => {
      const [id, callback] = Array.from(frames.entries())[0];
      frames.delete(id);
      callback(70);
    });
    const loudOpening = Number(mouth?.getAttribute("ry"));
    expect(loudOpening).toBeGreaterThan(quietOpening);

    await act(async () => root.render(
      <AssistantAvatar state="listening" getAudioEnergy={getAudioEnergy} />
    ));
    expect(container.querySelector('[aria-label="Assistant avatar, listening"]')).not.toBeNull();
    expect(frames.size).toBe(0);
  });
});
