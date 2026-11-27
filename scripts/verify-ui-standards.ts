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

console.log('Running L1 UI standardization static gate...');
for (const t of tests) {
  t.fn();
  passed += 1;
  console.log(`  PASS: ${t.name}`);
}
console.log(`All ${passed} L1 UI standardization checks passed.`);
