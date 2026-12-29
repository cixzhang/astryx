import UIKit
import XCTest

/// Runs in the app's process and calls UIKit's own accessibility methods on the elements. This is not VoiceOver.
final class SliderAccessibilityTests: XCTestCase {
  override func setUp() { continueAfterFailure = true }

  func wait(_ seconds: TimeInterval) { RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds)) }

  func view(_ id: String) -> UIView? {
    func search(_ view: UIView) -> UIView? {
      if view.accessibilityIdentifier == id { return view }
      for child in view.subviews { if let found = search(child) { return found } }
      return nil
    }
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows { if let found = search(window) { return found } }
    }
    return nil
  }
  func open(_ scene: String, _ id: String) -> UIView? {
    UserDefaults.standard.set("none", forKey: "scene")
    wait(1)
    UserDefaults.standard.set(scene, forKey: "scene")
    for _ in 0..<120 {
      wait(0.5)
      if let found = view(id), log().hasPrefix("V=") { wait(1); return found }
    }
    return nil
  }
  func log() -> String { view("log")?.accessibilityLabel ?? "?" }
  func check(_ name: String, _ ok: Bool, _ detail: String) {
    writeResult("accessibility API", name, ok, detail)
    XCTAssertTrue(ok, "\(name): \(detail)")
  }
  func describe(_ v: UIView) -> String {
    "'\(v.accessibilityLabel ?? "nil")' value \(v.accessibilityValue ?? "nil") adjustable \(v.accessibilityTraits.contains(.adjustable)) element \(v.isAccessibilityElement)"
  }

  func test7Range() throws {
    let low = try XCTUnwrap(open("range", "s-minimum"))
    let high = try XCTUnwrap(view("s-maximum"))
    for (v, name, value) in [(low, "Minimum value", "20"), (high, "Maximum value", "60")] {
      check("7: \(name) is its own adjustable element", v.isAccessibilityElement && v.accessibilityTraits.contains(.adjustable)
        && (v.accessibilityLabel ?? "").contains(name) && v.accessibilityValue == value, describe(v))
    }
    low.accessibilityIncrement(); wait(0.7)
    check("7: increment low", log().hasPrefix("V=[21,60] C=1:[21,60] E=1:[21,60]"), log())
    low.accessibilityDecrement(); wait(0.7)
    check("7: decrement low", log().hasPrefix("V=[20,60] C=2:[20,60] E=2:[20,60]"), log())
    high.accessibilityIncrement(); wait(0.7)
    check("7: increment high", log().hasPrefix("V=[20,61] C=3:[20,61] E=3:[20,61]"), log())
    high.accessibilityDecrement(); wait(0.7)
    check("7: decrement high", log().hasPrefix("V=[20,60] C=4:[20,60] E=4:[20,60]"), log())
    for _ in 0..<40 { low.accessibilityIncrement(); wait(0.15) }
    wait(0.7)
    check("7: 40 increments stop low at its limit, 5 steps before high", log().hasPrefix("V=[55,60] C=39:[55,60] E=39:[55,60]"), log())
  }

  func test8NativeLate() throws {
    let slider = try XCTUnwrap(open("late", "late-native"))
    check("8: the control is a UISlider", slider is UISlider, "\(type(of: slider)) \(describe(slider))")
    slider.accessibilityIncrement(); wait(0.2)
    check("8: a late owner's increment reports 31 while 30 still shows", log().hasPrefix("V=30 ") && log().contains(" E=1:31 "), log())
    wait(1.2)
    check("8: then the value settles on 31, with one report", log().hasPrefix("V=31 ") && log().contains(" E=1:31 "), log())
  }
}
