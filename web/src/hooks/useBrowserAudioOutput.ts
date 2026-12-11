"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";

interface SelectableMediaDevices extends MediaDevices {
  selectAudioOutput?: () => Promise<MediaDeviceInfo>;
}

interface SinkableAudioElement extends HTMLAudioElement {
  setSinkId(deviceId: string): Promise<void>;
}

function getSelectableMediaDevices(): SelectableMediaDevices | null {
  if (typeof navigator === "undefined" || Capacitor.isNativePlatform()) return null;
  const devices = navigator.mediaDevices as SelectableMediaDevices | undefined;
  const audioPrototype = typeof HTMLAudioElement === "undefined"
    ? null
    : HTMLAudioElement.prototype as HTMLAudioElement & { setSinkId?: unknown };
  if (!devices?.selectAudioOutput || typeof audioPrototype?.setSinkId !== "function") return null;
  return devices;
}

function getVoiceAudioElements(): SinkableAudioElement[] {
  if (typeof document === "undefined") return [];
  return Array.from(document.querySelectorAll("audio")).filter((audio): audio is SinkableAudioElement => (
    typeof (audio as SinkableAudioElement).setSinkId === "function"
    && (audio.hasAttribute("data-voice-output") || (audio.autoplay && audio.srcObject !== null))
  ));
}

export function useBrowserAudioOutput(active: boolean) {
  const [available, setAvailable] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<{ deviceId: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const selectedDeviceRef = useRef<string | null>(null);
  const activeRef = useRef(active);
  const mounted = useRef(false);
  const pendingRef = useRef(false);
  const selectionRequest = useRef<Promise<void> | null>(null);
  const originalSinkIds = useRef(new Map<SinkableAudioElement, string>());

  const applyOutputDevice = useCallback(async (deviceId: string) => {
    const audioElements = getVoiceAudioElements();
    for (const audio of audioElements) {
      if (!originalSinkIds.current.has(audio)) originalSinkIds.current.set(audio, audio.sinkId || "");
    }
    const applyResults = await Promise.allSettled(audioElements.map((audio) => audio.setSinkId(deviceId)));
    const applyFailure = applyResults.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (applyFailure) {
      const restoreResults = await Promise.allSettled(
        [...originalSinkIds.current].map(([audio, sinkId]) => audio.setSinkId(sinkId)),
      );
      if (restoreResults.every((result) => result.status === "fulfilled")) {
        originalSinkIds.current.clear();
        selectedDeviceRef.current = null;
      }
      const message = applyFailure.reason instanceof Error
        ? applyFailure.reason.message
        : "Could not apply the selected audio output.";
      if (restoreResults.some((result) => result.status === "rejected")) {
        throw new Error(`${message} Some audio outputs could not be restored.`);
      }
      throw applyFailure.reason;
    }
  }, []);

  const resetOutputDevice = useCallback(async () => {
    const request = selectionRequest.current;
    if (request) await request.catch(() => {});
    if (!selectedDeviceRef.current && originalSinkIds.current.size === 0) return;
    try {
      const entries = [...originalSinkIds.current];
      const results = await Promise.allSettled(entries.map(([audio, sinkId]) => audio.setSinkId(sinkId)));
      const failures = results.flatMap((result, index) => (
        result.status === "rejected" ? [entries[index]?.[0]] : []
      ));
      for (let index = 0; index < results.length; index++) {
        if (results[index]?.status === "fulfilled") {
          const audio = entries[index]?.[0];
          if (audio) originalSinkIds.current.delete(audio);
        }
      }
      if (failures.length > 0) {
        throw new Error("Some audio outputs could not be restored to their original devices.");
      }
      selectedDeviceRef.current = null;
      if (mounted.current) {
        setSelectedDevice(null);
        setError(null);
      }
    } catch (reason) {
      if (mounted.current) {
        setError(reason instanceof Error ? reason.message : "Could not restore the browser's default audio output.");
      }
    }
  }, []);

  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    mounted.current = true;
    setAvailable(getSelectableMediaDevices() !== null);
    return () => {
      mounted.current = false;
      activeRef.current = false;
      void resetOutputDevice();
    };
  }, [resetOutputDevice]);

  useEffect(() => {
    const selectedDeviceId = selectedDevice?.deviceId;
    if (!active || !selectedDeviceId) return;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          const audioElements = [
            ...(node instanceof HTMLAudioElement ? [node] : []),
            ...Array.from(node.querySelectorAll("audio")),
          ];
          for (const audio of audioElements) {
            if (audio.hasAttribute("data-voice-output") || (audio.autoplay && audio.srcObject !== null)) {
              const output = audio as SinkableAudioElement;
              if (!originalSinkIds.current.has(output)) {
                originalSinkIds.current.set(output, output.sinkId || "");
              }
              void output.setSinkId(selectedDeviceId).catch((reason: unknown) => {
                if (mounted.current) {
                  setError(reason instanceof Error ? reason.message : "Could not apply the selected audio output.");
                }
              });
            }
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [active, selectedDevice?.deviceId]);

  useEffect(() => {
    if (!active) void resetOutputDevice();
  }, [active, resetOutputDevice]);

  const chooseOutputDevice = useCallback(async () => {
    const devices = getSelectableMediaDevices();
    const selectAudioOutput = devices?.selectAudioOutput;
    if (!selectAudioOutput || !activeRef.current || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    try {
      const device = await selectAudioOutput();
      if (!activeRef.current) return;
      selectedDeviceRef.current = device.deviceId;
      const applying = applyOutputDevice(device.deviceId);
      selectionRequest.current = applying;
      try {
        await applying;
      } catch (reason) {
        selectedDeviceRef.current = null;
        throw reason;
      }
      if (mounted.current && activeRef.current) {
        setSelectedDevice({
          deviceId: device.deviceId,
          label: device.label || "Selected device",
        });
      }
    } catch (reason) {
      if (mounted.current && activeRef.current) {
        if (!selectedDeviceRef.current) setSelectedDevice(null);
        setError(reason instanceof Error ? reason.message : "Could not select a browser audio output.");
      }
    } finally {
      selectionRequest.current = null;
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  }, [applyOutputDevice]);

  return {
    browserOutputAvailable: available,
    browserOutputDevice: selectedDevice?.label ?? null,
    browserOutputError: error,
    browserOutputPending: pending,
    chooseBrowserOutput: chooseOutputDevice,
  };
}
