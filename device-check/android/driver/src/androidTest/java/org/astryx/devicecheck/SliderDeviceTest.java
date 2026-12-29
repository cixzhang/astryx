package org.astryx.devicecheck;

import static org.junit.Assert.assertTrue;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Log;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.FixMethodOrder;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.MethodSorters;

/** Injected touches and accessibility-node actions on the range Slider, from a separate process. Not TalkBack. */
@RunWith(AndroidJUnit4.class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
public class SliderDeviceTest {
  private static final String APP = "com.example.rncishell";
  private UiDevice device;
  private UiAutomation automation;
  private double density;
  private double lowX, lowY, highX, highY;
  private final List<String> failures = new ArrayList<>();

  private static class State {
    final String line;
    State(String line) { this.line = line; }
    String field(String key) {
      for (String part : line.split(" ")) if (part.startsWith(key + "=")) return part.substring(key.length() + 1);
      return "?:?";
    }
    static double[] numbers(String text) {
      String bare = text.replace("[", "").replace("]", "");
      String[] parts = bare.split(",");
      double[] out = new double[parts.length];
      for (int i = 0; i < parts.length; i++) {
        try { out[i] = Double.parseDouble(parts[i]); } catch (NumberFormatException e) { out[i] = Double.NaN; }
      }
      return out;
    }
    double[] value() { return numbers(field("V")); }
    int count(String key) { try { return Integer.parseInt(field(key).split(":")[0]); } catch (NumberFormatException e) { return -1; } }
    double[] last(String key) { return numbers(field(key).split(":")[1]); }
  }

  @Before
  public void setUp() throws Exception {
    device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
    automation = InstrumentationRegistry.getInstrumentation().getUiAutomation();
    AccessibilityServiceInfo info = automation.getServiceInfo();
    info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS | AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
    automation.setServiceInfo(info);
    density = InstrumentationRegistry.getInstrumentation().getContext().getResources().getDisplayMetrics().density;
  }

  private AccessibilityNodeInfo find(AccessibilityNodeInfo node, String id) {
    if (node == null) return null;
    String name = node.getViewIdResourceName();
    if (name != null && (name.equals(id) || name.endsWith("/" + id))) return node;
    for (int i = 0; i < node.getChildCount(); i++) {
      AccessibilityNodeInfo found = find(node.getChild(i), id);
      if (found != null) return found;
    }
    return null;
  }
  private AccessibilityNodeInfo node(String id) {
    automation.clearCache();
    return find(automation.getRootInActiveWindow(), id);
  }
  private State state() {
    AccessibilityNodeInfo log = node("log");
    return new State(log == null ? "?" : String.valueOf(log.getContentDescription()));
  }

  private void launch(String scene) throws Exception {
    device.executeShellCommand("am force-stop " + APP);
    device.executeShellCommand("am start -W -n " + APP + "/.MainActivity -a android.intent.action.VIEW -d slider://" + scene);
    long end = SystemClock.uptimeMillis() + 60000;
    while (SystemClock.uptimeMillis() < end && (node("log") == null || node("s-minimum") == null)) SystemClock.sleep(500);
    SystemClock.sleep(1500);
  }
  private void open(String scene) throws Exception {
    launch(scene);
    AccessibilityNodeInfo low = node("s-minimum"), high = node("s-maximum");
    if (low == null || high == null) {
      dump(automation.getRootInActiveWindow(), "");
      throw new AssertionError("no thumbs in the accessibility tree for " + scene);
    }
    Rect a = new Rect(), b = new Rect();
    low.getBoundsInScreen(a);
    high.getBoundsInScreen(b);
    lowX = a.exactCenterX(); lowY = a.exactCenterY();
    highX = b.exactCenterX(); highY = b.exactCenterY();
  }
  private void dump(AccessibilityNodeInfo node, String indent) {
    if (node == null) return;
    Log.i("SLIDER", "TREE " + indent + node.getClassName() + " id=" + node.getViewIdResourceName() + " desc=" + node.getContentDescription() + " text=" + node.getText());
    for (int i = 0; i < node.getChildCount(); i++) dump(node.getChild(i), indent + "  ");
  }
  private void setDirection(boolean isRtl) throws Exception {
    launch(isRtl ? "force-rtl" : "force-ltr");
    SystemClock.sleep(1500);
  }

  private int x(double value) { return (int) Math.round(lowX + (highX - lowX) * (value - 20) / 40); }
  private int y(double value) { return (int) Math.round(lowY + (highY - lowY) * (value - 20) / 40); }
  private void drag(double from, double to) {
    device.swipe(x(from), y(from), x(to), y(to), 100);
    SystemClock.sleep(1200);
  }
  private void tap(double px, double py) {
    device.click((int) Math.round(px), (int) Math.round(py));
    SystemClock.sleep(900);
  }
  private static boolean near(double[] a, double slack, double... b) {
    if (a.length != b.length) return false;
    for (int i = 0; i < a.length; i++) if (!(Math.abs(a[i] - b[i]) <= slack)) return false;
    return true;
  }
  private void check(String kind, String name, boolean ok, String detail) {
    Log.i("SLIDER", "RESULT | android | " + kind + " | " + (ok ? "PASS" : "FAIL") + " | " + name + " | " + detail);
    if (!ok) failures.add(name + ": " + detail);
  }
  private void touch(String name, boolean ok, State s) { check("touch", name, ok, s.line); }
  private void shot(String name) throws Exception { device.executeShellCommand("screencap -p /sdcard/Download/" + name + ".png"); }
  private void finish() { assertTrue(failures.toString(), failures.isEmpty()); }

  private void dragCases(String id, String layout, String scene, boolean isRtl) throws Exception {
    boolean isVertical = scene.equals("vertical");
    open(scene);
    boolean expected = isVertical ? lowY > highY && Math.abs(lowX - highX) <= 2 : isRtl ? lowX > highX : lowX < highX;
    check("touch", id + " " + layout + ": thumbs lie in the layout's direction", expected, "low " + lowX + "," + lowY + " high " + highX + "," + highY + " " + state().line);
    shot(id + "-" + layout + "-start");
    drag(20, 40);
    State s = state();
    touch(id + " " + layout + ": drag low 20 to 40, high stays", near(s.value(), 2, 40, 60) && s.value()[1] == 60 && s.count("E") == 1 && near(s.last("E"), 0, s.value()), s);
    shot(id + "-" + layout + "-low");
    open(scene);
    drag(60, 80);
    s = state();
    touch(id + " " + layout + ": drag high 60 to 80, low stays", near(s.value(), 2, 20, 80) && s.value()[0] == 20 && s.count("E") == 1 && near(s.last("E"), 0, s.value()), s);
    open(scene);
    drag(20, 85);
    s = state();
    touch(id + " " + layout + ": low stops 5 steps before high", near(s.value(), 0, 55, 60) && s.count("E") == 1 && near(s.last("E"), 0, 55, 60), s);
    open(scene);
    drag(60, 5);
    s = state();
    touch(id + " " + layout + ": high stops 5 steps after low", near(s.value(), 0, 20, 25) && s.count("E") == 1 && near(s.last("E"), 0, 20, 25), s);
    shot(id + "-" + layout + "-high-stop");
  }

  private void tapCases(String layout, String scene) throws Exception {
    boolean isVertical = scene.equals("vertical");
    open(scene);
    for (boolean isLow : new boolean[] {true, false}) {
      for (int off : new int[] {-8, 0, 8}) {
        double px = (isLow ? lowX : highX) + (isVertical ? 0 : off * density);
        double py = (isLow ? lowY : highY) + (isVertical ? off * density : 0);
        tap(px, py);
        State s = state();
        touch("4 " + layout + ": tap on " + (isLow ? "low" : "high") + " thumb, " + off + " dp off center, does nothing", near(s.value(), 0, 20, 60) && s.count("C") == 0 && s.count("E") == 0, s);
      }
    }
    tap(x(85), y(85));
    State s = state();
    touch("4 " + layout + ": tap beside at 85 moves high", near(s.value(), 2, 20, 85) && s.value()[0] == 20 && s.count("E") == 1 && near(s.last("E"), 0, s.value()), s);
    tap(x(45), y(45));
    s = state();
    touch("4 " + layout + ": tap beside at 45 moves low", near(s.value(), 2, 45, 85) && s.count("E") == 2 && near(s.last("E"), 0, s.value()), s);
    shot("4-" + layout);
  }

  @Test public void test1LeftToRight() throws Exception { setDirection(false); dragCases("1", "LTR", "range", false); finish(); }
  @Test public void test2RightToLeft() throws Exception { setDirection(true); dragCases("2", "RTL", "range", true); setDirection(false); finish(); }
  @Test public void test3Vertical() throws Exception { dragCases("3", "vertical", "vertical", false); finish(); }
  @Test public void test4Tap() throws Exception { tapCases("LTR", "range"); finish(); }
  @Test public void test4TapRightToLeft() throws Exception { setDirection(true); tapCases("RTL", "range"); setDirection(false); finish(); }
  @Test public void test4TapVertical() throws Exception { tapCases("vertical", "vertical"); finish(); }

  @Test public void test5Clamp() throws Exception {
    open("clamp");
    drag(20, 3);
    State s = state();
    touch("5: owner clamps low at 10", near(s.value(), 0, 10, 60) && s.count("E") == 1 && near(s.last("E"), 0, 10, 60) && s.last("C")[0] < 10, s);
    shot("5-clamp");
    finish();
  }

  @Test public void test6Reject() throws Exception {
    open("reject");
    drag(20, 40);
    State s = state();
    touch("6: owner rejects the drag", near(s.value(), 0, 20, 60) && s.count("C") > 0 && s.count("E") == 1 && near(s.last("E"), 0, 20, 60), s);
    shot("6-reject");
    finish();
  }

  private String describe(AccessibilityNodeInfo node) {
    AccessibilityNodeInfo.RangeInfo range = node.getRangeInfo();
    return node.getClassName() + " '" + node.getContentDescription() + "' range "
        + (range == null ? "none" : range.getMin() + ".." + range.getMax() + " at " + range.getCurrent()) + " actions " + node.getActionList();
  }
  private void tree(String id, String name, float min, float max, float now) {
    AccessibilityNodeInfo node = node(id);
    AccessibilityNodeInfo.RangeInfo range = node.getRangeInfo();
    check("accessibility API", "7: " + name + " is its own adjustable node with limits " + min + ".." + max,
        String.valueOf(node.getContentDescription()).contains(name) && range != null && range.getMin() == min && range.getMax() == max && range.getCurrent() == now
            && node.getActionList().contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
            && node.getActionList().contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD),
        describe(node));
  }
  private boolean act(String id, int action) {
    boolean done = node(id).performAction(action);
    SystemClock.sleep(700);
    return done;
  }
  // React Native dispatches an adjustable's scroll action to JS, then returns View's own answer, which is
  // false for a view that cannot scroll. So the value and the callbacks decide, and the answer is only printed.
  private void step(String name, String id, int action, String expected) {
    boolean done = act(id, action);
    State s = state();
    check("accessibility API", "7: " + name, s.line.startsWith(expected), "performAction returned " + done + " " + s.line);
  }

  @Test public void test7Accessibility() throws Exception {
    open("range");
    int up = AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, down = AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
    tree("s-minimum", "Minimum value", 0, 55, 20);
    tree("s-maximum", "Maximum value", 25, 100, 60);
    step("increment low", "s-minimum", up, "V=[21,60] C=1:[21,60] E=1:[21,60]");
    step("decrement low", "s-minimum", down, "V=[20,60] C=2:[20,60] E=2:[20,60]");
    step("increment high", "s-maximum", up, "V=[20,61] C=3:[20,61] E=3:[20,61]");
    step("decrement high", "s-maximum", down, "V=[20,60] C=4:[20,60] E=4:[20,60]");
    for (int i = 0; i < 39; i++) { node("s-minimum").performAction(up); SystemClock.sleep(250); }
    step("40 increments stop low at its limit, 5 steps before high", "s-minimum", up, "V=[55,60] C=39:[55,60] E=39:[55,60]");
    finish();
  }
}
