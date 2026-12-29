import XCTest

/// Real touches from XCUITest on the range Slider. Each result is one line in the results file.
final class SliderTouchTests: XCTestCase {
  struct State: CustomStringConvertible {
    let line: String
    var description: String { line }
    func field(_ key: String) -> String {
      line.split(separator: " ").first { $0.hasPrefix(key + "=") }.map { String($0.dropFirst(key.count + 1)) } ?? "?"
    }
    func numbers(_ text: String) -> [Double] {
      text.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).split(separator: ",").compactMap { Double($0) }
    }
    var value: [Double] { numbers(field("V")) }
    var changes: Int { Int(field("C").split(separator: ":")[0]) ?? -1 }
    var lastChange: [Double] { numbers(String(field("C").split(separator: ":")[1])) }
    var ends: Int { Int(field("E").split(separator: ":")[0]) ?? -1 }
    var lastEnd: [Double] { numbers(String(field("E").split(separator: ":")[1])) }
  }

  var app: XCUIApplication!
  var low = CGPoint.zero
  var high = CGPoint.zero

  override func setUp() { continueAfterFailure = true }

  func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
  func state() -> State { State(line: element("log").label) }

  func open(_ scene: String, rtl: Bool = false) {
    app = XCUIApplication()
    app.launchArguments = ["-scene", scene, "-RCTI18nUtil_forceRTL", rtl ? "YES" : "NO"]
    app.launch()
    XCTAssertTrue(element("log").waitForExistence(timeout: 60), "the app shows its log")
    XCTAssertTrue(element("s-minimum").waitForExistence(timeout: 20), "the low thumb is an element")
    Thread.sleep(forTimeInterval: 1)
    let a = element("s-minimum").frame, b = element("s-maximum").frame
    low = CGPoint(x: a.midX, y: a.midY)
    high = CGPoint(x: b.midX, y: b.midY)
  }

  /// The screen point of a value, from the two thumbs at 20 and 60.
  func point(_ value: Double) -> CGPoint {
    let t = (value - 20) / 40
    return CGPoint(x: low.x + (high.x - low.x) * t, y: low.y + (high.y - low.y) * t)
  }
  func at(_ p: CGPoint) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: p.x, dy: p.y))
  }
  func drag(_ from: Double, _ to: Double) {
    at(point(from)).press(forDuration: 0.05, thenDragTo: at(point(to)), withVelocity: XCUIGestureVelocity(150), thenHoldForDuration: 0.2)
    Thread.sleep(forTimeInterval: 1)
  }
  func tap(_ p: CGPoint) {
    at(p).tap()
    Thread.sleep(forTimeInterval: 0.7)
  }
  func near(_ a: [Double], _ b: [Double], _ slack: Double = 2) -> Bool {
    a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) <= slack }
  }
  func shot(_ name: String) {
    guard let dir = ProcessInfo.processInfo.environment["CHECK_DIR"] else { return }
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
  }
  func check(_ name: String, _ ok: Bool, _ detail: String) {
    writeResult("touch", name, ok, detail)
    XCTAssertTrue(ok, "\(name): \(detail)")
  }

  func dragCases(_ id: String, _ layout: String, scene: String, rtl: Bool) {
    open(scene, rtl: rtl)
    let expected = scene == "vertical" ? low.y > high.y && abs(low.x - high.x) < 1 : rtl ? low.x > high.x : low.x < high.x
    check("\(id) \(layout): thumbs lie in the layout's direction", expected, "low \(low) high \(high) \(state())")
    shot("\(id)-\(layout)-start")
    drag(20, 40)
    var s = state()
    check("\(id) \(layout): drag low 20 to 40, high stays", near(s.value, [40, 60]) && s.value.last == 60 && s.ends == 1 && s.lastEnd == s.value, "\(s)")
    shot("\(id)-\(layout)-low")
    open(scene, rtl: rtl)
    drag(60, 80)
    s = state()
    check("\(id) \(layout): drag high 60 to 80, low stays", near(s.value, [20, 80]) && s.value.first == 20 && s.ends == 1 && s.lastEnd == s.value, "\(s)")
    open(scene, rtl: rtl)
    drag(20, 85)
    s = state()
    check("\(id) \(layout): low stops 5 steps before high", s.value == [55, 60] && s.ends == 1 && s.lastEnd == [55, 60], "\(s)")
    open(scene, rtl: rtl)
    drag(60, 5)
    s = state()
    check("\(id) \(layout): high stops 5 steps after low", s.value == [20, 25] && s.ends == 1 && s.lastEnd == [20, 25], "\(s)")
    shot("\(id)-\(layout)-high-stop")
  }

  func tapCases(_ layout: String, scene: String, rtl: Bool) {
    open(scene, rtl: rtl)
    for (name, thumb) in [("low", low), ("high", high)] {
      for off in [-8.0, 0, 8.0] {
        tap(CGPoint(x: thumb.x + (scene == "vertical" ? 0 : off), y: thumb.y + (scene == "vertical" ? off : 0)))
        let s = state()
        check("4 \(layout): tap on \(name) thumb, \(Int(off)) pt off center, does nothing", s.value == [20, 60] && s.changes == 0 && s.ends == 0, "\(s)")
      }
    }
    tap(point(85))
    var s = state()
    check("4 \(layout): tap beside at 85 moves high", near(s.value, [20, 85]) && s.value.first == 20 && s.ends == 1 && s.lastEnd == s.value, "\(s)")
    tap(point(45))
    s = state()
    check("4 \(layout): tap beside at 45 moves low", near(s.value, [45, 85]) && s.ends == 2 && s.lastEnd == s.value, "\(s)")
    shot("4-\(layout)")
  }

  func test1LeftToRight() { dragCases("1", "LTR", scene: "range", rtl: false) }
  func test2RightToLeft() { dragCases("2", "RTL", scene: "range", rtl: true) }
  func test3Vertical() { dragCases("3", "vertical", scene: "vertical", rtl: false) }
  func test4Tap() { tapCases("LTR", scene: "range", rtl: false) }
  func test4TapRightToLeft() { tapCases("RTL", scene: "range", rtl: true) }
  func test4TapVertical() { tapCases("vertical", scene: "vertical", rtl: false) }

  func test5Clamp() {
    open("clamp")
    drag(20, 3)
    let s = state()
    check("5: owner clamps low at 10", s.value == [10, 60] && s.ends == 1 && s.lastEnd == [10, 60] && (s.lastChange.first ?? 99) < 10, "\(s)")
    shot("5-clamp")
  }

  func test6Reject() {
    open("reject")
    drag(20, 40)
    let s = state()
    check("6: owner rejects the drag", s.value == [20, 60] && s.changes > 0 && s.ends == 1 && s.lastEnd == [20, 60], "\(s)")
    shot("6-reject")
  }

  func test7Tree() {
    open("range")
    let a = element("s-minimum"), b = element("s-maximum")
    let detail = "low '\(a.label)' = \(a.value ?? "nil"); high '\(b.label)' = \(b.value ?? "nil")"
    check("7: accessibility tree has two named thumbs with values", a.label.contains("Minimum value") && b.label.contains("Maximum value")
      && "\(a.value ?? "")" == "20" && "\(b.value ?? "")" == "60", detail)
  }
}
