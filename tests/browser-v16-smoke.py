#!/usr/bin/env python3
"""V16 首页改版真实浏览器交互门禁。

运行：
  NIUX_BASE=http://127.0.0.1:4321 python tests/browser-v16-smoke.py

依赖：playwright（Python）。失败时 exit 1。
覆盖 /、/news、/p/{slug} 三页的结构、主题、交互与移动端，
全部是真实浏览器行为，不用构建产物推断。
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("NIUX_BASE", "http://127.0.0.1:4321").rstrip("/")
SHOTS = os.environ.get("NIUX_SHOTS", "/tmp/niux-v16-shots")
os.makedirs(SHOTS, exist_ok=True)

failures = []
results = {}


def collect(page, errors):
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))


def check(cond, msg):
    if not cond:
        failures.append(msg)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=["--no-sandbox"])

    # ---------- desktop ----------
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    errs = []
    collect(page, errs)

    page.goto(BASE + "/", wait_until="networkidle")
    results["home_status"] = page.evaluate("document.title")
    theme = page.evaluate("() => ({t: document.documentElement.dataset.theme, prim: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim(), bg: getComputedStyle(document.body).backgroundColor})")
    results["home_theme"] = theme
    check(theme["t"] == "terminal", f"home theme != terminal: {theme}")
    check(theme["prim"] == "61 220 151", f"home primary != 61 220 151: {theme['prim']}")
    check(theme["bg"] == "rgb(11, 17, 23)", f"home bg != terminal: {theme['bg']}")

    # 左侧栏 + 4 项导航
    sidebar = page.locator("aside.sidebar#sidebar")
    check(sidebar.count() == 1, "home missing aside.sidebar#sidebar")
    nav_items = sidebar.locator("nav.primaryNav a, nav.primaryNav button")
    results["home_nav_items"] = nav_items.count()
    check(nav_items.count() >= 4, f"home nav items < 4: {nav_items.count()}")
    check(page.locator("nav.primaryNav [aria-current='page']").count() >= 1, "home missing aria-current nav")
    check(page.locator("[data-theme-toggle], button:has-text('主题')").count() == 0, "theme switch should be removed")

    # 项目货架：SSR 注入 + 客户端渲染卡片
    cards = page.locator("#shelf article.introCard")
    results["home_cards_initial"] = cards.count()
    check(cards.count() >= 4, f"home cards < 4: {cards.count()}")
    check(page.locator("#shelf .microSpark .spark").count() >= 4, "missing commit heat bars on cards")
    check(page.locator("#shelf .stars").count() >= 4, "missing stars on cards")
    has_hardcode = page.evaluate("() => { const n=document.getElementById('nx-home-data'); return !!(n && /gh-data\\.js|const projects\\s*=/.test(n.textContent)); }")
    check(not has_hardcode, "client data references hardcoded project constants")

    # 展开更多
    more = page.locator("#more")
    if more.count() and more.is_visible():
        more.click()
        page.wait_for_timeout(150)
        results["home_cards_expanded"] = page.locator("#shelf article.introCard").count()
        check(results["home_cards_expanded"] > results["home_cards_initial"], "expand did not add cards")

    # 收藏切换
    bookmark = page.locator("#shelf [data-nx-save]").first
    bookmark.click()
    page.wait_for_timeout(100)
    pressed = bookmark.get_attribute("aria-pressed")
    results["home_bookmark_pressed"] = pressed
    check(pressed == "true", f"bookmark not toggled: {pressed}")

    # 双 Tab 切换
    tabs = page.locator(".svcTabs [role='tab']")
    check(tabs.count() == 2, f"expected 2 service tabs: {tabs.count()}")
    page.locator("#tab-geo").click()
    page.wait_for_timeout(100)
    domain_hidden = page.locator("#svc-domain").is_hidden()
    geo_visible = page.locator("#svc-geo").is_visible()
    results["tabs_switch"] = {"domain_hidden": domain_hidden, "geo_visible": geo_visible}
    check(domain_hidden and geo_visible, "service tab switch failed")

    # 头条栏有内容
    digest = page.locator("#digest .railItem")
    results["home_digest_items"] = digest.count()
    check(digest.count() >= 3, f"digest items < 3: {digest.count()}")

    # 详情抽屉：点项目卡片标题
    page.locator("#shelf article.introCard h3 button").first.click()
    page.wait_for_timeout(150)
    drawer = page.locator("[data-nx-drawer].nx-drawer")
    results["home_drawer_open"] = drawer.is_visible()
    check(drawer.is_visible(), "project detail drawer did not open")
    check(page.locator("[data-nx-drawer] .ghPanel").count() >= 1, "drawer missing github facts panel")
    check(page.locator("[data-nx-drawer]").get_attribute("aria-hidden") == "false", "drawer aria-hidden not false")
    page.locator("[data-nx-close]").click()
    page.wait_for_timeout(100)
    check(drawer.is_hidden(), "drawer did not close")

    # 搜索（Cmd/Ctrl+K）
    page.keyboard.press("Control+k")
    page.wait_for_timeout(150)
    check(page.locator("#nx-query").count() == 1, "search drawer did not open on Ctrl+K")
    page.locator("[data-nx-close]").click()
    page.wait_for_timeout(80)

    page.screenshot(path=f"{SHOTS}/v16-home.png", full_page=True)
    results["home_console_errors"] = errs[:5]
    check(len(errs) == 0, f"home console errors: {errs[:3]}")

    # ---------- news page ----------
    npage = ctx.new_page()
    nerrs = []
    collect(npage, nerrs)
    npage.goto(BASE + "/news", wait_until="networkidle")
    check(npage.locator("aside.sidebar#sidebar").count() == 1, "news missing sidebar")
    check(npage.locator("nav.primaryNav [aria-current='page']").inner_text().strip() == "开源头条", "news nav not active")
    topics = npage.locator("#topics [data-nx-topic]")
    results["news_topics"] = topics.count()
    check(topics.count() == 5, f"news topics != 5: {topics.count()}")
    initial_dispatch = npage.locator("#dispatches article.dispatch").count()
    results["news_dispatch_initial"] = initial_dispatch
    check(initial_dispatch >= 3, f"news dispatch < 3: {initial_dispatch}")
    # 切到 AI 分类
    npage.locator("[data-nx-topic='ai']").click()
    npage.wait_for_timeout(120)
    ai_count = npage.locator("#dispatches article.dispatch").count()
    results["news_dispatch_ai"] = ai_count
    check(ai_count >= 1 and ai_count <= initial_dispatch, f"AI topic filter wrong: {ai_count}")
    # 来源筛选
    npage.select_option("#sources", label="Cloudflare")
    npage.wait_for_timeout(120)
    results["news_source_filter"] = npage.locator("#dispatches article.dispatch").count()
    # 打开头条抽屉
    first_read = npage.locator("#dispatches article.dispatch .read").first
    if first_read.count():
        first_read.click()
        npage.wait_for_timeout(120)
        check(npage.locator("[data-nx-drawer]").is_visible(), "news drawer did not open")
        npage.locator("[data-nx-close]").click()
    npage.screenshot(path=f"{SHOTS}/v16-news.png", full_page=True)
    results["news_console_errors"] = nerrs[:5]
    check(len(nerrs) == 0, f"news console errors: {nerrs[:3]}")

    # ---------- detail page ----------
    dpage = ctx.new_page()
    derrs = []
    collect(dpage, derrs)
    dpage.goto(BASE + "/p/immich", wait_until="networkidle")
    check(dpage.locator("aside.sidebar#sidebar").count() == 1, "detail missing sidebar")
    check(dpage.locator(".facts").count() == 1, "detail missing facts card")
    check(dpage.locator(".facts dd").count() >= 4, "detail facts incomplete")
    has_snapshot = dpage.locator(".facts small").inner_text()
    results["detail_snapshot"] = has_snapshot
    check("快照" in has_snapshot, f"detail missing snapshot date: {has_snapshot}")
    dpage.screenshot(path=f"{SHOTS}/v16-detail.png", full_page=True)
    results["detail_console_errors"] = derrs[:5]
    check(len(derrs) == 0, f"detail console errors: {derrs[:3]}")
    ctx.close()

    # ---------- mobile ----------
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mpage = mctx.new_page()
    merrs = []
    collect(mpage, merrs)
    mpage.goto(BASE + "/", wait_until="networkidle")
    dims = mpage.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})")
    results["mobile_overflow"] = dims["sw"] > dims["cw"] + 2
    check(not results["mobile_overflow"], f"mobile horizontal overflow: {dims}")
    # 移动抽屉开合
    mpage.locator("#mobileMenu").click()
    mpage.wait_for_timeout(150)
    body_open = mpage.evaluate("document.body.classList.contains('nav-open')")
    sidebar_visible = mpage.locator("aside.sidebar#sidebar").is_visible()
    results["mobile_drawer"] = {"body_open": body_open, "sidebar_visible": sidebar_visible}
    check(body_open, "mobile drawer did not open")
    check(sidebar_visible, "mobile sidebar not visible when open")
    mpage.screenshot(path=f"{SHOTS}/v16-mobile.png", full_page=False)
    results["mobile_console_errors"] = merrs[:5]
    check(len(merrs) == 0, f"mobile console errors: {merrs[:3]}")
    mctx.close()
    browser.close()

out = {"base": BASE, "results": results, "failures": failures, "ok": len(failures) == 0}
print(json.dumps(out, ensure_ascii=False, indent=2))
sys.exit(0 if out["ok"] else 1)
