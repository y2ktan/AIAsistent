import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type AudioOutputRoute = "receiver" | "speaker" | "external" | "unknown";

export interface AudioRouteResult {
  route: AudioOutputRoute;
  available?: boolean;
  error?: string;
}

export interface NativeAudioRoutePlugin {
  getOutputRoute(): Promise<AudioRouteResult>;
  setOutputRoute(options: { route: "receiver" | "speaker" }): Promise<AudioRouteResult>;
  resetOutputRoute(): Promise<AudioRouteResult>;
  addListener(
    eventName: "routeChanged",
    listenerFunc: (result: AudioRouteResult) => void,
  ): Promise<PluginListenerHandle>;
}

export const NativeAudioRoute = registerPlugin<NativeAudioRoutePlugin>("AudioRoute");
