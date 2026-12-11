import UIKit
import Capacitor
import AVFAudio

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }
}

@objc(AudioRoutePlugin)
public class AudioRoutePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AudioRoutePlugin"
    public let jsName = "AudioRoute"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getOutputRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setOutputRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetOutputRoute", returnType: CAPPluginReturnPromise)
    ]

    private var routeObserver: NSObjectProtocol?
    private var ownsRouteOverride = false

    private var isHandset: Bool {
        UIDevice.current.userInterfaceIdiom == .phone
    }

    @objc override public func load() {
        routeObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] _ in
            self?.notifyRouteChanged()
        }
    }

    deinit {
        if let routeObserver {
            NotificationCenter.default.removeObserver(routeObserver)
        }
        if ownsRouteOverride {
            do {
                try AVAudioSession.sharedInstance().overrideOutputAudioPort(.none)
            } catch {
                NSLog("AudioRoutePlugin could not restore the system audio route: %@", error.localizedDescription)
            }
        }
    }

    @objc public func getOutputRoute(_ call: CAPPluginCall) {
        call.resolve(["route": effectiveRoute(), "available": isHandset])
    }

    @objc public func setOutputRoute(_ call: CAPPluginCall) {
        guard let route = call.getString("route"), route == "receiver" || route == "speaker" else {
            call.reject("Output route must be receiver or speaker.")
            return
        }
        guard isHandset else {
            call.reject("Handset audio routing is only available on iPhone.")
            return
        }
        if hasExternalOutput() {
            do {
                try releaseOwnedOverride()
            } catch {
                call.reject("Could not release the app's audio route for the connected device.", nil, error)
                return
            }
            call.resolve(["route": "external", "available": true])
            return
        }
        do {
            try AVAudioSession.sharedInstance().overrideOutputAudioPort(
                route == "speaker" ? .speaker : .none
            )
            ownsRouteOverride = true
            call.resolve(["route": effectiveRoute(), "available": true])
        } catch {
            call.reject("Could not change the audio route.", nil, error)
        }
    }

    @objc public func resetOutputRoute(_ call: CAPPluginCall) {
        do {
            try releaseOwnedOverride()
            call.resolve(["route": effectiveRoute(), "available": isHandset])
        } catch {
            call.reject("Could not restore the system audio route.", nil, error)
        }
    }

    private func hasExternalOutput() -> Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { output in
            switch output.portType {
            case .headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .usbAudio, .lineOut, .carAudio:
                return true
            default:
                return false
            }
        }
    }

    private func effectiveRoute() -> String {
        if hasExternalOutput() { return "external" }
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        if outputs.contains(where: { $0.portType == .builtInSpeaker }) { return "speaker" }
        if outputs.contains(where: { $0.portType == .builtInReceiver }) { return "receiver" }
        return "unknown"
    }

    private func notifyRouteChanged() {
        var event: [String: Any] = ["route": effectiveRoute(), "available": isHandset]
        if hasExternalOutput() {
            do {
                try releaseOwnedOverride()
            } catch {
                event["error"] = "Could not release the app's audio route for the connected device."
            }
        }
        notifyListeners("routeChanged", data: event)
    }

    private func releaseOwnedOverride() throws {
        guard ownsRouteOverride else { return }
        ownsRouteOverride = false
        do {
            try AVAudioSession.sharedInstance().overrideOutputAudioPort(.none)
        } catch {
            ownsRouteOverride = true
            throw error
        }
    }
}

extension AppDelegate {
    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
