import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir: string, exts: string[], acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, exts, acc);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      acc.push(fullPath);
    }
  }
  return acc;
}

function rel(filePath: string): string {
  return path.relative(ROOT, filePath).replace(/\\/g, '/');
}

const astroFiles = walkFiles(SRC_DIR, ['.astro']);
const scriptFiles = walkFiles(path.join(SRC_DIR, 'scripts'), ['.ts']);

let passed = 0;
const tests: Array<{ name: string; fn: () => void }> = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

// 1. Required standardized UI primitives exist
test('Standard UI component primitives exist under src/components/ui/', () => {
  const required = [
    'src/components/ui/Button.astro',
    'src/components/ui/Alert.astro',
    'src/components/ui/FormActionBar.astro',
    'src/components/ui/Modal.astro',
    'src/components/ui/ConfirmModal.astro',
    'src/components/ui/EmptyState.astro',
  ];
  for (const f of required) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `Missing required UI primitive: ${f}`);
  }
});

// 2. Ban native <dialog> and .showModal() across the codebase (Safari 14 / macOS 11 compatibility)
test('Zero native <dialog> tags or .showModal() calls exist in src/', () => {
  const violations: string[] = [];
  for (const file of [...astroFiles, ...scriptFiles]) {
    const content = fs.readFileSync(file, 'utf-8');
    if (/<dialog\b/i.test(content)) {
      violations.push(`${rel(file)}: contains native <dialog>`);
    }
    if (/\.showModal\s*\(/.test(content)) {
      violations.push(`${rel(file)}: calls .showModal()`);
    }
  }
  assert.deepEqual(violations, [], `Native dialog violations:\n${violations.join('\n')}`);
});

// 3. Ban browser-blocking window.alert / window.confirm / window.prompt
test('Zero window.alert / window.confirm / window.prompt calls exist in src/', () => {
  const violations: string[] = [];
  for (const file of [...astroFiles, ...scriptFiles]) {
    const content = fs.readFileSync(file, 'utf-8');
    if (/\bwindow\.(alert|confirm|prompt)\s*\(/.test(content)) {
      violations.push(`${rel(file)}: uses browser-blocking window.alert/confirm/prompt`);
    }
  }
  assert.deepEqual(violations, [], `Blocking dialog violations:\n${violations.join('\n')}`);
});

// 4. Every <button> tag across src/ must declare an explicit type attribute
test('All <button> elements explicitly specify a type attribute', () => {
  const violations: string[] = [];
  for (const file of astroFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    const matches = content.match(/<button\b[\s\S]*?>/g) || [];
    for (const tag of matches) {
      if (!/\btype\s*=/.test(tag)) {
        violations.push(`${rel(file)}: <button> missing type= -> ${tag.replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(violations, [], `Buttons missing explicit type:\n${violations.join('\n')}`);
});

// 5. All standardized modal backdrops provide ARIA dialog semantics and a close control
test('All [data-modal-backdrop] components enforce ARIA dialog attributes and close controls', () => {
  const modalFiles = astroFiles.filter((f) => fs.readFileSync(f, 'utf-8').includes('data-modal-backdrop'));
  assert.ok(modalFiles.length >= 2, 'Expected Modal.astro and ConfirmModal.astro to define data-modal-backdrop');
  for (const file of modalFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(
      /role="(dialog|alertdialog)"/.test(content),
      `${rel(file)}: modal backdrop missing role="dialog" or role="alertdialog"`
    );
    assert.ok(
      content.includes('aria-modal="true"'),
      `${rel(file)}: modal backdrop missing aria-modal="true"`
    );
    assert.ok(
      content.includes('aria-labelledby='),
      `${rel(file)}: modal backdrop missing aria-labelledby`
    );
  }
});

// 6. All save/config pages and modal forms use standardized FormActionBar / paired action bar
test('All save/config pages and business modal forms use paired FormActionBar with Cancel/Reset + Primary', () => {
  const requiredFormFiles = [
    'src/pages/admin/settings.astro',
    'src/pages/admin/inventory.astro',
    'src/pages/admin/registrations.astro',
    'src/pages/admin/dns-monitor.astro',
    'src/pages/admin/users.astro',
    'src/pages/admin/geo.astro',
    'src/pages/settings/[id].astro',
    'src/pages/register/[domain].astro',
    'src/pages/dashboard/domains.astro',
    'src/components/views/CommunityView.astro',
    'src/components/views/DomainDetailsView.astro',
  ];

  for (const relPath of requiredFormFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
    assert.ok(
      content.includes('<FormActionBar') || content.includes('data-form-action-bar'),
      `${relPath}: missing standardized <FormActionBar> / data-form-action-bar`
    );
    assert.ok(
      content.includes('attachFormGuard'),
      `${relPath}: missing attachFormGuard() dirty-state tracking`
    );
  }

  // Admin settings must have 4 paired FormActionBar blocks (security, cms, plans, geo) and tab-switch dirty confirmation
  const adminSettings = fs.readFileSync(path.join(ROOT, 'src/pages/admin/settings.astro'), 'utf-8');
  const barCount = (adminSettings.match(/<FormActionBar\b/g) || []).length;
  assert.equal(barCount, 4, `admin/settings.astro should have 4 FormActionBar components, found ${barCount}`);
  assert.ok(
    adminSettings.includes('confirmDiscardIfDirty'),
    'admin/settings.astro must guard tab switching with confirmDiscardIfDirty'
  );
});

// 7. No raw window.location.reload() in Astro business views (breaks cookie-less preview sessions)
test('Zero raw window.location.reload() calls exist in Astro pages/components', () => {
  const violations: string[] = [];
  for (const file of astroFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    if (/window\.location\.reload\s*\(/.test(content)) {
      violations.push(`${rel(file)}: calls window.location.reload() instead of navigateWithPreviewSession()`);
    }
  }
  assert.deepEqual(violations, [], `Raw reload violations:\n${violations.join('\n')}`);
});

// 8. Alert component enforces hairline border discipline (no thick border-l-4 accent stripes)
test('Alert.astro uses hairline borders (no border-l-4) and semantic ARIA live attributes', () => {
  const alertSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/Alert.astro'), 'utf-8');
  assert.equal(alertSrc.includes('border-l-4'), false, 'Alert.astro must not use border-l-4');
  assert.ok(alertSrc.includes('aria-live='), 'Alert.astro must set aria-live');
  assert.ok(alertSrc.includes('data-ui-alert='), 'Alert.astro must set data-ui-alert');
});

// 9. Storefront & user service copy stays brand-focused (no vendor-centric DNS/KV/SSL marketing mentions)
test('Storefront and user service copy excludes vendor-centric Cloudflare DNS/KV/SSL branding', () => {
  const checkedFiles = [
    'src/components/views/HomeView.astro',
    'src/components/views/PricingView.astro',
    'src/components/views/SuffixLandingView.astro',
    'src/components/astro/Footer.astro',
    'src/components/astro/DomainSearchModal.astro',
    'src/pages/dashboard.astro',
    'src/pages/register/[domain].astro',
    'src/pages/settings/[id].astro',
    'src/pages/llms.txt.ts',
    'src/lib/defaults.ts',
    'src/lib/guides.ts',
    'src/scripts/ui.ts',
  ];

  const bannedPhrases = [
    /Cloudflare\s*边缘\s*DNS/i,
    /Cloudflare\s+Edge\s+DNS/i,
    /Cloudflare\s+Anycast/i,
    /CLOUDFLARE\s+EDGE/i,
    /Cloudflare\s+KV/i,
    /Cloudflare\s+Workers\s+KV/i,
    /Cloudflare\s+Edge\s+SSL/i,
    /Cloudflare\s+Zone\s*同步/i,
    /Cloudflare\s+DNS\s+platform/i,
    /Cloudflare\s+DNS\s+management/i,
  ];

  const violations: string[] = [];
  for (const relPath of checkedFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
    for (const pattern of bannedPhrases) {
      if (pattern.test(content)) {
        violations.push(`${relPath}: matched banned vendor service phrase ${pattern}`);
      }
    }
  }
  assert.deepEqual(violations, [], `Vendor copy violations:\n${violations.join('\n')}`);
});

// 10. HeroTelemetryPanel enforces live chart accessibility, reduced-motion, and preview linkage
test('HeroTelemetryPanel provides accessible tabs, reduced-motion guard, and live FQDN preview linkage', () => {
  const telemetryPath = path.join(ROOT, 'src/components/astro/HeroTelemetryPanel.astro');
  assert.ok(fs.existsSync(telemetryPath), 'Missing HeroTelemetryPanel.astro');
  const src = fs.readFileSync(telemetryPath, 'utf-8');
  assert.ok(src.includes('data-hero-telemetry'), 'Missing data-hero-telemetry attribute');
  assert.ok(src.includes('role="tablist"'), 'Missing role="tablist"');
  assert.ok(src.includes('motion-reduce:animate-none'), 'Missing prefers-reduced-motion guard on live indicator');
  assert.ok(src.includes('id="preview-fqdn"'), 'Missing #preview-fqdn search preview linkage');
  assert.ok(src.includes('id="telemetry-curve-svg"'), 'Missing #telemetry-curve-svg curve chart');
  assert.ok(src.includes('id="telemetry-world-svg"'), 'Missing #telemetry-world-svg global map');
});

// 11. GeoStudioView enforces standardized modals, reduced-motion, tabular numerals & visualization cockpit
test('GeoStudioView provides accessible visualization cockpit, radar/trend SVGs, lift simulator, and standard modal', () => {
  const geoPath = path.join(ROOT, 'src/components/views/GeoStudioView.astro');
  assert.ok(fs.existsSync(geoPath), 'Missing GeoStudioView.astro');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/geo-studio.astro')), 'Missing /geo-studio page');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/en/geo-studio.astro')), 'Missing /en/geo-studio page');
  const src = fs.readFileSync(geoPath, 'utf-8');
  assert.ok(src.includes('data-geo-studio="true"'), 'Missing data-geo-studio root marker');
  assert.ok(src.includes('id="geo-radar-svg"'), 'Missing 5D Before/After radar chart SVG');
  assert.ok(src.includes('id="geo-trend-svg"'), 'Missing action-annotated trend SVG');
  assert.ok(src.includes('id="geo-sim-checklist"'), 'Missing What-If ranking lift simulator');
  assert.ok(src.includes('id="geo-credits-dialog"'), 'Missing standardized credits modal');
  assert.ok(src.includes('tabular-nums'), 'Missing tabular-nums on numeric telemetry');
  assert.ok(src.includes('motion-reduce:transition-none'), 'Missing reduced-motion guard');
});

// 12. Public GEO marketing view, unified UserLayout console routes, and Admin GEO operations console exist
test('Public GEO marketing, unified UserLayout console, and Admin GEO ops pages meet architecture contract', () => {
  const requiredPages = [
    'src/layouts/UserLayout.astro',
    'src/components/views/GeoMarketingView.astro',
    'src/pages/dashboard.astro',
    'src/pages/dashboard/domains.astro',
    'src/pages/dashboard/geo.astro',
    'src/pages/dashboard/credits.astro',
    'src/pages/admin/geo.astro',
    'src/pages/api/geo/guest-check.ts',
    'src/pages/api/admin/geo/overview.ts',
    'src/pages/api/admin/geo/credits.ts',
    'src/pages/api/admin/geo/hosted.ts',
  ];
  for (const relPath of requiredPages) {
    assert.ok(fs.existsSync(path.join(ROOT, relPath)), `Missing required GEO console artifact: ${relPath}`);
  }
  const mkt = fs.readFileSync(path.join(ROOT, 'src/components/views/GeoMarketingView.astro'), 'utf-8');
  assert.ok(mkt.includes('id="guest-geo-check-form"'), 'GeoMarketingView missing guest quick-check form');
  assert.ok(mkt.includes('data-auth-redirect'), 'GeoMarketingView missing post-login redirect bridge');
});

// 13. ThemeSpec v1 drives all NiuX surfaces; no hardcoded auth status palette remnants
test('ThemeSpec v1 is wired through layouts, admin, Tailwind and login without hardcoded status colors', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'src/lib/theme-spec.ts')), 'Missing ThemeSpec parser/consumer');
  assert.ok(fs.existsSync(path.join(ROOT, 'tests/fixtures/theme-v1-vectors.json')), 'Missing ThemeSpec vectors fixture');
  const terminalLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/layouts/TerminalLayout.astro'), 'utf-8');
  assert.ok(terminalLayoutSrc.includes('ThemeStyle'), 'TerminalLayout must render ThemeStyle');
  for (const layout of ['BaseLayout.astro', 'UserLayout.astro', 'AdminLayout.astro']) {
    const src = fs.readFileSync(path.join(ROOT, 'src/layouts', layout), 'utf-8');
    assert.ok(src.includes('TerminalLayout'), `${layout} must delegate to TerminalLayout`);
    assert.equal(/<html\b/.test(src), false, `${layout} must not render its own html shell`);
  }
  const loginViewPath = path.join(ROOT, 'src/components/views/LoginView.astro');
  assert.equal(fs.existsSync(loginViewPath), false, 'Empty LoginView shell must be removed; /login is a 302 launcher');
  const bandPanel = fs.readFileSync(path.join(ROOT, 'src/components/admin/BandIntegrationsPanel.astro'), 'utf-8');
  assert.equal(
    /(?:bg|text|border|from|to)-(?:emerald|amber|rose|sky|blue|green|yellow|red|orange|purple|violet|indigo)-[0-9]{2,3}/.test(bandPanel),
    false,
    'BandIntegrationsPanel still contains hardcoded palette classes'
  );
  const settings = fs.readFileSync(path.join(ROOT, 'src/pages/admin/settings.astro'), 'utf-8');
  assert.ok(settings.includes('id="cms-theme-json"'), 'Admin settings missing ThemeSpec JSON editor');
  assert.ok(settings.includes('validateThemeSpecForWrite'), 'Admin settings must validate ThemeSpec on save');
  const tailwind = fs.readFileSync(path.join(ROOT, 'tailwind.config.js'), 'utf-8');
  assert.ok(tailwind.includes('--radius-lg'), 'Tailwind must map radius to ThemeSpec variables');
  assert.ok(tailwind.includes('--band-shadow-sm'), 'Tailwind must map shadows to ThemeSpec variables');
  const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
  assert.equal(/\[data-theme="(?:midnight|forest|ocean)"\]/.test(css), false, 'Legacy palettes must not be hardcoded in index.css');
  assert.ok(css.includes('--color-ring:'), 'index.css must provide a ThemeSpec ring token fallback');
  assert.ok(
    /:focus-visible\s*\{[^}]*outline:[^;]*var\(--color-ring\)/.test(css),
    'index.css must render focus-visible outlines from the resolved ring token'
  );
});

test('Login reuses the auth-provided modal in place and /login is a 302 launcher', () => {
  const loginViewPath = path.join(ROOT, 'src/components/views/LoginView.astro');
  assert.equal(fs.existsSync(loginViewPath), false, 'Empty LoginView host must be removed');
  const ui = fs.readFileSync(path.join(ROOT, 'src/scripts/ui.ts'), 'utf-8');
  const modalRoot = fs.readFileSync(path.join(ROOT, 'src/components/astro/AuthModalRoot.astro'), 'utf-8');
  const modalScript = fs.readFileSync(path.join(ROOT, 'src/scripts/bandAuthModal.ts'), 'utf-8');
  const terminalLayoutForAuth = fs.readFileSync(path.join(ROOT, 'src/layouts/TerminalLayout.astro'), 'utf-8');
  const bandPanel = fs.readFileSync(path.join(ROOT, 'src/components/admin/BandIntegrationsPanel.astro'), 'utf-8');
  assert.ok(terminalLayoutForAuth.includes('AuthModalRoot'), 'TerminalLayout must mount the auth-provided modal root');
  for (const layout of ['BaseLayout.astro', 'UserLayout.astro', 'AdminLayout.astro']) {
    const src = fs.readFileSync(path.join(ROOT, 'src/layouts', layout), 'utf-8');
    assert.ok(src.includes('TerminalLayout'), `${layout} must delegate to TerminalLayout`);
    assert.equal(src.includes('niux-auth-dialog'), false, `${layout} must not render local login modal`);
    assert.equal(src.includes('sign-in-user'), false, `${layout} must not render local developer login shortcut`);
    assert.equal(src.includes('sign-in-admin'), false, `${layout} must not render local admin login shortcut`);
  }
  for (const gateLayout of ['UserLayout.astro', 'AdminLayout.astro']) {
    const src = fs.readFileSync(path.join(ROOT, 'src/layouts', gateLayout), 'utf-8');
    assert.ok(src.includes('data-nx-login'), `${gateLayout} gate CTA must open the SDK modal in place`);
    assert.ok(src.includes('<noscript>'), `${gateLayout} gate must keep a no-JS /login launcher fallback`);
  }
  assert.equal(ui.includes('sign-in-user'), false, 'ui.ts must not handle local developer login shortcut');
  assert.equal(ui.includes('sign-in-admin'), false, 'ui.ts must not handle local admin login shortcut');
  const openAuthBlock = ui.slice(
    ui.indexOf('export function openAuthDialog'),
    ui.indexOf('export async function signOut')
  );
  assert.ok(openAuthBlock.includes('__niuxOpenAuthModal'), 'openAuthDialog must open the SDK modal first');
  assert.ok(openAuthBlock.includes('showToast'), 'openAuthDialog must show visible feedback when the modal is unavailable');
  assert.equal(openAuthBlock.includes('location.assign'), false, 'openAuthDialog must not navigate to an empty /login shell');
  assert.ok(modalRoot.includes('id="niux-auth-root"'), 'AuthModalRoot must render the SDK mount point');
  assert.ok(modalRoot.includes('installBandAuthModal'), 'AuthModalRoot must install the SDK modal');
  assert.ok(modalRoot.includes("searchParams.get('login')"), 'AuthModalRoot must drive autoOpen from login=1');
  assert.equal(modalRoot.includes('isLoginRoute'), false, 'AuthModalRoot must not tie autoOpen to a login route');
  assert.ok(modalScript.includes('mountBandAuthModal'), 'Modal script must use mountBandAuthModal from @band-auth/web');
  assert.ok(modalScript.includes('bffBasePath'), 'Modal script must bind the first-party BFF base path');
  assert.ok(modalScript.includes('refreshSession'), 'Popup callback flow must refresh the SDK session');
  assert.equal(modalScript.includes('isLoginPath'), false, 'Modal script must not special-case login routes');
  assert.ok(modalScript.includes('auth_error'), 'Modal script must surface OIDC failure feedback');
  assert.equal(bandPanel.includes('站点自建登录页'), false, 'Admin must not describe /login as a self-built login page');
  assert.ok(bandPanel.includes('@band-auth/web'), 'Admin must describe the official SDK modal');
  assert.ok(bandPanel.includes('302 启动入口'), 'Admin must describe /login as a 302 launcher');
  for (const route of ['start.ts', 'callback.ts', 'logout.ts', 'authorize.ts', 'session.ts']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'src/pages/api/auth', route)), `Missing auth BFF route: ${route}`);
  }
  for (const loginPage of ['src/pages/login.astro', 'src/pages/en/login.astro']) {
    const src = fs.readFileSync(path.join(ROOT, loginPage), 'utf-8');
    assert.ok(src.includes('resolveLoginEntryLocation'), `${loginPage} must use the shared 302 launcher`);
    assert.ok(src.includes('Astro.redirect('), `${loginPage} must redirect instead of rendering a login page`);
    assert.equal(src.includes('LoginView'), false, `${loginPage} must not render LoginView`);
    assert.equal(src.includes('BaseLayout'), false, `${loginPage} must not render a site shell`);
    assert.equal(src.includes('<form'), false, `${loginPage} must not hand-roll a login form`);
  }
});

// 14. Primary surfaces must use the resolved primary-foreground token (white fails on dark-mode light primary)
test('Primary surfaces consume the resolved primary-foreground token instead of hardcoded white', () => {
  const violations: string[] = [];
  for (const file of [...astroFiles, ...scriptFiles]) {
    const lines = fs.readFileSync(file, 'utf-8').split('\n');
    lines.forEach((line, index) => {
      if (/\bbg-primary\b/.test(line) && /\btext-white\b/.test(line)) {
        violations.push(`${rel(file)}:${index + 1}: bg-primary combined with hardcoded text-white`);
      }
      if (/hover:bg-primary\b/.test(line) && /hover:text-white\b/.test(line)) {
        violations.push(`${rel(file)}:${index + 1}: hover:bg-primary combined with hardcoded hover:text-white`);
      }
    });
  }
  assert.deepEqual(violations, [], `Primary foreground violations:\n${violations.join('\n')}`);
});

// 15. Button disabled state must stay readable through tokens instead of whole-element opacity
test('Button disabled state uses tokenized surface/muted/border colors', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/ui/Button.astro'), 'utf-8');
  assert.ok(src.includes('disabled:bg-surface'), 'Button.astro must set disabled:bg-surface');
  assert.ok(src.includes('disabled:text-text-muted'), 'Button.astro must set disabled:text-text-muted');
  assert.ok(src.includes('disabled:border-border'), 'Button.astro must set disabled:border-border');
  assert.equal(src.includes('disabled:opacity-50'), false, 'Button.astro must not fade disabled labels with opacity-50');
});

// 16. Terminal theme has one ThemeSpec v1 source; no hardcoded palette fallbacks or stale theme names
test('Terminal theme is sourced from design/niux-terminal.theme.json and consumed without hardcoded hex', () => {
  const jsonPath = path.join(ROOT, 'design/niux-terminal.theme.json');
  assert.ok(fs.existsSync(jsonPath), 'Missing design/niux-terminal.theme.json');
  const spec = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  assert.equal(spec.schemaVersion, 1, 'Terminal ThemeSpec must be schemaVersion 1');
  assert.equal(spec.mode, 'dark', 'Terminal ThemeSpec must declare mode: dark');
  assert.equal(spec.preset, 'dark-terminal', 'Terminal ThemeSpec must use preset dark-terminal');
  for (const key of ['primary', 'background', 'surface', 'foreground', 'muted', 'border', 'ring', 'danger', 'success', 'warning']) {
    assert.match(String(spec.color?.[key] || ''), /^#[0-9a-fA-F]{6}$/, `Invalid terminal color token: ${key}`);
  }
  assert.equal(spec.radius, '8px', 'Terminal radius must stay 8px');

  const luminance = (hex: string): number => {
    const channels = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const contrast = (a: string, b: string): number => {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  assert.ok(contrast(spec.color.foreground, spec.color.background) >= 4.5, 'foreground/background contrast must pass WCAG AA');
  assert.ok(contrast(spec.color.foreground, spec.color.surface) >= 4.5, 'foreground/surface contrast must pass WCAG AA');
  assert.ok(contrast(spec.color.muted, spec.color.background) >= 3, 'muted/background contrast must stay legible');

  const themeSpecSrc = fs.readFileSync(path.join(ROOT, 'src/lib/theme-spec.ts'), 'utf-8');
  assert.ok(themeSpecSrc.includes('design/niux-terminal.theme.json'), 'theme-spec.ts must import the terminal ThemeSpec JSON');
  assert.equal(
    /export const DEFAULT_NIUX_THEME_SPEC: ThemeSpecV1 = \{/.test(themeSpecSrc),
    false,
    'DEFAULT_NIUX_THEME_SPEC must not hardcode its palette inline'
  );
  assert.ok(themeSpecSrc.includes('html[data-theme="terminal"]'), 'buildThemeCss must emit the terminal selector');

  const tailwind = fs.readFileSync(path.join(ROOT, 'tailwind.config.js'), 'utf-8');
  assert.ok(tailwind.includes("'primary-foreground'"), 'tailwind.config.js must expose the primary-foreground token');
  assert.ok(tailwind.includes('data-theme="terminal"'), 'tailwind darkMode selector must include terminal');

  const fallbackViolations: string[] = [];
  for (const file of [...astroFiles, ...scriptFiles]) {
    const src = fs.readFileSync(file, 'utf-8');
    if (/var\(--[a-z-]+,\s*#[0-9a-fA-F]{3,8}\)/.test(src)) {
      fallbackViolations.push(`${rel(file)}: hardcoded hex fallback inside var()`);
    }
  }
  assert.deepEqual(fallbackViolations, [], `Hardcoded token fallbacks:\n${fallbackViolations.join('\n')}`);

  const legacyThemePattern = /['"](?:midnight|forest|ocean)['"]/;
  for (const relPath of ['src/types.ts', 'src/lib/defaults.ts', 'src/scripts/ui.ts', 'src/scripts/bandAuthModal.ts']) {
    const src = fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
    assert.equal(legacyThemePattern.test(src), false, `${relPath} still references removed legacy themes`);
  }
  const modal = fs.readFileSync(path.join(ROOT, 'src/scripts/bandAuthModal.ts'), 'utf-8');
  assert.ok(modal.includes("theme === 'light' ? 'light' : 'dark'"), 'bandAuthModal must treat terminal and legacy dark themes as dark');

  const proxy = fs.readFileSync(path.join(ROOT, 'src/pages/api/auth/band/[...path].ts'), 'utf-8');
  for (const allowed of ['/platform/sso/discover', '/oauth2/authorize', '/list-sessions', '/revoke-session', '/revoke-other-sessions', '/link-social', '/api-key/', '/phone-number/']) {
    assert.ok(proxy.includes(`'${allowed}'`), `Band Auth proxy allowlist missing SDK path: ${allowed}`);
  }
  assert.equal(proxy.includes("'/platform/sso/'"), false, 'Use exact /platform/sso/discover instead of the broad /platform/sso/ prefix');

  // Future terminal shell files must not introduce raw hex literals.
  const terminalStyleFiles: string[] = [];
  for (const candidate of [
    path.join(ROOT, 'src/styles/nx-terminal.css'),
    path.join(ROOT, 'src/components/terminal'),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    const stat = fs.statSync(candidate);
    if (stat.isDirectory()) {
      for (const f of walkFiles(candidate, ['.astro', '.ts', '.css'])) terminalStyleFiles.push(f);
    } else {
      terminalStyleFiles.push(candidate);
    }
  }
  const hexLeaks: string[] = [];
  for (const file of terminalStyleFiles) {
    const src = fs.readFileSync(file, 'utf-8');
    if (/#[0-9a-fA-F]{3,8}\b/.test(src)) hexLeaks.push(`${rel(file)}: raw hex literal`);
  }
  assert.deepEqual(hexLeaks, [], `Terminal shell files must consume ThemeSpec tokens:\n${hexLeaks.join('\n')}`);
});

test('terminal shell reset must not outrank concrete control classes', () => {
  const cssPath = path.join(ROOT, 'src/styles/nx-terminal.css');
  // Strip comments before inspecting selectors (comments describe the bug and
  // contain example selectors that would otherwise trigger false positives).
  const css = fs.readFileSync(cssPath, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  // Global element resets (button/select/input/a) must be wrapped in :where() so
  // their specificity is 0. Otherwise .nx-shell button (0,2,1) overrides
  // concrete control classes like .signIn/.finder/.primary (0,1,0), silently
  // stripping background/border/padding/color. See UI_ENGINEERING_STANDARDS.md §1.
  const bareReset = /(?:^|\n)\s*\.nx-shell\s+(a|button|select|input|h1|h2|h3|p)\b/;
  assert.equal(
    bareReset.test(css),
    false,
    'nx-terminal.css element resets must use :where(.nx-shell), not bare .nx-shell (specificity would outrank control classes)',
  );
  const whereReset = /:where\(\.nx-shell\)\s+button/;
  assert.ok(whereReset.test(css), 'nx-terminal.css must wrap the button reset in :where(.nx-shell)');
  // Primary CTA must set an explicit accessible foreground token.
  const primaryRule = css.match(/\.primary(?![\w-])[^{]*\{[^}]*\}/);
  assert.ok(primaryRule, 'nx-terminal.css must define a .primary control');
  assert.match(primaryRule![0], /color:\s*var\(--accent-ink\)/, '.primary must set color:var(--accent-ink) for AA contrast');
});

test('Unified terminal shell, self-hosted fonts, theme contract, new routes and interactions stay wired', () => {
  const fontsCss = fs.readFileSync(path.join(ROOT, 'src/styles/fonts.css'), 'utf-8');
  assert.ok(/['"]Plus Jakarta Sans['"]/.test(fontsCss), 'fonts.css must declare Plus Jakarta Sans');
  assert.ok(/['"]JetBrains Mono['"]/.test(fontsCss), 'fonts.css must declare JetBrains Mono');
  assert.ok(fontsCss.includes('/fonts/plus-jakarta-sans-latin.woff2'), 'fonts.css must reference self-hosted Jakarta woff2');
  assert.ok(fontsCss.includes('/fonts/jetbrains-mono-latin.woff2'), 'fonts.css must reference self-hosted JetBrains woff2');
  for (const font of ['plus-jakarta-sans-latin.woff2', 'jetbrains-mono-latin.woff2', 'material-symbols-outlined.v2.woff2']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'public/fonts', font)), `Missing self-hosted font file: ${font}`);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8').includes("@import './styles/fonts.css'"), 'index.css must import fonts.css');
  assert.ok(fs.readFileSync(path.join(ROOT, 'src/styles/nx-terminal.css'), 'utf-8').includes("@import './fonts.css'"), 'nx-terminal.css must import fonts.css');

  const contractPath = path.join(ROOT, 'design/theme-contract.json');
  assert.ok(fs.existsSync(contractPath), 'Missing design/theme-contract.json');
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf-8'));
  for (const key of ['presets', 'defaultThemeTokens', 'defaultDarkColors', 'gridLines', 'dotColors', 'contrastInk']) {
    assert.ok(contract[key], `theme-contract.json missing ${key}`);
  }
  const themeSpecSrc = fs.readFileSync(path.join(ROOT, 'src/lib/theme-spec.ts'), 'utf-8');
  assert.ok(themeSpecSrc.includes('design/theme-contract.json'), 'theme-spec.ts must import design/theme-contract.json');
  assert.ok(themeSpecSrc.includes('"Plus Jakarta Sans"'), 'FONT_STACKS.system must use Plus Jakarta Sans');
  assert.ok(themeSpecSrc.includes('"JetBrains Mono"'), 'FONT_STACKS.mono must use JetBrains Mono');

  const terminalLayout = fs.readFileSync(path.join(ROOT, 'src/layouts/TerminalLayout.astro'), 'utf-8');
  for (const needle of [
    'TerminalIcons', 'Sidebar', 'TerminalTopBar', 'SiteFooter',
    'data-nx-drawer', 'data-nx-overlay', 'niux-toast-stack',
    'initGlobalUi', "import '../scripts/terminalShell'",
    'data-theme="terminal"', '/fonts/plus-jakarta-sans-latin.woff2', 'ConfirmModal', 'DomainSearchModal',
  ]) {
    assert.ok(terminalLayout.includes(needle), `TerminalLayout missing wired element: ${needle}`);
  }

  for (const route of [
    'src/pages/projects/[slug].astro',
    'src/pages/en/projects/[slug].astro',
    'src/pages/en/news.astro',
    'src/pages/register/index.astro',
    'src/pages/api/oss/home.ts',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, route)), `Missing unified route: ${route}`);
  }
  const legacyDetail = fs.readFileSync(path.join(ROOT, 'src/pages/p/[slug].astro'), 'utf-8');
  assert.ok(/Astro\.redirect\(/.test(legacyDetail), '/p/[slug] must redirect to the canonical detail route');
  assert.ok(legacyDetail.includes('/projects/'), '/p/[slug] must redirect to /projects/[slug]');
  const ossSeed = fs.readFileSync(path.join(ROOT, 'src/lib/ossSeed.ts'), 'utf-8');
  assert.equal(ossSeed.includes('"/p/'), false, 'ossSeed must not link to legacy /p/ routes');

  const shellScript = fs.readFileSync(path.join(ROOT, 'src/scripts/terminalShell.ts'), 'utf-8');
  for (const needle of [
    '#nx-query', 'data-nx-saved', 'data-nx-back', 'data-nx-save', 'data-nx-copy',
    'data-nx-lightbox', 'data-nx-news-encoded', 'data-nx-toc', 'data-nx-login',
    'niux:terminal:saved:v1', 'niux:terminal:rail', '/api/oss/home', '/register/',
    '?domain=${encodeURIComponent', 'ArrowDown', 'ArrowUp', 'trapDrawerFocus', 'storage',
  ]) {
    assert.ok(shellScript.includes(needle), `terminalShell.ts missing interaction contract: ${needle}`);
  }
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(shellScript), false, 'terminalShell.ts must not contain raw hex literals');
  assert.equal(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(shellScript), false, 'terminalShell.ts must not contain empty catch blocks');

  // v5 landing contracts: no hardcoded content, standard icon入口, no list lightbox.
  for (const needle of ['nx-v5-shell.css', "import '../scripts/terminalV5'"]) {
    assert.ok(terminalLayout.includes(needle), `TerminalLayout missing v5 wiring: ${needle}`);
  }
  for (const filePath of [
    'src/pages/projects/index.astro', 'src/pages/en/projects/index.astro',
    'src/components/terminal/ProjectsView.astro', 'src/scripts/terminalV5.ts',
  ]) assert.ok(fs.existsSync(path.join(ROOT, filePath)), `Missing v5 file: ${filePath}`);
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/terminal/Sidebar.astro'), 'utf-8');
  assert.equal(sidebarSrc.includes('user.email'), false, 'Sidebar must not render plaintext email');
  assert.ok(sidebarSrc.includes('role="menu"'), 'Sidebar account menu must expose role=menu');
  const footerSrc = fs.readFileSync(path.join(ROOT, 'src/components/terminal/SiteFooter.astro'), 'utf-8');
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(footerSrc), false, 'SiteFooter must not expose a plaintext email address');
  assert.ok(footerSrc.includes('data-source-note') && footerSrc.includes('class="to-top"'), 'SiteFooter must keep source note and back-to-top');
  for (const file of [
    'src/components/terminal/HomeTerminalView.astro',
    'src/components/terminal/NewsTerminalView.astro',
    'src/components/terminal/ProjectsView.astro',
  ]) {
    const view = fs.readFileSync(path.join(ROOT, file), 'utf-8');
    assert.equal(/<(article|div|section)[^>]*data-nx-lightbox/.test(view), false, `${file} must bind lightbox to a button/control`);
  }
  for (const file of [
    'src/scripts/terminalV5.ts', 'src/scripts/terminalHome.ts', 'src/scripts/terminalNews.ts',
    'src/scripts/terminalLibrary.ts', 'src/scripts/terminalDetail.ts',
  ]) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf-8');
    assert.equal(/'immich'|"immich"/.test(source), false, `${file} must not hardcode project slugs`);
  }
});

test('All src files avoid raw hex color literals outside the theme contract JSON', () => {
  const leaks: string[] = [];
  for (const file of walkFiles(SRC_DIR, ['.astro', '.ts', '.css'])) {
    const src = fs.readFileSync(file, 'utf-8')
      .replace(/&#\d+;|&#x[0-9a-fA-F]+;/g, '');
    if (/#[0-9a-fA-F]{3,8}\b/.test(src)) leaks.push(rel(file));
  }
  assert.deepEqual(leaks, [], `Raw hex color literals found outside design/theme-contract.json:\n${leaks.join('\n')}`);
});

console.log('Running L1 UI standardization static gate...');
for (const t of tests) {
  t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} L1 UI standardization checks passed.`);
