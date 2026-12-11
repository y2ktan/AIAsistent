"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  NativeAudioRoute,
  type AudioOutputRoute,
} from "@/lib/native-audio-route";

export function useNativeAudioRoute(active: boolean) {
  const [available, setAvailable] = useState(false);
  const [route, setRoute] = useState<AudioOutputRoute>("receiver");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pluginAvailableRef = useRef(false);
  const routeAvailableRef = useRef(false);
  const ownedOverride = useRef(false);
  const pendingRef = useRef(false);
  const mounted = useRef(false);
  const activeRef = useRef(false);
  const callEpoch = useRef(0);
  const invalidateCall = useCallback(() => {
    activeRef.current = false;
    callEpoch.current++;
  }, []);

  const updateRoute = useCallback((nextRoute: AudioOutputRoute) => {
    if (mounted.current) setRoute(nextRoute);
  }, []);

  const resetRoute = useCallback(async () => {
    if (!pluginAvailableRef.current || !ownedOverride.current) return;
    try {
      const result = await NativeAudioRoute.resetOutputRoute();
      ownedOverride.current = false;
      updateRoute(result.route);
      if (mounted.current) setError(null);
    } catch (reason) {
      if (mounted.current) {
        setError(reason instanceof Error ? reason.message : "Could not restore the system audio route.");
      }
    }
  }, [updateRoute]);

  useLayoutEffect(() => {
    activeRef.current = active;
    callEpoch.current++;
    if (!active) void resetRoute();
  }, [active, resetRoute]);

  useEffect(() => {
    mounted.current = true;
    const pluginAvailable = Capacitor.isPluginAvailable("AudioRoute");
    pluginAvailableRef.current = pluginAvailable;
    routeAvailableRef.current = false;
    setAvailable(false);
    if (!pluginAvailable) {
      return () => {
        mounted.current = false;
        invalidateCall();
      };
    }

    let activeEffect = true;
    let listener: Awaited<ReturnType<typeof NativeAudioRoute.addListener>> | null = null;
    void NativeAudioRoute.addListener("routeChanged", ({ route: nextRoute, available: routeAvailable, error: routeError }) => {
      if (!activeEffect) return;
      updateRoute(nextRoute);
      if (typeof routeAvailable === "boolean") {
        routeAvailableRef.current = pluginAvailable && routeAvailable;
        setAvailable(routeAvailableRef.current);
      }
      if (routeError) setError(routeError);
    }).then((handle) => {
      if (activeEffect) listener = handle;
      else void handle.remove();
    }).catch((reason: unknown) => {
      if (activeEffect) {
        setError(reason instanceof Error ? reason.message : "Could not monitor the audio route.");
      }
    });
    void NativeAudioRoute.getOutputRoute().then(({ route: nextRoute, available: routeAvailable }) => {
      if (activeEffect) {
        updateRoute(nextRoute);
        if (typeof routeAvailable === "boolean") {
          routeAvailableRef.current = pluginAvailable && routeAvailable;
          setAvailable(routeAvailableRef.current);
        }
      }
    }).catch((reason: unknown) => {
      if (activeEffect) {
        setError(reason instanceof Error ? reason.message : "Could not read the audio route.");
      }
    });

    return () => {
      activeEffect = false;
      mounted.current = false;
      invalidateCall();
      if (listener) void listener.remove();
      void resetRoute();
    };
  }, [invalidateCall, resetRoute, updateRoute]);

  const toggleRoute = useCallback(async () => {
    if (!routeAvailableRef.current || !activeRef.current || route === "external" || pendingRef.current) return;
    const nextRoute = route === "speaker" ? "receiver" : "speaker";
    const requestEpoch = callEpoch.current;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    try {
      const result = await NativeAudioRoute.setOutputRoute({ route: nextRoute });
      ownedOverride.current = result.route === "receiver" || result.route === "speaker";
      if (!mounted.current || !activeRef.current || callEpoch.current !== requestEpoch) {
        await resetRoute();
        return;
      }
      updateRoute(result.route);
    } catch (reason) {
      if (mounted.current) {
        setError(reason instanceof Error ? reason.message : "Could not change the audio route.");
      }
    } finally {
      pendingRef.current = false;
      if (mounted.current) setPending(false);
    }
  }, [resetRoute, route, updateRoute]);

  return {
    outputRouteAvailable: available,
    outputRoute: route,
    outputRouteError: error,
    outputRoutePending: pending,
    toggleOutputRoute: toggleRoute,
  };
}
