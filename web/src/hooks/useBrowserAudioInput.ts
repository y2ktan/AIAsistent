"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";

interface SelectableMediaDevices extends MediaDevices {
  enumerateDevices(): Promise<MediaDeviceInfo[]>;
}

const INPUT_DEVICE_STORAGE_KEY = "voice.inputDeviceId";

function getSelectableMediaDevices(): SelectableMediaDevices | null {
  if (typeof navigator === "undefined" || Capacitor.isNativePlatform()) return null;
  const devices = navigator.mediaDevices as SelectableMediaDevices | undefined;
  if (!devices?.enumerateDevices || !devices.getUserMedia) return null;
  return devices;
}

function readStoredDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(INPUT_DEVICE_STORAGE_KEY);
}

export function useBrowserAudioInput() {
  const [available, setAvailable] = useState(false);
  const [devices, setDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(readStoredDeviceId);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mounted = useRef(false);
  const pendingRef = useRef(false);

  const refreshDevices = useCallback(async () => {
    const mediaDevices = getSelectableMediaDevices();
    if (!mediaDevices) return;
    const found = await mediaDevices.enumerateDevices();
    const inputs = found
      .filter((device) => device.kind === "audioinput" && device.deviceId)
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Microphone ${index + 1}`,
      }));
    if (mounted.current) setDevices(inputs);
  }, []);

  useEffect(() => {
    mounted.current = true;
    setAvailable(getSelectableMediaDevices() !== null);
    const mediaDevices = getSelectableMediaDevices();
    const handleDeviceChange = () => {
      void refreshDevices().catch((reason: unknown) => {
        if (mounted.current) {
          setError(reason instanceof Error ? reason.message : "Could not list microphone devices.");
        }
      });
    };
    void refreshDevices().catch((reason: unknown) => {
      if (mounted.current) {
        setError(reason instanceof Error ? reason.message : "Could not list microphone devices.");
      }
    });
    mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);
    return () => {
      mounted.current = false;
      mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
    };
  }, [refreshDevices]);

  const chooseBrowserInput = useCallback(async () => {
    const mediaDevices = getSelectableMediaDevices();
    if (!mediaDevices || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    let stream: MediaStream | null = null;
    try {
      stream = await mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
      await refreshDevices();
    } catch (reason) {
      stream?.getTracks().forEach((track) => track.stop());
      if (mounted.current) {
        setError(reason instanceof Error ? reason.message : "Could not access microphone devices.");
      }
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  }, [refreshDevices]);

  const setBrowserInputDevice = useCallback((deviceId: string | null) => {
    if (deviceId && !devices.some((device) => device.deviceId === deviceId)) return;
    if (deviceId) window.localStorage.setItem(INPUT_DEVICE_STORAGE_KEY, deviceId);
    else window.localStorage.removeItem(INPUT_DEVICE_STORAGE_KEY);
    setSelectedDeviceId(deviceId);
    setError(null);
  }, [devices]);

  return {
    browserInputAvailable: available,
    browserInputDevices: devices,
    browserInputDeviceId: selectedDeviceId,
    browserInputError: error,
    browserInputPending: pending,
    chooseBrowserInput,
    setBrowserInputDevice,
  };
}
