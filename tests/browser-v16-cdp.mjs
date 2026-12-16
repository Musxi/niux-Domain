#!/usr/bin/env node
/**
 * V16 真实浏览器交互门禁（继承已有浏览器进程版）
 *
 * 零依赖：Node 22 原生 WebSocket + 已有 Chrome 的 CDP 端点（DevToolsActivePort）。
 * 不下载 headless chromium，不新建用户目录；在已运行的 Chrome 里开标签页跑完即关。
 *
 * 运行：
 *   NIUX_BASE=http://127.0.0.1:3002 node tests/browser-v16-cdp.mjs
 * 可选：
 *   NIUX_CDP_WS=ws://127.0.0.1:9222/devtools/browser/xxx  直接指定端点
 *   NIUX_CDP_PORT_FILE=/path/DevToolsActivePort           指定端口文件（默认主 Chrome 配置）
 *   NIUX_SHOTS=/tmp/niux-v16-shots-cdp
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.env.NIUX_BASE || 'http://127.0.0.1:3001').replace(/\/$/, '');
const SHOTS = process.env.NIUX_SHOTS || '/tmp/niux-v16-shots-cdp';
mkdirSync(SHOTS, { recursive: true });

const failures = [];
const results = {};
const check = (cond, msg) => { if (!cond) failures.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function endpoint() {
  if (process.env.NIUX_CDP_WS) return process.env.NIUX_CDP_WS;
  const portFile = process.env.NIUX_CDP_PORT_FILE ||
    join(homedir(), 'Library/Application Support/Google/Chrome/DevToolsActivePort');
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  return `ws://127.0.0.1:${port}${path}`;
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (!p) return;
        if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method) {
        const key = msg.sessionId ? `${msg.sessionId}:${msg.method}` : msg.method;
        for (const fn of this.listeners.get(key) || []) fn(msg.params);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  on(method, cb, sessionId) {
    const key = sessionId ? `${sessionId}:${method}` : method;
    if (!this.listeners.has(key)) this.listeners.set(key, []);
    this.listeners.get(key).push(cb);
  }
}

async function newPage(cdp, viewport, { mobile = false, dsf = 1 } = {}) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', newWindow: false });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Log.enable', {}, sessionId);
  await cdp.send('Emulation.setDeviceMetricsOverride',
    { width: viewport.width, height: viewport.height, deviceScaleFactor: dsf, mobile }, sessionId);
  if (mobile) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 }, sessionId);
  // 继承真实 Chrome 时，用户安装的扩展会往页面注入脚本并产生自身日志；
  // 只过滤 chrome-extension:// 来源的噪音，页面自身错误照常计入。
  const EXT = /chrome-extension:\/\//;
  cdp.on('Runtime.exceptionThrown', (p) => {
    const msg = 'exception: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'unknown');
    const frames = p.exceptionDetails?.stackTrace?.callFrames || [];
    const url = p.exceptionDetails?.url || '';
    if (EXT.test(url) || (frames.length && frames.every((f) => EXT.test(f.url || '')))) {
      results.ignoredExtensionNoise = (results.ignoredExtensionNoise || 0) + 1;
      return;
    }
    errors.push(msg);
  }, sessionId);
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error') return;
    const msg = 'console: ' + p.args.map((a) => a.value ?? a.description ?? '').join(' ');
    const frames = p.stackTrace?.callFrames || [];
    if (EXT.test(msg) || (frames.length && frames.every((f) => EXT.test(f.url || '')))) {
      results.ignoredExtensionNoise = (results.ignoredExtensionNoise || 0) + 1;
      return;
    }
    errors.push(msg);
  }, sessionId);
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry?.level !== 'error') return;
    if (EXT.test(p.entry.url || '') || EXT.test(p.entry.text || '')) {
      results.ignoredExtensionNoise = (results.ignoredExtensionNoise || 0) + 1;
      return;
    }
    errors.push('log: ' + p.entry.text + ' ' + (p.entry.url || ''));
  }, sessionId);
  return { targetId, sessionId, errors };
}

async function evalJs(cdp, sessionId, expression) {
  const r = await cdp.send('Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) {
    throw new Error('eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

async function goto(cdp, sessionId, url) {
  await cdp.send('Page.navigate', { url }, sessionId);
  for (let i = 0; i < 80; i++) {
    await wait(150);
    const state = await evalJs(cdp, sessionId, 'document.readyState').catch(() => 'loading');
    if (state === 'complete') break;
  }
  await wait(900); // 等脚本 hydration / 异步数据
}

async function shot(cdp, sessionId, name, fullPage = true) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: fullPage }, sessionId);
  writeFileSync(join(SHOTS, name), Buffer.from(r.data, 'base64'));
}

async function pressKey(cdp, sessionId, key, code, vk, modifiers = 0) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, sessionId);
  if (key.length === 1) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'char', modifiers, text: key, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, sessionId);
  }
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, sessionId);
}

async function typeText(cdp, sessionId, text) {
  await cdp.send('Input.insertText', { text }, sessionId);
}

const waitUrl = async (cdp, sessionId, match, timeout = 8000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const href = await evalJs(cdp, sessionId, 'location.href').catch(() => '');
    if (href.includes(match)) return href;
    await wait(120);
  }
  return evalJs(cdp, sessionId, 'location.href').catch(() => '');
};

// 页面内通用探针：元素是否存在/可见/文本/点击
const H = {
  vis: `(el) => { if (!el) return false; const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }`,
};

for (const font of ['plus-jakarta-sans-latin.woff2', 'jetbrains-mono-latin.woff2', 'material-symbols-outlined.v2.woff2']) {
  const res = await fetch(`${BASE}/fonts/${font}`);
  check(res.status === 200, `font ${font} status ${res.status}`);
}

// 旧路由 301（不跟随）
{
  const res = await fetch(`${BASE}/p/immich`, { redirect: 'manual' });
  results.legacy_redirect = { status: res.status, location: res.headers.get('location') };
  check(res.status === 301, `/p/immich status != 301: ${res.status}`);
  check(res.headers.get('location') === '/projects/immich', `/p/immich location wrong: ${res.headers.get('location')}`);
}
{
  const res = await fetch(`${BASE}/register?name=studio.niux.com`, { redirect: 'manual' });
  results.register_redirect = { status: res.status, location: res.headers.get('location') };
  check(res.status === 302, `/register?name= status != 302: ${res.status}`);
  check(res.headers.get('location') === '/register/studio.niux.com', `/register?name= location wrong: ${res.headers.get('location')}`);
}

const ws = new WebSocket(endpoint());
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', (e) => rej(new Error('CDP connect failed: ' + (e.message || 'error'))), { once: true });
});
const cdp = new CDP(ws);
const created = [];
try {
  // ---------- desktop: home ----------
  const vp = { width: 1440, height: 900 };
  const home = await newPage(cdp, vp);
  created.push(home.targetId);
  await goto(cdp, home.sessionId, BASE + '/');
  await evalJs(cdp, home.sessionId, `localStorage.removeItem('niux:terminal:saved:v1'); localStorage.removeItem('niux:terminal:rail');`);
  await goto(cdp, home.sessionId, BASE + '/');

  results.home_status = await evalJs(cdp, home.sessionId, 'document.title');
  results.home_theme = await evalJs(cdp, home.sessionId, `(() => ({
    t: document.documentElement.dataset.theme,
    prim: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim(),
    bg: getComputedStyle(document.body).backgroundColor,
    bodyFont: getComputedStyle(document.body).fontFamily,
    monoVar: getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim(),
    mono: getComputedStyle(document.documentElement).getPropertyValue('--mono').trim(),
    jakarta: document.fonts.check('16px "Plus Jakarta Sans"'),
    jetbrains: document.fonts.check('16px "JetBrains Mono"'),
  }))()`);
  check(results.home_theme.t === 'terminal', `home theme != terminal: ${JSON.stringify(results.home_theme)}`);
  check(results.home_theme.prim === '61 220 151', `home primary != 61 220 151: ${results.home_theme.prim}`);
  check(results.home_theme.bg === 'rgb(11, 17, 23)', `home bg != terminal: ${results.home_theme.bg}`);
  check(results.home_theme.bodyFont.replace(/['"]/g, '').startsWith('Plus Jakarta Sans'), `body font not Jakarta: ${results.home_theme.bodyFont}`);
  check(results.home_theme.monoVar.replace(/['"]/g, '').startsWith('JetBrains Mono'), `mono var not JetBrains: ${results.home_theme.monoVar}`);
  check(results.home_theme.jakarta === true, 'Plus Jakarta Sans font not loaded');
  check(results.home_theme.jetbrains === true, 'JetBrains Mono font not loaded');

  const hInfo = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const q = (s) => document.querySelector(s);
    const qa = (s) => [...document.querySelectorAll(s)];
    const sidenav = qa('aside.sidebar#sidebar nav.primaryNav a, aside.sidebar#sidebar nav.primaryNav button');
    const textNodes = qa('button, [role=button]').filter((b) => /主题/.test(b.textContent || ''));
    return {
      shell: qa('.nx-shell').length,
      sidebar: qa('aside.sidebar#sidebar').length,
      navItems: sidenav.length,
      ariaCurrent: qa('nav.primaryNav [aria-current="page"]').length,
      themeToggle: qa('[data-theme-toggle]').length + textNodes.length,
      cards: qa('#shelf article.introCard').length,
      sparks: qa('#shelf .microSpark .spark').length,
      stars: qa('#shelf .stars').length,
      hardcode: (() => { const n = q('#nx-home-data'); return !!(n && /gh-data\\.js|const projects\\s*=/.test(n.textContent)); })(),
      moreVisible: vis(q('#more')),
      digest: qa('#digest .railItem').length,
      digestTitles: [...document.querySelectorAll('#digest .railItem .read')].map((b) => b.textContent.trim()),
      dataNewsTitles: JSON.parse(q('#nx-home-data')?.textContent || '{}').news?.map((n) => n.title) || [],
      tabs: qa('.svcTabs [role="tab"]').length,
      lookup: qa('#lookup').length,
      geoForm: qa('#geoForm').length,
    };
  })()`);
  results.home_counts = hInfo;
  check(hInfo.shell === 1, 'home missing .nx-shell');
  check(hInfo.sidebar === 1, 'home missing aside.sidebar#sidebar');
  check(hInfo.navItems >= 4, `home nav items < 4: ${hInfo.navItems}`);
  check(hInfo.ariaCurrent >= 1, 'home missing aria-current nav');
  check(hInfo.themeToggle === 0, 'theme switch should be removed');
  check(hInfo.cards >= 4, `home cards < 4: ${hInfo.cards}`);
  check(hInfo.sparks >= 4, 'missing commit heat bars on cards');
  check(hInfo.stars >= 4, 'missing stars on cards');
  check(!hInfo.hardcode, 'client data references hardcoded project constants');
  check(hInfo.digest >= 3, `digest items < 3: ${hInfo.digest}`);
  check(hInfo.digestTitles[0] === hInfo.dataNewsTitles[0], `digest should start with news[0]: ${JSON.stringify(hInfo.digestTitles[0])} vs ${JSON.stringify(hInfo.dataNewsTitles[0])}`);
  check(JSON.stringify(hInfo.digestTitles) === JSON.stringify(hInfo.dataNewsTitles.slice(0, 5)), 'digest should show news[0..4]');
  check(hInfo.tabs === 2, `expected 2 service tabs: ${hInfo.tabs}`);
  check(hInfo.lookup === 1, 'home missing #lookup');
  check(hInfo.geoForm === 1, 'home missing #geoForm');
  const cardsInitial = hInfo.cards;

  // 首页头条栏：分类 + 加载更多 + 收起
  results.home_digest = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const more = document.querySelector('#digestMore');
    const allBefore = document.querySelectorAll('#digest .railItem').length;
    const moreVisible = vis(more);
    more?.click();
    const expanded = document.querySelectorAll('#digest .railItem').length;
    const aria1 = more?.getAttribute('aria-expanded');
    const text1 = more?.textContent.trim();
    more?.click();
    const collapsed = document.querySelectorAll('#digest .railItem').length;
    const aiBtn = document.querySelector("[data-nx-digest-topic='ai']");
    aiBtn?.click();
    const aiCount = document.querySelectorAll('#digest .railItem').length;
    const aiLabels = [...document.querySelectorAll('#digest .railItem .details strong')].map((el) => el.textContent.trim());
    return { allBefore, moreVisible, expanded, aria1, text1, collapsed, aiPressed: aiBtn?.getAttribute('aria-pressed'), aiCount, aiLabels };
  })()`);
  check(results.home_digest.moreVisible, 'home digest load more not visible');
  check(results.home_digest.expanded > results.home_digest.allBefore, `home digest expand did not add items: ${JSON.stringify(results.home_digest)}`);
  check(results.home_digest.aria1 === 'true', `home digest aria-expanded not true: ${results.home_digest.aria1}`);
  check(results.home_digest.collapsed === results.home_digest.allBefore, 'home digest collapse did not restore count');
  check(results.home_digest.aiPressed === 'true' && results.home_digest.aiCount >= 1 && results.home_digest.aiLabels.every((label) => label === 'AI'), `home digest AI filter wrong: ${JSON.stringify(results.home_digest)}`);

  // 展开更多 / 收起
  results.home_expand = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const more = document.querySelector('#more');
    if (!vis(more)) return { skipped: true };
    more.click();
    const expanded = document.querySelectorAll('#shelf article.introCard').length;
    const focusInFifth = !!document.activeElement?.closest('#shelf article.introCard:nth-child(5)');
    const aria1 = more.getAttribute('aria-expanded');
    const text1 = more.textContent.trim();
    more.click();
    const collapsed = document.querySelectorAll('#shelf article.introCard').length;
    const aria2 = more.getAttribute('aria-expanded');
    const text2 = more.textContent.trim();
    return { skipped: false, expanded, focusInFifth, aria1, text1, collapsed, aria2, text2 };
  })()`);
  if (!results.home_expand.skipped) {
    check(results.home_expand.expanded > cardsInitial, `expand did not add cards: ${JSON.stringify(results.home_expand)}`);
    check(results.home_expand.focusInFifth, 'expand did not focus the 5th intro card');
    check(results.home_expand.aria1 === 'true', `expand aria-expanded not true: ${results.home_expand.aria1}`);
    check(results.home_expand.collapsed === cardsInitial, `collapse did not restore cards: ${results.home_expand.collapsed}`);
    check(results.home_expand.aria2 === 'false', `collapse aria-expanded not false: ${results.home_expand.aria2}`);
    check(results.home_expand.text1 !== results.home_expand.text2, 'expand/collapse copy did not change');
  }

  // 筛选部署方式 + 清除
  results.home_filter = await evalJs(cdp, home.sessionId, `(() => {
    const sel = document.querySelector('#filters');
    const opt = [...sel.options].find((o) => o.value !== '全部');
    if (!opt) return { skipped: true };
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const cards = [...document.querySelectorAll('#shelf article.introCard')];
    const cardCount = cards.length;
    const allTagged = cards.length > 0 && cards.every((c) => c.querySelector('.newTag'));
    const label = document.querySelector('#envLabel')?.textContent.trim();
    const more = document.querySelector('#more');
    const moreClear = more?.dataset.clear === 'true';
    if (moreClear) more.click();
    else { sel.value = '全部'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    const restored = document.querySelectorAll('#shelf article.introCard').length;
    const restoredLabel = document.querySelector('#envLabel')?.textContent.trim();
    return { skipped: false, value: opt.value, cardCount, allTagged, label, moreClear, restored, restoredLabel };
  })()`);
  if (!results.home_filter.skipped) {
    check(results.home_filter.cardCount > 0, 'filter produced zero cards');
    check(results.home_filter.allTagged, 'filtered cards missing env tag');
    check(results.home_filter.label === results.home_filter.value, `filter label wrong: ${results.home_filter.label}`);
    check(results.home_filter.restored === cardsInitial, `clear filter did not restore cards: ${results.home_filter.restored}`);
    check(results.home_filter.restoredLabel === '全部环境', `clear filter label wrong: ${results.home_filter.restoredLabel}`);
  }

  // 收藏切换 + 刷新持久 + 跨标签 storage 同步
  results.home_bookmark_pressed = await evalJs(cdp, home.sessionId, `(() => {
    const b = document.querySelector('#shelf [data-nx-save]'); b.click(); return b.getAttribute('aria-pressed');
  })()`);
  await wait(120);
  results.home_saved_count = await evalJs(cdp, home.sessionId, `(() => {
    const count = document.querySelector('[data-nx-saved] span');
    return { hidden: count.hidden, text: count.textContent.trim(), pressed: document.querySelector('#shelf [data-nx-save]').getAttribute('aria-pressed') };
  })()`);
  check(results.home_saved_count.pressed === 'true', `bookmark not toggled: ${results.home_saved_count.pressed}`);
  check(!results.home_saved_count.hidden && results.home_saved_count.text === '1', `saved count wrong: ${JSON.stringify(results.home_saved_count)}`);

  await goto(cdp, home.sessionId, BASE + '/');
  results.home_saved_reload = await evalJs(cdp, home.sessionId, `(() => ({
    pressed: document.querySelector('#shelf [data-nx-save]')?.getAttribute('aria-pressed'),
    count: document.querySelector('[data-nx-saved] span')?.textContent.trim(),
  }))()`);
  check(results.home_saved_reload.pressed === 'true', `saved not persisted after reload: ${JSON.stringify(results.home_saved_reload)}`);
  check(results.home_saved_reload.count === '1', `saved count not persisted: ${JSON.stringify(results.home_saved_reload)}`);

  // 跨标签 storage 同步
  const tab2 = await newPage(cdp, vp);
  created.push(tab2.targetId);
  await goto(cdp, tab2.sessionId, BASE + '/');
  await evalJs(cdp, home.sessionId, `document.querySelectorAll('#shelf [data-nx-save]')[1]?.click()`);
  await wait(300);
  results.storage_sync = await evalJs(cdp, tab2.sessionId, `(() => ({
    count: document.querySelector('[data-nx-saved] span')?.textContent.trim(),
    pressed: document.querySelectorAll('#shelf [data-nx-save]')[1]?.getAttribute('aria-pressed'),
  }))()`);
  check(results.storage_sync.count === '2', `storage event did not update other tab count: ${JSON.stringify(results.storage_sync)}`);
  await cdp.send('Target.closeTarget', { targetId: tab2.targetId }).catch(() => {});
  await wait(200);

  // 收藏抽屉 + 移除
  await evalJs(cdp, home.sessionId, `document.querySelector('[data-nx-saved]').click()`);
  await wait(260);
  results.saved_drawer_open = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const drawer = document.querySelector('[data-nx-drawer]');
    return { visible: vis(drawer), aria: drawer?.getAttribute('aria-hidden'), centered: drawer?.classList.contains('is-modal'), items: [...document.querySelectorAll('[data-nx-drawer] .savedItem')].map((el) => el.querySelector('b')?.textContent.trim()) };
  })()`);
  check(results.saved_drawer_open.visible && results.saved_drawer_open.aria === 'false', `saved drawer did not open: ${JSON.stringify(results.saved_drawer_open)}`);
  check(results.saved_drawer_open.centered, 'saved view should open as centered modal');
  check(results.saved_drawer_open.items.length === 2, `saved drawer items wrong: ${JSON.stringify(results.saved_drawer_open)}`);
  results.saved_drawer = await evalJs(cdp, home.sessionId, `(() => {
    const remove = document.querySelector('[data-nx-drawer] [data-nx-remove-save]');
    remove?.click();
    const afterRemove = document.querySelectorAll('[data-nx-drawer] .savedItem').length;
    const count = document.querySelector('[data-nx-saved] span')?.textContent.trim();
    document.querySelector('[data-nx-close]').click();
    return { afterRemove, count };
  })()`);
  check(results.saved_drawer.afterRemove === 1, `saved remove failed: ${results.saved_drawer.afterRemove}`);
  check(results.saved_drawer.count === '1', `saved count after remove wrong: ${results.saved_drawer.count}`);
  // 清除第一个收藏，保持干净
  await evalJs(cdp, home.sessionId, `document.querySelector('#shelf [data-nx-save]')?.click()`);

  // 双 Tab：点击 + 键盘左右
  results.tabs_switch = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    document.querySelector('#tab-geo').click();
    const clicked = { domain_hidden: !vis(document.querySelector('#svc-domain')), geo_visible: vis(document.querySelector('#svc-geo')), selected: document.querySelector('#tab-geo').getAttribute('aria-selected') };
    return clicked;
  })()`);
  check(results.tabs_switch.domain_hidden && results.tabs_switch.geo_visible, 'service tab switch failed');
  check(results.tabs_switch.selected === 'true', 'tab aria-selected not true');
  await evalJs(cdp, home.sessionId, `document.querySelector('#tab-geo').focus()`);
  await pressKey(cdp, home.sessionId, 'ArrowLeft', 'ArrowLeft', 37);
  await wait(120);
  results.tabs_keyboard = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    return { selected: document.querySelector('#tab-domain').getAttribute('aria-selected'), domain_visible: vis(document.querySelector('#svc-domain')), geo_hidden: !vis(document.querySelector('#svc-geo')), focus: document.activeElement?.id };
  })()`);
  check(results.tabs_keyboard.selected === 'true' && results.tabs_keyboard.domain_visible && results.tabs_keyboard.geo_hidden, `tab keyboard switch failed: ${JSON.stringify(results.tabs_keyboard)}`);
  check(results.tabs_keyboard.focus === 'tab-domain', `tab keyboard focus wrong: ${results.tabs_keyboard.focus}`);

  // 域名查询出错不跳转
  results.lookup_invalid = await evalJs(cdp, home.sessionId, `(() => {
    const form = document.querySelector('#lookup');
    const input = form.querySelector('#prefix');
    input.value = 'My Studio!';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const err = document.querySelector('[data-lookup-error]');
    return { hidden: err?.hidden, text: err?.textContent.trim() || '', invalid: input.getAttribute('aria-invalid'), href: location.href };
  })()`);
  check(results.lookup_invalid.hidden === false && results.lookup_invalid.text.length > 0, `lookup invalid error not shown: ${JSON.stringify(results.lookup_invalid)}`);
  check(results.lookup_invalid.invalid === 'true', 'lookup invalid aria-invalid missing');
  check(results.lookup_invalid.href.startsWith(BASE + '/'), `lookup invalid navigated away: ${results.lookup_invalid.href}`);

  // GEO 表单内联错误
  results.geo_invalid = await evalJs(cdp, home.sessionId, `(() => {
    document.querySelector('#tab-geo').click();
    const form = document.querySelector('#geoForm');
    const input = form.querySelector('#geoUrl');
    const submit = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const err = document.querySelector('[data-geo-error]');
    input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); submit();
    const empty = { hidden: err.hidden, text: err.textContent.trim() };
    input.value = 'ftp://example.com'; input.dispatchEvent(new Event('input', { bubbles: true })); submit();
    const ftp = { hidden: err.hidden, text: err.textContent.trim() };
    input.value = 'not a domain'; input.dispatchEvent(new Event('input', { bubbles: true })); submit();
    const bad = { hidden: err.hidden, text: err.textContent.trim() };
    return { empty, ftp, bad, href: location.href };
  })()`);
  check(results.geo_invalid.empty.hidden === false && results.geo_invalid.empty.text.length > 0, 'GEO empty submit error missing');
  check(results.geo_invalid.ftp.hidden === false && results.geo_invalid.ftp.text.length > 0, 'GEO ftp error missing');
  check(results.geo_invalid.bad.hidden === false && results.geo_invalid.bad.text.length > 0, 'GEO bad domain error missing');
  check(results.geo_invalid.href === BASE + '/', 'GEO invalid submit navigated away');

  // 头条抽屉 + 返回栈
  const digestBtn = await evalJs(cdp, home.sessionId, `(() => { document.querySelector('#tab-domain').click(); const b = document.querySelector('#digest .railItem .read'); if (!b) return false; b.click(); return true; })()`);
  check(digestBtn, 'home digest button missing');
  if (digestBtn) {
    await wait(250);
    results.home_news_drawer = await evalJs(cdp, home.sessionId, `(() => {
      const vis = ${H.vis};
      const d = document.querySelector('[data-nx-drawer]');
      return { visible: vis(d), aria: d?.getAttribute('aria-hidden'), title: document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || '', gh: document.querySelectorAll('[data-nx-drawer] .ghPanel').length };
    })()`);
    check(results.home_news_drawer.visible && results.home_news_drawer.aria === 'false', 'news drawer did not open from digest');
    await evalJs(cdp, home.sessionId, `document.querySelector('[data-nx-close]').click()`);
    await wait(100);
  }

  // 详情抽屉：点卡片标题
  await evalJs(cdp, home.sessionId, `(() => { const b = document.querySelector('#shelf article.introCard h3 button'); b.focus(); b.click(); })()`);
  await wait(250);
  results.home_drawer = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const d = document.querySelector('[data-nx-drawer].nx-drawer');
    return {
      visible: vis(d),
      ghPanel: document.querySelectorAll('[data-nx-drawer] .ghPanel').length,
      ghMetrics: document.querySelectorAll('[data-nx-drawer] .ghMetrics').length,
      aria: d ? d.getAttribute('aria-hidden') : null,
      bodyLocked: document.body.classList.contains('nx-modal-open'),
      focusInside: d?.contains(document.activeElement) || false,
      backHidden: document.querySelector('[data-nx-back]')?.hidden,
    };
  })()`);
  check(results.home_drawer.visible, 'project detail drawer did not open');
  check(results.home_drawer.ghPanel >= 1 && results.home_drawer.ghMetrics >= 1, 'drawer missing github facts panel');
  check(results.home_drawer.aria === 'false', 'drawer aria-hidden not false');
  check(results.home_drawer.bodyLocked, 'drawer did not lock body scroll');
  check(results.home_drawer.backHidden === true, 'back button should be hidden on first drawer level');
  // Tab 焦点留在抽屉内（移到最后一个可聚焦元素再 Tab 回到第一个）
  results.focus_trap = await evalJs(cdp, home.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    const focusable = [...d.querySelectorAll('a[href], button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hidden && el.offsetParent !== null);
    const last = focusable[focusable.length - 1];
    last.focus();
    return { count: focusable.length, lastIsLast: document.activeElement === last };
  })()`);
  await pressKey(cdp, home.sessionId, 'Tab', 'Tab', 9);
  await wait(120);
  results.focus_trap.afterTab = await evalJs(cdp, home.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    const focusable = [...d.querySelectorAll('a[href], button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hidden && el.offsetParent !== null);
    return { inside: d.contains(document.activeElement), atFirst: document.activeElement === focusable[0] };
  })()`);
  check(results.focus_trap.afterTab.inside && results.focus_trap.afterTab.atFirst, `focus trap failed: ${JSON.stringify(results.focus_trap)}`);
  // Esc 关闭并恢复焦点到触发按钮
  await pressKey(cdp, home.sessionId, 'Escape', 'Escape', 27);
  await wait(180);
  results.home_drawer_closed = await evalJs(cdp, home.sessionId, `(() => {
    const vis = ${H.vis};
    const d = document.querySelector('[data-nx-drawer].nx-drawer');
    return { closed: !vis(d), focusRestored: document.activeElement?.matches('#shelf article.introCard h3 button') || false, bodyLocked: document.body.classList.contains('nx-modal-open') };
  })()`);
  check(results.home_drawer_closed.closed, 'drawer did not close on Esc');
  check(results.home_drawer_closed.focusRestored, 'drawer Esc did not restore focus to opener');
  check(!results.home_drawer_closed.bodyLocked, 'body scroll lock not released');

  // 项目抽屉内：收藏按钮 + 部署清单二级抽屉
  await evalJs(cdp, home.sessionId, `(() => { const b = document.querySelector('#shelf article.introCard h3 button'); b.focus(); b.click(); })()`);
  await wait(220);
  results.home_project_extra = await evalJs(cdp, home.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    return {
      stars: !!d.querySelector('.detailStars'),
      bookmark: d.querySelectorAll('[data-nx-save]').length,
      checklistBtn: d.querySelectorAll('[data-nx-checklist]').length,
      connectBtn: d.querySelectorAll('[data-nx-connect]').length,
      rightDrawer: !d.classList.contains('is-modal'),
    };
  })()`);
  check(results.home_project_extra.stars, 'project drawer missing GitHub stars row');
  check(results.home_project_extra.bookmark >= 1, 'project drawer missing bookmark button');
  check(results.home_project_extra.checklistBtn === 1, 'project drawer missing checklist entry');
  check(results.home_project_extra.connectBtn === 1, 'project drawer missing connect entry');
  check(results.home_project_extra.rightDrawer, 'project drawer should stay right-side');
  await evalJs(cdp, home.sessionId, `document.querySelector('[data-nx-drawer] [data-nx-checklist]').click()`);
  await wait(200);
  results.home_checklist = await evalJs(cdp, home.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    const area = d.querySelector('textarea');
    return {
      title: d.querySelector('h2')?.textContent.trim() || '',
      isModal: d.classList.contains('is-modal'),
      lines: area ? area.value.split('\\n').length : 0,
      backVisible: !document.querySelector('[data-nx-back]')?.hidden,
    };
  })()`);
  check(/部署清单/.test(results.home_checklist.title), `checklist drawer title wrong: ${results.home_checklist.title}`);
  check(!results.home_checklist.isModal, 'checklist should open as right-side drawer');
  check(results.home_checklist.lines === 5, `checklist should have 5 lines: ${results.home_checklist.lines}`);
  check(results.home_checklist.backVisible, 'checklist should keep drawer back stack');
  await pressKey(cdp, home.sessionId, 'Escape', 'Escape', 27);
  await wait(180);

  // 登录入口：触发官方 auth 弹窗桥接，不自绘密码表单
  results.auth_trigger = await evalJs(cdp, home.sessionId, `(() => {
    window.__niuxOpenAuthModal = (target) => { window.__nxAuthTarget = target || 'none'; return true; };
    const signIn = document.querySelector('[data-nx-login]');
    const localForms = document.querySelectorAll('aside.sidebar form, aside.sidebar input[type="password"]').length;
    signIn?.click();
    return { signIn: !!signIn, called: window.__nxAuthTarget, localForms };
  })()`);
  check(results.auth_trigger.signIn, 'missing sidebar login button');
  check(results.auth_trigger.called !== undefined, 'login did not call auth modal bridge');
  check(results.auth_trigger.localForms === 0, 'sidebar must not render local password form');

  // 搜索（Ctrl+K）+ 键盘高亮 + Enter 打开详情 + 空态 + Esc
  await pressKey(cdp, home.sessionId, 'k', 'KeyK', 75, 2);
  await wait(250);
  results.home_search_open = await evalJs(cdp, home.sessionId, `(() => ({
    count: document.querySelectorAll('#nx-query').length,
    focused: document.activeElement?.id === 'nx-query',
    drawerVisible: (${H.vis})(document.querySelector('[data-nx-drawer]')),
    centered: document.querySelector('[data-nx-drawer]')?.classList.contains('is-modal'),
  }))()`);
  check(results.home_search_open.count === 1, 'search drawer did not open on Ctrl+K');
  check(results.home_search_open.focused, 'search input not focused');
  check(results.home_search_open.centered, 'search view should open as centered modal');
  await typeText(cdp, home.sessionId, 'immich');
  await wait(250);
  results.search_results = await evalJs(cdp, home.sessionId, `(() => ({
    input: document.querySelector('#nx-query')?.value || '',
    projectResults: document.querySelectorAll('#nx-results .searchResult[data-nx-project]').length,
    total: document.querySelectorAll('#nx-results .searchResult').length,
  }))()`);
  check(results.search_results.input === 'immich', `search input text wrong: ${results.search_results.input}`);
  check(results.search_results.projectResults >= 1, `search no project result for immich: ${JSON.stringify(results.search_results)}`);
  await pressKey(cdp, home.sessionId, 'ArrowDown', 'ArrowDown', 40);
  await wait(120);
  results.search_active = await evalJs(cdp, home.sessionId, `(() => ({
    active: document.querySelectorAll('#nx-results .searchResult.is-active').length,
    selected: document.querySelector('#nx-results .searchResult.is-active')?.getAttribute('aria-selected'),
  }))()`);
  check(results.search_active.active === 1 && results.search_active.selected === 'true', `search ArrowDown highlight failed: ${JSON.stringify(results.search_active)}`);
  await pressKey(cdp, home.sessionId, 'Enter', 'Enter', 13);
  await wait(300);
  results.search_enter = await evalJs(cdp, home.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    return { visible: (${H.vis})(d), title: document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || '', backHidden: document.querySelector('[data-nx-back]')?.hidden, stackBack: !document.querySelector('[data-nx-back]')?.hidden };
  })()`);
  check(results.search_enter.visible && /immich/i.test(results.search_enter.title), `search Enter did not open project: ${JSON.stringify(results.search_enter)}`);
  check(results.search_enter.stackBack === true, 'search result detail did not keep back stack');
  await pressKey(cdp, home.sessionId, 'Escape', 'Escape', 27);
  await wait(150);
  // 空态
  await pressKey(cdp, home.sessionId, 'k', 'KeyK', 75, 2);
  await wait(200);
  await typeText(cdp, home.sessionId, 'zzzznotfound');
  await wait(200);
  results.search_empty = await evalJs(cdp, home.sessionId, `(() => ({
    empty: document.querySelectorAll('#nx-results .searchEmpty').length,
    text: document.querySelector('#nx-results .searchEmpty')?.textContent.trim() || '',
    results: document.querySelectorAll('#nx-results .searchResult').length,
  }))()`);
  check(results.search_empty.empty === 1 && results.search_empty.results === 0, `search empty state wrong: ${JSON.stringify(results.search_empty)}`);
  await pressKey(cdp, home.sessionId, 'Escape', 'Escape', 27);
  await wait(100);

  // 进度条：内部链接点击出现（阻止真实跳转）
  results.progress = await evalJs(cdp, home.sessionId, `(() => {
    const link = document.querySelector('.moreLink');
    if (!link) return { missing: true };
    link.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true });
    link.click();
    const bar = document.querySelector('.nx-progress');
    return { missing: false, active: !!bar && bar.classList.contains('is-active'), width: bar?.style.width || '' };
  })()`);
  check(!results.progress.missing && results.progress.active, `progress bar did not activate: ${JSON.stringify(results.progress)}`);

  // 侧栏折叠 + 刷新持久
  results.rail_collapse = await evalJs(cdp, home.sessionId, `(() => {
    document.querySelector('#railToggle').click();
    return { collapsed: document.body.classList.contains('rail-collapsed'), stored: localStorage.getItem('niux:terminal:rail') };
  })()`);
  check(results.rail_collapse.collapsed && results.rail_collapse.stored === 'collapsed', `rail collapse failed: ${JSON.stringify(results.rail_collapse)}`);
  await goto(cdp, home.sessionId, BASE + '/');
  results.rail_reload = await evalJs(cdp, home.sessionId, `(() => {
    const collapsed = document.body.classList.contains('rail-collapsed');
    document.querySelector('#railToggle').click();
    localStorage.removeItem('niux:terminal:saved:v1'); localStorage.removeItem('niux:terminal:rail');
    return { collapsed };
  })()`);
  check(results.rail_reload.collapsed, 'rail collapsed state not restored after reload');

  await shot(cdp, home.sessionId, 'v16-home.png');
  results.home_console_errors = home.errors.slice(0, 5);
  check(home.errors.length === 0, `home console errors: ${home.errors.slice(0, 3).join(' | ')}`);

  // ---------- forms pages ----------
  const forms = await newPage(cdp, vp);
  created.push(forms.targetId);
  await goto(cdp, forms.sessionId, BASE + '/');
  // lookup 合法提交 -> /register/studio.niux.com
  await evalJs(cdp, forms.sessionId, `(() => {
    const form = document.querySelector('#lookup');
    const input = form.querySelector('#prefix');
    input.value = 'studio';
    document.querySelector('#suffix').value = '.niux.com';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  results.lookup_nav = await waitUrl(cdp, forms.sessionId, '/register/studio.niux.com');
  check(results.lookup_nav.endsWith('/register/studio.niux.com'), `lookup did not navigate: ${results.lookup_nav}`);
  await wait(500);
  results.register_page = await evalJs(cdp, forms.sessionId, `(() => ({ statusTitle: document.title, sidebar: document.querySelectorAll('aside.sidebar#sidebar').length, shell: document.querySelectorAll('.nx-shell').length }))()`);
  check(results.register_page.sidebar === 1 && results.register_page.shell === 1, 'register page missing unified shell');

  // GEO 合法提交 -> /geo-studio?domain=example.com 并回填
  await goto(cdp, forms.sessionId, BASE + '/');
  await evalJs(cdp, forms.sessionId, `(() => {
    document.querySelector('#tab-geo').click();
    const form = document.querySelector('#geoForm');
    const input = form.querySelector('#geoUrl');
    input.value = 'example.com/path';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  results.geo_nav = await waitUrl(cdp, forms.sessionId, '/geo-studio?domain=example.com');
  check(results.geo_nav.includes('/geo-studio?domain=example.com'), `GEO form navigate wrong: ${results.geo_nav}`);
  await wait(600);
  results.geo_prefill = await evalJs(cdp, forms.sessionId, `document.querySelector('#guest-geo-domain-input')?.value || ''`);
  check(results.geo_prefill === 'example.com', `GEO prefill wrong: ${results.geo_prefill}`);
  results.forms_console_errors = forms.errors.slice(0, 5);
  check(forms.errors.length === 0, `forms console errors: ${forms.errors.slice(0, 3).join(' | ')}`);

  // ---------- news page ----------
  const nws = await newPage(cdp, vp);
  created.push(nws.targetId);
  await goto(cdp, nws.sessionId, BASE + '/news');
  results.news_state = await evalJs(cdp, nws.sessionId, `(() => {
    const vis = ${H.vis};
    return {
      sidebar: document.querySelectorAll('aside.sidebar#sidebar').length,
      current: (document.querySelector('nav.primaryNav [aria-current="page"]')?.textContent || '').trim(),
      topics: document.querySelectorAll('#topics [data-nx-topic]').length,
      initial: document.querySelectorAll('#dispatches article.dispatch').length,
      allPressed: document.querySelector("[data-nx-topic='all']")?.getAttribute('aria-pressed'),
      expandVisible: vis(document.querySelector('#expand')),
      topicCounts: [...document.querySelectorAll('#topics [data-nx-topic] .topicCount')].map((el) => el.textContent.trim()),
    };
  })()`);
  check(results.news_state.sidebar === 1, 'news missing sidebar');
  check(results.news_state.current === '开源头条', `news nav not active: ${results.news_state.current}`);
  check(results.news_state.topics === 5, `news topics != 5: ${results.news_state.topics}`);
  check(results.news_state.initial >= 3, `news dispatch < 3: ${results.news_state.initial}`);
  check(results.news_state.allPressed === 'true', 'news default topic is not all');
  check(results.news_state.expandVisible, 'news load more is hidden by default');
  check(results.news_state.topicCounts.length === 5 && results.news_state.topicCounts.every((n) => Number(n) >= 0), `news topic counts invalid: ${JSON.stringify(results.news_state.topicCounts)}`);
  const initialDispatch = results.news_state.initial;

  await evalJs(cdp, nws.sessionId, `document.querySelector("[data-nx-topic='ai']").click()`);
  await wait(180);
  results.news_dispatch_ai = await evalJs(cdp, nws.sessionId, `(() => ({
    count: document.querySelectorAll('#dispatches article.dispatch').length,
    allAi: [...document.querySelectorAll('#dispatches article.dispatch')].every((el) => el.classList.contains('ai')),
    pressed: document.querySelector("[data-nx-topic='ai']").getAttribute('aria-pressed'),
    url: location.search,
  }))()`);
  check(results.news_dispatch_ai.count >= 1 && results.news_dispatch_ai.count <= initialDispatch, `AI topic filter wrong: ${JSON.stringify(results.news_dispatch_ai)}`);
  check(results.news_dispatch_ai.allAi, 'AI topic dispatched non-AI items');
  check(results.news_dispatch_ai.pressed === 'true', 'AI topic aria-pressed not true');
  check(results.news_dispatch_ai.url.includes('topic=ai'), `news URL missing topic=ai: ${results.news_dispatch_ai.url}`);

  // 来源筛选 URL + 刷新保留
  results.news_source = await evalJs(cdp, nws.sessionId, `(() => {
    const sel = document.querySelector('#sources');
    const opt = [...sel.options].find((o) => o.value === 'Cloudflare') || [...sel.options].find((o) => o.value);
    if (!opt) return { error: 'option not found', options: [...sel.options].map((o) => o.value) };
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { value: opt.value, url: location.search, count: document.querySelectorAll('#dispatches article.dispatch').length, label: document.querySelector('#sourceLabel')?.textContent.trim() };
  })()`);
  check(!results.news_source.error, `news source filter: ${JSON.stringify(results.news_source)}`);
  if (!results.news_source.error) {
    check(results.news_source.url.includes('source='), `news URL missing source: ${results.news_source.url}`);
    check(results.news_source.label === results.news_source.value, 'news source label mismatch');
    await goto(cdp, nws.sessionId, BASE + '/news' + results.news_source.url);
    results.news_filter_persist = await evalJs(cdp, nws.sessionId, `(() => ({
      topic: document.querySelector("[data-nx-topic='ai']")?.getAttribute('aria-pressed'),
      source: document.querySelector('#sources')?.value,
      selectLabel: document.querySelector('#sourceLabel')?.textContent.trim(),
      topics: [...document.querySelectorAll('#topics [data-nx-topic]')].map((b) => b.getAttribute('aria-pressed')),
      allAi: [...document.querySelectorAll('#dispatches article.dispatch')].every((el) => el.classList.contains('ai')),
    }))()`);
    check(results.news_filter_persist.topic === 'true', `news topic not restored after reload: ${JSON.stringify(results.news_filter_persist)}`);
    check(results.news_filter_persist.source === results.news_source.value, 'news source not restored after reload');
    check(results.news_filter_persist.allAi, 'news reload filter shows non-AI items');
  }

  // 展开/收起
  await goto(cdp, nws.sessionId, BASE + '/news?topic=all');
  results.news_expand = await evalJs(cdp, nws.sessionId, `(() => {
    const vis = ${H.vis};
    const expand = document.querySelector('#expand');
    if (!vis(expand)) return { skipped: true, total: document.querySelectorAll('#dispatches article.dispatch').length };
    const before = document.querySelectorAll('#dispatches article.dispatch').length;
    const textBefore = expand.textContent.trim();
    expand.click();
    const after = document.querySelectorAll('#dispatches article.dispatch').length;
    const textAfter = expand.textContent.trim();
    expand.click();
    const restored = document.querySelectorAll('#dispatches article.dispatch').length;
    const textRestored = expand.textContent.trim();
    return { skipped: false, before, after, restored, textBefore, textAfter, textRestored };
  })()`);
  if (!results.news_expand.skipped) {
    check(results.news_expand.after > results.news_expand.before, `news expand did not add items: ${JSON.stringify(results.news_expand)}`);
    check(results.news_expand.restored === results.news_expand.before, 'news collapse did not restore count');
    check(results.news_expand.textAfter.includes('收起') && results.news_expand.textRestored.includes('加载更多'), `news expand copy wrong: ${JSON.stringify(results.news_expand)}`);
  }

  // 头条抽屉
  const readBtn = await evalJs(cdp, nws.sessionId, `(() => { const b = document.querySelector('#dispatches article.dispatch .read'); if (!b) return false; b.click(); return true; })()`);
  if (readBtn) {
    await wait(200);
    results.news_drawer_open = await evalJs(cdp, nws.sessionId, `(() => ({ visible: (${H.vis})(document.querySelector('[data-nx-drawer]')), title: document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || '' }))()`);
    check(results.news_drawer_open.visible, 'news drawer did not open');
    await evalJs(cdp, nws.sessionId, `document.querySelector('[data-nx-close]').click()`);
    await wait(80);
  } else check(false, 'news missing .read button');

  // 空态 + 清除筛选
  results.news_empty = await evalJs(cdp, nws.sessionId, `(() => {
    const topics = [...document.querySelectorAll('#topics [data-nx-topic]')];
    const sources = [...document.querySelectorAll('#sources option')].filter((o) => o.value);
    let found = null;
    for (const t of topics) {
      t.click();
      for (const s of sources) {
        const sel = document.querySelector('#sources');
        sel.value = s.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (document.querySelector('#dispatches .searchEmpty')) { found = { topic: t.dataset.nxTopic, source: s.value, url: location.search }; break; }
      }
      if (found) break;
    }
    if (!found) return { found: false };
    const reset = document.querySelector('#dispatches [data-nx-news-reset]');
    reset?.click();
    const after = { count: document.querySelectorAll('#dispatches article.dispatch').length, empty: !!document.querySelector('#dispatches .searchEmpty'), url: location.search, allPressed: document.querySelector("[data-nx-topic='all']")?.getAttribute('aria-pressed') };
    return { found: true, ...found, reset: !!reset, after };
  })()`);
  if (results.news_empty.found) {
    check(results.news_empty.reset, 'news empty state missing reset button');
    check(!results.news_empty.after.empty && results.news_empty.after.count > 0, 'news reset filters did not restore items');
    check(results.news_empty.after.url === '', `news reset URL not cleared: ${results.news_empty.after.url}`);
    check(results.news_empty.after.allPressed === 'true', 'news reset did not select all topic');
  }
  await shot(cdp, nws.sessionId, 'v16-news.png');
  results.news_console_errors = nws.errors.slice(0, 5);
  check(nws.errors.length === 0, `news console errors: ${nws.errors.slice(0, 3).join(' | ')}`);

  // English news
  const enws = await newPage(cdp, vp);
  created.push(enws.targetId);
  await goto(cdp, enws.sessionId, BASE + '/en/news');
  results.en_news = await evalJs(cdp, enws.sessionId, `(() => ({
    lang: document.documentElement.lang,
    topics: document.querySelectorAll('#topics [data-nx-topic]').length,
    dispatches: document.querySelectorAll('#dispatches article.dispatch').length,
    current: (document.querySelector('nav.primaryNav [aria-current="page"]')?.textContent || '').trim(),
    bodyFont: getComputedStyle(document.body).fontFamily,
  }))()`);
  check(results.en_news.lang.startsWith('en'), `/en/news lang wrong: ${results.en_news.lang}`);
  check(results.en_news.topics === 5 && results.en_news.dispatches >= 3, `/en/news structure mismatch: ${JSON.stringify(results.en_news)}`);
  results.en_news_console_errors = enws.errors.slice(0, 5);
  check(enws.errors.length === 0, `en news console errors: ${enws.errors.slice(0, 3).join(' | ')}`);

  // ---------- detail page ----------
  const det = await newPage(cdp, vp);
  created.push(det.targetId);
  await goto(cdp, det.sessionId, BASE + '/projects/immich');
  results.detail = await evalJs(cdp, det.sessionId, `(() => ({
    sidebar: document.querySelectorAll('aside.sidebar#sidebar').length,
    shell: document.querySelectorAll('.nx-shell').length,
    facts: document.querySelectorAll('.facts').length,
    dds: document.querySelectorAll('.facts dd').length,
    snapshot: document.querySelector('.facts small')?.textContent.trim() || '',
    ghPanel: document.querySelectorAll('.ghPanel').length,
    checklists: document.querySelectorAll('ul.checklist li').length,
    related: document.querySelectorAll('.relatedNews [data-nx-news-encoded]').length,
    toc: document.querySelectorAll('[data-nx-toc] [data-toc-link]').length,
    copy: document.querySelectorAll('[data-nx-copy]').length,
    lightbox: document.querySelectorAll('[data-nx-lightbox]').length,
  }))()`);
  check(results.detail.sidebar === 1 && results.detail.shell === 1, 'detail missing unified shell');
  check(results.detail.facts === 1, 'detail missing facts card');
  check(results.detail.dds >= 4, 'detail facts incomplete');
  check(results.detail.snapshot.includes('快照'), `detail missing snapshot date: ${results.detail.snapshot}`);
  check(results.detail.ghPanel === 1, 'detail missing ghPanel');
  check(results.detail.checklists >= 1, 'detail missing checklist');
  check(results.detail.related >= 1, 'detail missing related news');
  check(results.detail.toc >= 4, 'detail missing toc links');
  check(results.detail.copy === 1, 'detail missing copy button');
  check(results.detail.lightbox === 1, 'detail missing lightbox button');

  // 复制按钮 -> toast
  await evalJs(cdp, det.sessionId, `document.querySelector('[data-nx-copy]').click()`);
  await wait(1600);
  results.detail_copy_toast = await evalJs(cdp, det.sessionId, `(() => {
    const stack = document.querySelector('#niux-toast-stack');
    return { count: stack?.children.length || 0, text: (stack?.textContent || '').trim().slice(0, 80) };
  })()`);
  check(results.detail_copy_toast.count >= 1 && results.detail_copy_toast.text.length > 0, `copy produced no toast: ${JSON.stringify(results.detail_copy_toast)}`);

  // 灯箱 open + Esc close + 焦点恢复
  results.detail_lightbox = await evalJs(cdp, det.sessionId, `(() => {
    const b = document.querySelector('[data-nx-lightbox]');
    b.focus(); b.click();
    const lb = document.querySelector('.nx-lightbox');
    return { open: !!lb && !lb.hidden, role: lb?.getAttribute('role'), aria: lb?.getAttribute('aria-modal'), focusInside: lb?.contains(document.activeElement) || false };
  })()`);
  check(results.detail_lightbox.open && results.detail_lightbox.role === 'dialog' && results.detail_lightbox.aria === 'true', `lightbox open failed: ${JSON.stringify(results.detail_lightbox)}`);
  check(results.detail_lightbox.focusInside, 'lightbox did not move focus inside');
  await pressKey(cdp, det.sessionId, 'Escape', 'Escape', 27);
  await wait(150);
  results.detail_lightbox_closed = await evalJs(cdp, det.sessionId, `(() => {
    const lb = document.querySelector('.nx-lightbox');
    return { closed: !lb || lb.hidden, focusRestored: document.activeElement?.matches('[data-nx-lightbox]') || false };
  })()`);
  check(results.detail_lightbox_closed.closed, 'lightbox did not close on Esc');
  check(results.detail_lightbox_closed.focusRestored, 'lightbox did not restore focus');

  // 目录点击滚动 + 高亮
  await evalJs(cdp, det.sessionId, `document.querySelector('[data-toc-link="view"]').click()`);
  await wait(900);
  results.detail_toc = await evalJs(cdp, det.sessionId, `(() => ({
    hash: location.hash,
    active: document.querySelector('[data-nx-toc] [data-toc-link].is-active')?.getAttribute('data-toc-link') || '',
    activeCount: document.querySelectorAll('[data-nx-toc] [data-toc-link].is-active').length,
    current: document.querySelector('[data-nx-toc] [data-toc-link][aria-current="location"]')?.getAttribute('data-toc-link') || '',
  }))()`);
  check(results.detail_toc.activeCount === 1 && results.detail_toc.active === 'view', `toc active link wrong: ${JSON.stringify(results.detail_toc)}`);

  // 相关头条 -> 抽屉；如有关联项目则二级 + 上一步返回
  results.detail_related = await evalJs(cdp, det.sessionId, `(() => {
    const b = document.querySelector('.relatedNews [data-nx-news-encoded]');
    if (!b) return { missing: true };
    b.scrollIntoView(); b.click();
    return { clicked: true };
  })()`);
  await wait(300);
  results.detail_related_open = await evalJs(cdp, det.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    return { visible: (${H.vis})(d), title: document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || '', hasRelatedProject: !!document.querySelector('[data-nx-drawer-body] [data-nx-project]') };
  })()`);
  check(results.detail_related_open.visible, `detail related news drawer did not open: ${JSON.stringify(results.detail_related_open)}`);
  if (results.detail_related_open.hasRelatedProject) {
    await evalJs(cdp, det.sessionId, `document.querySelector('[data-nx-drawer-body] [data-nx-project]').click()`);
    await wait(250);
    results.detail_back = await evalJs(cdp, det.sessionId, `(() => ({ depthBackVisible: document.querySelector('[data-nx-back]')?.hidden === false, title2: document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || '' }))()`);
    check(results.detail_back.depthBackVisible, 'drawer second level missing back button');
    await evalJs(cdp, det.sessionId, `document.querySelector('[data-nx-back]').click()`);
    await wait(250);
    results.detail_back.titleBack = await evalJs(cdp, det.sessionId, `document.querySelector('[data-nx-drawer-body] h2')?.textContent.trim() || ''`);
    check(results.detail_back.titleBack === results.detail_related_open.title, `drawer back title mismatch: ${JSON.stringify(results.detail_back)}`);
  }
  await evalJs(cdp, det.sessionId, `document.querySelector('[data-nx-close]')?.click()`);
  await wait(120);
  await shot(cdp, det.sessionId, 'v16-detail.png');
  results.detail_console_errors = det.errors.slice(0, 5);
  check(det.errors.length === 0, `detail console errors: ${det.errors.slice(0, 3).join(' | ')}`);

  // English detail
  const enDet = await newPage(cdp, vp);
  created.push(enDet.targetId);
  await goto(cdp, enDet.sessionId, BASE + '/en/projects/immich');
  results.en_detail = await evalJs(cdp, enDet.sessionId, `(() => ({
    lang: document.documentElement.lang,
    snapshot: document.querySelector('.facts small')?.textContent.trim() || '',
    back: document.querySelector('.detailHero .actions a:last-child')?.getAttribute('href') || '',
    factsTitle: document.querySelector('.facts h3')?.textContent.trim() || '',
    sidebarBrand: document.querySelector('aside.sidebar .brand')?.getAttribute('href') || '',
  }))()`);
  check(results.en_detail.lang.startsWith('en'), `/en/projects lang wrong: ${results.en_detail.lang}`);
  check(results.en_detail.snapshot.includes('Data snapshot'), `en detail snapshot label wrong: ${results.en_detail.snapshot}`);
  check(results.en_detail.factsTitle === 'Project facts', `en detail facts title wrong: ${results.en_detail.factsTitle}`);
  check(results.en_detail.back.includes('/en'), `en detail back link wrong: ${results.en_detail.back}`);
  check(results.en_detail.sidebarBrand.startsWith('/en'), `en detail sidebar brand wrong: ${results.en_detail.sidebarBrand}`);
  results.en_detail_console_errors = enDet.errors.slice(0, 5);
  check(enDet.errors.length === 0, `en detail console errors: ${enDet.errors.slice(0, 3).join(' | ')}`);

  // ---------- /login 302 launcher spot check ----------
  results.login_launchers = {};
  for (const launcher of ['/login', '/en/login']) {
    const resp = await fetch(BASE + launcher, { redirect: 'manual' });
    const location = resp.headers.get('location') || '';
    const cacheControl = resp.headers.get('cache-control') || '';
    results.login_launchers[launcher] = { status: resp.status, location, cacheControl };
    const loc = new URL(location, BASE);
    const expectedPath = launcher === '/en/login' ? '/en' : '/';
    check(resp.status === 302, `${launcher}: expected 302 launcher, got ${resp.status}`);
    check(loc.pathname === expectedPath && loc.searchParams.get('login') === '1', `${launcher}: unexpected redirect ${location}`);
    check(cacheControl.includes('no-store'), `${launcher}: missing Cache-Control no-store`);
  }

  // ---------- unified shell spot check ----------
  const shell = await newPage(cdp, vp);
  created.push(shell.targetId);
  results.shell_pages = {};
  results.shell_page_errors = {};
  for (const path of ['/dashboard', '/admin', '/help', '/pricing', '/en', '/404']) {
    const prevErrors = shell.errors.length;
    await goto(cdp, shell.sessionId, BASE + path);
    const info = await evalJs(cdp, shell.sessionId, `(() => ({
      url: location.pathname,
      theme: document.documentElement.dataset.theme,
      sidebar: document.querySelectorAll('aside.sidebar#sidebar').length,
      shell: document.querySelectorAll('.nx-shell').length,
      topbar: document.querySelectorAll('[data-nx-topbar]').length,
    }))()`);
    results.shell_pages[path] = info;
    // /404 的 HTTP 404 资源日志属于浏览器预期提示，不计入页面脚本错误
    const pageErrors = shell.errors.slice(prevErrors).filter((err) => !(path === '/404' && /status of 404/.test(err)));
    results.shell_page_errors[path] = pageErrors;
    check(info.theme === 'terminal', `${path} theme not terminal: ${info.theme}`);
    check(info.sidebar === 1 && info.shell === 1 && info.topbar === 1, `${path} missing unified shell: ${JSON.stringify(info)}`);
    check(pageErrors.length === 0, `${path} console errors: ${pageErrors.slice(0, 3).join(' | ')}`);
  }

  // ---------- mobile ----------
  const mob = await newPage(cdp, { width: 390, height: 844 }, { mobile: true, dsf: 2 });
  created.push(mob.targetId);
  await goto(cdp, mob.sessionId, BASE + '/');
  results.mobile_overflow = await evalJs(cdp, mob.sessionId, `(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))()`);
  check(!(results.mobile_overflow.sw > results.mobile_overflow.cw + 2), `mobile horizontal overflow: ${JSON.stringify(results.mobile_overflow)}`);
  await evalJs(cdp, mob.sessionId, `document.querySelector('#mobileMenu').click()`);
  await wait(200);
  results.mobile_drawer = await evalJs(cdp, mob.sessionId, `(() => { const vis = ${H.vis}; return { body_open: document.body.classList.contains('nav-open'), sidebar_visible: vis(document.querySelector('aside.sidebar#sidebar')), expanded: document.querySelector('#mobileMenu').getAttribute('aria-expanded') }; })()`);
  check(results.mobile_drawer.body_open && results.mobile_drawer.sidebar_visible, `mobile drawer did not open: ${JSON.stringify(results.mobile_drawer)}`);
  check(results.mobile_drawer.expanded === 'true', 'mobile menu aria-expanded not true');
  await pressKey(cdp, mob.sessionId, 'Escape', 'Escape', 27);
  await wait(200);
  results.mobile_drawer_closed = await evalJs(cdp, mob.sessionId, `(() => ({ body_open: document.body.classList.contains('nav-open'), expanded: document.querySelector('#mobileMenu').getAttribute('aria-expanded') }))()`);
  check(!results.mobile_drawer_closed.body_open, 'mobile drawer did not close on Esc');
  check(results.mobile_drawer_closed.expanded === 'false', 'mobile menu aria-expanded not reset');
  // 移动端详情抽屉全宽可滚动
  await evalJs(cdp, mob.sessionId, `document.querySelector('#shelf article.introCard h3 button')?.click()`);
  await wait(250);
  results.mobile_drawer_panel = await evalJs(cdp, mob.sessionId, `(() => {
    const d = document.querySelector('[data-nx-drawer]');
    const r = d?.getBoundingClientRect();
    return { visible: (${H.vis})(d), width: Math.round(r?.width || 0), vw: window.innerWidth };
  })()`);
  check(results.mobile_drawer_panel.visible, 'mobile detail drawer did not open');
  await shot(cdp, mob.sessionId, 'v16-mobile.png', false);
  results.mobile_console_errors = mob.errors.slice(0, 5);
  check(mob.errors.length === 0, `mobile console errors: ${mob.errors.slice(0, 3).join(' | ')}`);

  // 清理本测试写入的本地存储
  await evalJs(cdp, home.sessionId, `localStorage.removeItem('niux:terminal:saved:v1'); localStorage.removeItem('niux:terminal:rail');`).catch(() => {});
} finally {
  for (const t of created) await cdp.send('Target.closeTarget', { targetId: t }).catch(() => {});
  try { ws.close(); } catch {}
}

const out = { base: BASE, transport: 'cdp-attach-existing-chrome', results, failures, ok: failures.length === 0 };
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
