package com.aegis.voice;

import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

@CapacitorPlugin(name = "AudioRoute")
public class AudioRoutePlugin extends Plugin {
    private AudioManager audioManager;
    private AudioDeviceCallback deviceCallback;
    private boolean ownsRoute;
    private int originalMode = AudioManager.MODE_NORMAL;

    @Override
    public void load() {
        audioManager = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        deviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                notifyRouteChanged();
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                notifyRouteChanged();
            }
        };
        audioManager.registerAudioDeviceCallback(deviceCallback, new Handler(Looper.getMainLooper()));
    }

    @PluginMethod
    public void getOutputRoute(PluginCall call) {
        call.resolve(routeResult(currentRoute(), isHandset()));
    }

    @PluginMethod
    public void setOutputRoute(PluginCall call) {
        String requestedRoute = call.getString("route");
        if (!"receiver".equals(requestedRoute) && !"speaker".equals(requestedRoute)) {
            call.reject("Output route must be receiver or speaker.");
            return;
        }
        if (!isHandset()) {
            call.reject("Handset audio routing is only available on phones.");
            return;
        }
        try {
            String currentRoute = currentRoute();
            if ("external".equals(currentRoute)) {
                resetOwnedRoute();
                call.resolve(routeResult(currentRoute, true));
                return;
            }

            if (!ownsRoute) originalMode = audioManager.getMode();
            audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                AudioDeviceInfo target = findBuiltInDevice(requestedRoute);
                if (target == null || !audioManager.setCommunicationDevice(target)) {
                    restoreMode();
                    call.reject("The requested built-in audio route is unavailable.");
                    return;
                }
            } else {
                audioManager.setSpeakerphoneOn("speaker".equals(requestedRoute));
            }
            ownsRoute = true;
            String effectiveRoute = currentRoute();
            notifyRouteChanged();
            call.resolve(routeResult(effectiveRoute, true));
        } catch (RuntimeException error) {
            restoreMode();
            call.reject("Could not change the audio route.", error);
        }
    }

    @PluginMethod
    public void resetOutputRoute(PluginCall call) {
        try {
            resetOwnedRoute();
            call.resolve(routeResult(currentRoute(), isHandset()));
        } catch (RuntimeException error) {
            call.reject("Could not restore the system audio route.", error);
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            resetOwnedRoute();
        } catch (RuntimeException error) {
            android.util.Log.e("AudioRoutePlugin", "Could not restore the system audio route on destroy.", error);
        }
        if (audioManager != null && deviceCallback != null) {
            audioManager.unregisterAudioDeviceCallback(deviceCallback);
        }
    }

    private void resetOwnedRoute() {
        if (!ownsRoute || audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice();
        } else {
            audioManager.setSpeakerphoneOn(false);
        }
        restoreMode();
        ownsRoute = false;
    }

    private void restoreMode() {
        if (audioManager != null && audioManager.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
            audioManager.setMode(originalMode);
        }
    }

    private AudioDeviceInfo findBuiltInDevice(String route) {
        int targetType = "speaker".equals(route)
            ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
            : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
        List<AudioDeviceInfo> devices;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            devices = audioManager.getAvailableCommunicationDevices();
        } else {
            devices = java.util.Arrays.asList(audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS));
        }
        for (AudioDeviceInfo device : devices) {
            if (device.getType() == targetType) return device;
        }
        return null;
    }

    private boolean isHandset() {
        return findBuiltInDevice("receiver") != null
            && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
    }

    private String currentRoute() {
        if (hasExternalOutput()) return "external";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo device = audioManager.getCommunicationDevice();
            if (device == null) return "receiver";
            return routeForDevice(device);
        }
        if (audioManager.isWiredHeadsetOn() || audioManager.isBluetoothScoOn()) return "external";
        return audioManager.isSpeakerphoneOn() ? "speaker" : "receiver";
    }

    private boolean hasExternalOutput() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo communicationDevice = audioManager.getCommunicationDevice();
            if (communicationDevice != null) {
                int type = communicationDevice.getType();
                return type != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    && type != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
            }
        }
        if (audioManager.isWiredHeadsetOn() || audioManager.isBluetoothScoOn() || audioManager.isBluetoothA2dpOn()) {
            return true;
        }
        return false;
    }

    private String routeForDevice(AudioDeviceInfo device) {
        switch (device.getType()) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE:
                return "receiver";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "speaker";
            default:
                return "external";
        }
    }

    private JSObject routeResult(String route, boolean available) {
        JSObject result = new JSObject();
        result.put("route", route);
        result.put("available", available);
        return result;
    }

    private void notifyRouteChanged() {
        if (audioManager == null) return;
        String route = currentRoute();
        JSObject result = routeResult(route, isHandset());
        if ("external".equals(route) && ownsRoute) {
            try {
                resetOwnedRoute();
            } catch (RuntimeException error) {
                result.put("error", "Could not release the app's audio route for the connected device.");
            }
        }
        notifyListeners("routeChanged", result);
    }
}
