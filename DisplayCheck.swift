// For the dedicated, disposable macos-15 hosted job only. No UI, screenshots or input.
import AppKit
import CoreGraphics
import Darwin
import Foundation

@main @MainActor
struct DisplayCheck {
    struct Area: Equatable {
        let frame: CGRect
        let visible: CGRect
        let scale: CGFloat

        var target: CGRect {
            // ADEMark uses a top-left origin. NSScreen coordinates start at bottom left.
            CGRect(x: frame.minX + 80, y: frame.maxY - 60 - 1000, width: 1600, height: 1000)
        }

        var fits: Bool {
            frame.width >= 1680 && frame.height >= 1060 &&
            frame.contains(target) && visible.contains(target)
        }
    }

    static func allowed() -> Bool {
        #if os(macOS) && arch(arm64)
        let e = ProcessInfo.processInfo.environment
        let repo = "savrion-app/desktop-agent-bench"
        return e["GITHUB_ACTIONS"] == "true" && e["RUNNER_ENVIRONMENT"] == "github-hosted" &&
            e["RUNNER_OS"] == "macOS" && e["RUNNER_ARCH"] == "ARM64" &&
            e["GITHUB_REPOSITORY"] == repo && e["GITHUB_REF"] == "refs/heads/main" &&
            e["GITHUB_EVENT_NAME"] == "workflow_dispatch" &&
            e["GITHUB_WORKFLOW_REF"] == repo + "/.github/workflows/mac-display-check.yml@refs/heads/main" &&
            e["GITHUB_JOB"] == "display" && e["BENCH_DISPOSABLE_DISPLAY"] == "public-hosted-opt-in" &&
            e["GITHUB_RUN_ID"]?.isEmpty == false && getuid() != 0 && CommandLine.arguments.count == 1
        #else
        return false
        #endif
    }

    static func same(_ lhs: CGDisplayMode, _ rhs: CGDisplayMode) -> Bool {
        lhs.ioDisplayModeID == rhs.ioDisplayModeID &&
        lhs.width == rhs.width && lhs.height == rhs.height &&
        lhs.pixelWidth == rhs.pixelWidth && lhs.pixelHeight == rhs.pixelHeight &&
        abs(lhs.refreshRate - rhs.refreshRate) < 0.001
    }

    static func eligible(_ mode: CGDisplayMode) -> Bool {
        mode.isUsableForDesktopGUI() && mode.width >= 1680 && mode.height >= 1060 &&
        abs(mode.refreshRate - 60) < 0.1
    }

    static func configure(_ id: CGDirectDisplayID, _ mode: CGDisplayMode) -> Bool {
        var transaction: CGDisplayConfigRef?
        guard CGBeginDisplayConfiguration(&transaction) == .success, let transaction else { return false }
        guard CGConfigureDisplayWithDisplayMode(transaction, id, mode, nil) == .success else {
            _ = CGCancelDisplayConfiguration(transaction)
            return false
        }
        // Never save to the login session or permanent preferences.
        return CGCompleteDisplayConfiguration(transaction, .forAppOnly) == .success
    }

    static func area(_ id: CGDirectDisplayID, _ mode: CGDisplayMode) -> Area? {
        let screens = NSScreen.screens
        guard screens.count == 1, let screen = screens.first,
              let number = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber,
              number.uint32Value == id, CGMainDisplayID() == id,
              let live = CGDisplayCopyDisplayMode(id), same(live, mode) else { return nil }
        let a = Area(frame: screen.frame, visible: screen.visibleFrame, scale: screen.backingScaleFactor)
        guard a.frame.origin == .zero, a.frame.width == CGFloat(mode.width),
              a.frame.height == CGFloat(mode.height), !a.visible.isEmpty,
              a.frame.contains(a.visible), a.scale.isFinite, a.scale > 0 else { return nil }
        return a
    }

    static func stable(_ id: CGDirectDisplayID, _ mode: CGDisplayMode) -> Area? {
        let started = ProcessInfo.processInfo.systemUptime
        var unchangedSince = started
        var last: Area?
        while ProcessInfo.processInfo.systemUptime - started < 5 {
            // Let AppKit receive changes before consulting the next visible frame.
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.1))
            let now = ProcessInfo.processInfo.systemUptime
            let current = area(id, mode)
            if current != last { last = current; unchangedSince = now }
            if let current, now - started >= 1, now - unchangedSince >= 0.5 { return current }
        }
        return nil
    }

    static func report(_ label: String, _ mode: CGDisplayMode, _ a: Area) {
        print(label, "points", mode.width, mode.height, "pixels", mode.pixelWidth, mode.pixelHeight,
              "Hz", mode.refreshRate, "scale", a.scale, "visible x y w h",
              a.visible.minX, a.visible.minY, a.visible.width, a.visible.height, "targetFits", a.fits)
    }

    static func probe() -> Int32 {
        guard allowed() else { print("Refused outside dedicated hosted job"); return 1 }
        _ = NSApplication.shared.setActivationPolicy(.prohibited)
        let id = CGMainDisplayID()
        var online: UInt32 = 0
        guard CGGetOnlineDisplayList(0, nil, &online) == .success, online == 1,
              let original = CGDisplayCopyDisplayMode(id),
              let before = stable(id, original) else { print("No stable single desktop"); return 2 }
        report("Before", original, before)
        if eligible(original) && before.fits { print("Already suitable. No change."); return 0 }

        guard let all = CGDisplayCopyAllDisplayModes(id, nil) as? [CGDisplayMode] else {
            print("No modes available"); return 2
        }
        // Prefer spare room for the Dock. Try one supported mode only.
        let candidates = all.filter { eligible($0) && !same($0, original) }
        guard let selected = candidates.max(by: {
            min($0.width - 1680, $0.height - 1060) < min($1.width - 1680, $1.height - 1060)
        }), area(id, original) == before else { print("No suitable change"); return 2 }

        var status: Int32 = 2
        do {
            // Leave this scope before returning so restoration can override a successful result.
            defer {
                if configure(id, original), let after = stable(id, original), after == before {
                    report("Restored", original, after)
                } else {
                    print("Restoration unconfirmed. Stop and discard this runner.")
                    status = 3
                }
            }
            if configure(id, selected), let active = stable(id, selected) {
                report("Trial", selected, active)
                if eligible(selected) && active.fits { status = 0 }
            } else {
                print("Mode switch or verification failed")
            }
        }
        return status
    }

    static func main() {
        let status = probe()
        print("Geometry check only. No capture, application or benchmark verified.")
        exit(status)
    }
}
