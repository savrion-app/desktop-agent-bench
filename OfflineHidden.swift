// Standalone disposable macOS smoke check. No product, provider or display capture.
// Compile with swiftc -parse-as-library -O. See .github/workflows/offline-matrix.yml for the job boundary.
import AppKit
import Foundation
import Dispatch
import Darwin

@main @MainActor
struct OfflineHidden {
    enum Outcome: String, Sendable {
        case denied, unavailable, windowState, editorUnavailable, initialSelection
        case insertMismatch, layoutUnavailable, layoutMismatch, commitMismatch
        case clockError, launchFailed, timedOut, interrupted, missingOutput
        case malformedOutput, childFailed, hiddenEditPassed
    }

    static func allowed(_ env: [String: String]) -> Bool {
        #if os(macOS) && (arch(arm64) || arch(x86_64))
        #if arch(arm64)
        let expectedArch = "ARM64"
        #else
        let expectedArch = "X64"
        #endif
        let repo = "savrion-app/desktop-agent-bench"
        let required = [
            "GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted",
            "RUNNER_OS": "macOS", "RUNNER_ARCH": expectedArch,
            "GITHUB_REPOSITORY": repo, "GITHUB_REF": "refs/heads/main",
            "GITHUB_WORKFLOW_REF": repo + "/.github/workflows/offline-matrix.yml@refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_JOB": "offline",
            "DAB_HIDDEN_SMOKE": "approved"
        ]
        return getuid() != 0 && CommandLine.arguments.count == 1 &&
            env["GITHUB_RUN_ID"]?.isEmpty == false &&
            required.allSatisfy { env[$0.key] == $0.value }
        #else
        return false
        #endif
    }

    static func probe() -> Outcome {
        func tick() -> UInt64 { DispatchTime.now().uptimeNanoseconds }
        let start = tick()
        let app = NSApplication.shared
        guard !app.isActive,
              app.activationPolicy() == .accessory || app.setActivationPolicy(.accessory),
              !app.isActive else { return .unavailable }
        let initialized = tick()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 100),
                              styleMask: [.titled], backing: .buffered, defer: true)
        window.isReleasedWhenClosed = false
        window.isRestorable = false
        window.isExcludedFromWindowsMenu = true
        defer { window.close() }
        func hidden() -> Bool {
            !app.isActive && !window.isVisible && !window.isKeyWindow && !window.isMainWindow
        }
        guard hidden(), let content = window.contentView else { return .windowState }
        let field = NSTextField(frame: NSRect(x: 20, y: 35, width: 360, height: 28))
        field.font = NSFont.systemFont(ofSize: 13)
        field.isEditable = true
        field.isSelectable = true
        content.addSubview(field)
        content.layoutSubtreeIfNeeded()
        let constructed = tick()
        guard hidden(), window.makeFirstResponder(field),
              let editor = field.currentEditor() as? NSTextView,
              editor.isFieldEditor, editor.isEditable else { return .editorUnavailable }
        let attached = tick()
        func editing(_ value: String, _ offset: Int) -> Bool {
            hidden() && field.currentEditor() === editor && editor.window === window &&
                window.firstResponder === editor && editor.string == value &&
                editor.selectedRange() == NSRange(location: offset, length: 0) &&
                !editor.hasMarkedText()
        }
        guard editing("", 0) else { return .initialSelection }
        let insertion = tick()
        editor.insertText("x", replacementRange: NSRange(location: 0, length: 0))
        let returned = tick()
        guard editing("x", 1) else { return .insertMismatch }
        guard let layout = editor.layoutManager, let container = editor.textContainer else {
            return .layoutUnavailable
        }
        layout.ensureLayout(for: container)
        let rect = layout.usedRect(for: container)
        guard rect.origin.x.isFinite, rect.origin.y.isFinite, rect.width.isFinite,
              rect.height.isFinite, rect.width > 0, rect.height > 0, editing("x", 1) else {
            return .layoutMismatch
        }
        let laidOut = tick()
        guard window.makeFirstResponder(nil), window.firstResponder === window,
              field.currentEditor() == nil, field.stringValue == "x", hidden() else {
            return .commitMismatch
        }
        let stamps = [start, initialized, constructed, attached, insertion, returned, laidOut, tick()]
        guard zip(stamps, stamps.dropFirst()).allSatisfy({ $0.0 <= $0.1 }) else {
            return .clockError
        }
        return .hiddenEditPassed
    }

    // The supervisor never initializes NSApplication. Only the child touches AppKit.
    static func supervise(_ env: [String: String]) -> Outcome {
        guard let executable = Bundle.main.executableURL else { return .launchFailed }
        let child = Process()
        child.executableURL = executable
        let keys = ["HOME", "PATH", "TMPDIR", "GITHUB_ACTIONS", "RUNNER_ENVIRONMENT",
                    "RUNNER_OS", "RUNNER_ARCH", "GITHUB_REPOSITORY", "GITHUB_REF",
                    "GITHUB_WORKFLOW_REF", "GITHUB_EVENT_NAME", "GITHUB_JOB",
                    "GITHUB_RUN_ID", "DAB_HIDDEN_SMOKE"]
        var clean = env.filter { keys.contains($0.key) }
        clean["DAB_HIDDEN_CHILD"] = "1"
        child.environment = clean
        child.standardInput = FileHandle.nullDevice
        child.standardError = FileHandle.nullDevice
        let pipe = Pipe()
        child.standardOutput = pipe
        let finished = DispatchSemaphore(value: 0)
        child.terminationHandler = { _ in finished.signal() }
        do { try child.run() } catch { return .launchFailed }
        if finished.wait(timeout: .now() + .seconds(10)) == .timedOut {
            if child.isRunning { child.terminate() }
            return .timedOut
        }
        guard child.terminationReason == .exit else { return .interrupted }
        let raw = pipe.fileHandleForReading.readDataToEndOfFile()
        guard !raw.isEmpty else { return .missingOutput }
        guard let outcome = Outcome.allCasesForChild.first(where: {
            raw == Data(($0.rawValue + "\n").utf8)
        }) else { return .malformedOutput }
        let expected: Int32 = outcome == .hiddenEditPassed ? 0 : 1
        return child.terminationStatus == expected ? outcome : .childFailed
    }

    static func main() {
        let env = ProcessInfo.processInfo.environment
        guard allowed(env) else { print(Outcome.denied.rawValue); exit(1) }
        let outcome: Outcome
        if env["DAB_HIDDEN_CHILD"] == "1" {
            // A second deadline also bounds direct invocation of the child branch.
            _ = alarm(12)
            outcome = probe()
        } else if env["DAB_HIDDEN_CHILD"] == nil {
            _ = alarm(15)
            outcome = supervise(env)
        } else {
            outcome = .denied
        }
        print(outcome.rawValue)
        exit(outcome == .hiddenEditPassed ? 0 : 1)
    }
}

extension OfflineHidden.Outcome {
    static let allCasesForChild: [Self] = [
        .unavailable, .windowState, .editorUnavailable, .initialSelection, .insertMismatch,
        .layoutUnavailable, .layoutMismatch, .commitMismatch, .clockError, .hiddenEditPassed
    ]
}
