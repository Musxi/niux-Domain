#!/usr/bin/env python3
"""NiuX browser smoke test (Playwright).

Run:
  NIUX_BASE=http://127.0.0.1:4321 python3 tests/browser-smoke.py

Requires: playwright + chromium installed in the active Python env.
Checks: HTTP status, console/page errors, failed requests, theme tokens,
resource sizes, login-entry modal/toast behavior, /login 302 launcher, and mobile overflow.
Exits non-zero on any assertion failure. Prints a JSON report to stdout.
"""
import json
import os
import sys
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

BASE = os.environ.get("NIUX_BASE", "http://127.0.0.1:4321").rstrip("/")
SHOTS = os.environ.get("NIUX_SHOTS", "/tmp/niux-review-shots")
os.makedirs(SHOTS, exist_ok=True)

DESKTOP_PAGES = [
    ("/", "home", 200),
    ("/en", "en-home", 200),
    ("/pricing", "pricing", 200),
    ("/marketplace", "marketplace", 200),
    ("/geo-studio", "geo-studio", 200),
    ("/guides", "guides", 200),
    ("/admin", "admin", None),  # 302 when unauthenticated
]
MOBILE_PAGES = [("/","home"), ("/pricing","pricing"), ("/geo-studio","geo")]

LCP_INIT = """
window.__lcp = 0;
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.__lcp = e.startTime;
  }).observe({type: 'largest-contentful-paint', buffered: true});
} catch (e) {}
"""

METRICS_JS = """() => {
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const paints = performance.getEntriesByType('paint') || [];
  const fcp = paints.find(x => x.name === 'first-contentful-paint');
  const res = performance.getEntriesByType('resource') || [];
  const scripts = res.filter(r => (r.initiatorType === 'script') || /\\.(js|mjs)(\\?|$)/.test(r.name));
  const totalJs = scripts.reduce((s, r) => s + (r.encodedBodySize || r.transferSize || 0), 0);
  const biggest = scripts.map(r => ({url: r.name.split('/').pop().split('?')[0],
    bytes: r.encodedBodySize || r.transferSize || 0})).sort((a,b) => b.bytes - a.bytes).slice(0,4);
  const cs = getComputedStyle(document.body);
  return {
    fcp: fcp ? Math.round(fcp.startTime) : null,
    lcp: Math.round(window.__lcp || 0),
    dcl: Math.round(nav.domContentLoadedEventEnd || 0),
    jsCount: scripts.length,
    jsTotalKB: Math.round(totalJs / 1024),
    biggestJs: biggest,
    theme: document.documentElement.getAttribute('data-theme'),
    bodyBg: cs.backgroundColor, bodyColor: cs.color,
    title: document.title,
    hasThemeToggle: !!document.querySelector('[data-theme-toggle], [aria-label*="theme" i]'),
    finalUrl: location.href
  };
}"""


def main():
    report = {"base": BASE, "desktop": [], "mobile": [], "interaction": {}, "failures": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script(LCP_INIT)

        for path, name, expected in DESKTOP_PAGES:
            page = ctx.new_page()
            console_errors, page_errors, failed = [], [], []
            page.on("console", lambda m: console_errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("requestfailed", lambda r: failed.append(f"{r.url} :: {r.failure}"))
            status = None
            try:
                resp = page.goto(BASE + path, wait_until="networkidle", timeout=30000)
                status = resp.status if resp else None
                page.wait_for_timeout(500)
            except Exception as exc:
                page_errors.append(f"goto: {exc}")
            metrics = page.evaluate(METRICS_JS)
            page.screenshot(path=f"{SHOTS}/{name}.png")
            entry = {"path": path, "status": status, **metrics,
                     "console_errors": console_errors[:8],
                     "page_errors": page_errors[:5], "failed_requests": failed[:8]}
            report["desktop"].append(entry)
            if expected is not None and status != expected:
                report["failures"].append(f"{path}: expected {expected}, got {status}")
            if console_errors or page_errors or failed:
                report["failures"].append(f"{path}: console/page/request errors")
            if metrics["theme"] != "terminal" or metrics["bodyBg"] != "rgb(11, 17, 23)":
                report["failures"].append(f"{path}: theme token mismatch")
            if metrics["hasThemeToggle"]:
                report["failures"].append(f"{path}: theme switch still present")
            page.close()

        # login entries open the SDK modal in place or show visible feedback; never land on empty /login
        for launcher in ("/login", "/en/login"):
            resp = ctx.request.get(BASE + launcher, max_redirects=0)
            loc = resp.headers.get("location", "")
            parsed = urlparse(loc)
            report.setdefault("launchers", {})[launcher] = {"status": resp.status, "location": loc, "cache_control": resp.headers.get("cache-control", "")}
            if resp.status != 302:
                report["failures"].append(f"{launcher}: expected 302 launcher, got {resp.status}")
            if parsed.path not in ("/", "/en") or "login=1" not in parsed.query:
                report["failures"].append(f"{launcher}: unexpected launcher location {loc}")
            if "no-store" not in resp.headers.get("cache-control", ""):
                report["failures"].append(f"{launcher}: missing Cache-Control no-store")

        page = ctx.new_page()
        page.goto(BASE + "/", wait_until="networkidle")
        page.get_by_role("button", name="登录").first.click()
        page.wait_for_timeout(700)
        state = page.evaluate("""() => ({
          pathname: location.pathname,
          search: location.search,
          modalOpen: document.documentElement.dataset.authModalOpen === '1',
          toast: document.querySelector('#niux-toast-stack [data-toast-type="error"]')?.textContent?.trim() || ''
        })""")
        report["interaction"] = {"after_login_click": state}
        if state["pathname"] in ("/login", "/en/login"):
            report["failures"].append("login button navigated to /login launcher instead of opening in place")
        if not state["modalOpen"] and "登录服务暂时不可用" not in state["toast"]:
            report["failures"].append("login button gave neither SDK modal nor visible feedback")
        page.close()
        ctx.close()

        mobile = browser.new_context(viewport={"width": 390, "height": 844},
                                     device_scale_factor=2, is_mobile=True, has_touch=True)
        for path, name in MOBILE_PAGES:
            page = mobile.new_page()
            errors = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.goto(BASE + path, wait_until="networkidle")
            dims = page.evaluate(
                "() => ({scrollW: document.documentElement.scrollWidth, "
                "clientW: document.documentElement.clientWidth, "
                "theme: document.documentElement.getAttribute('data-theme')})"
            )
            overflow = dims["scrollW"] > dims["clientW"] + 2
            report["mobile"].append({"path": path, **dims, "overflow": overflow, "errors": errors[:3]})
            if overflow:
                report["failures"].append(f"mobile {path}: horizontal overflow")
            if errors:
                report["failures"].append(f"mobile {path}: console errors")
            page.screenshot(path=f"{SHOTS}/mobile-{name}.png")
            page.close()
        mobile.close()
        browser.close()

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if report["failures"] else 0


if __name__ == "__main__":
    sys.exit(main())
