"use client";

import { useState } from "react";
import { Mic } from "lucide-react";

interface BrowserAudioInputControlProps {
  available: boolean;
  devices: Array<{ deviceId: string; label: string }>;
  selectedDeviceId: string | null;
  error: string | null;
  pending: boolean;
  disabled: boolean;
  onChoose: () => void;
  onSelect: (deviceId: string | null) => void;
}

export function BrowserAudioInputControl({
  available,
  devices,
  selectedDeviceId,
  error,
  pending,
  disabled,
  onChoose,
  onSelect,
}: BrowserAudioInputControlProps) {
  const [open, setOpen] = useState(false);
  if (!available) return null;
  const selectedLabel = devices.find((device) => device.deviceId === selectedDeviceId)?.label;
  const label = selectedLabel ? `Microphone: ${selectedLabel}` : "Choose microphone";

  return (
    <>
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            if (devices.length > 0) setOpen((current) => !current);
            else onChoose();
          }}
          disabled={disabled || (pending && devices.length === 0)}
          aria-label={pending && devices.length === 0 ? "Finding microphones" : label}
          aria-expanded={devices.length > 0 ? open : undefined}
          title={disabled ? "End the call before changing the microphone" : label}
          className={`flex h-11 w-11 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
            selectedDeviceId
              ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
              : "border-slate-600/60 bg-slate-800/80 text-white hover:bg-slate-700"
          }`}
        >
          <Mic className="h-4 w-4" />
        </button>
        {open && devices.length > 0 && (
          <div
            role="menu"
            aria-label="Choose microphone input"
            className="absolute bottom-full left-0 z-30 mb-2 min-w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl"
          >
            <button
              type="button"
              role="menuitemradio"
              aria-checked={!selectedDeviceId}
              onClick={() => {
                onSelect(null);
                setOpen(false);
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
            >
              System default microphone
            </button>
            {devices.map((device) => (
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selectedDeviceId === device.deviceId}
                key={device.deviceId}
                onClick={() => {
                  onSelect(device.deviceId);
                  setOpen(false);
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
              >
                {device.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {pending && <span className="sr-only" role="status">Finding microphones</span>}
      {error && (
        <span role="alert" className="sr-only">
          Microphone selection error: {error}
        </span>
      )}
    </>
  );
}
