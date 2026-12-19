import { shell, v5Data } from './terminalV5Data';
import { showToast } from './ui';



function initHome(): void {
  const maybeRoot = document.querySelector<HTMLElement>('[data-v5-home-page]');
  const maybeData = v5Data();
  if (!maybeRoot || !maybeData) return;
  const root = maybeRoot;
  const data = maybeData;
  const isEn = data.lang === 'en';

  const projects = data.projects;
  const params = new URLSearchParams(window.location.search);

  const copy = isEn ? {
    layouts: [
      { key: 'a', label: 'A Terminal index', desc: 'Layout A · Terminal index: scan projects row by row like a package manager, with core data and editorial notes only — no large images, ideal for quick comparison.' },
      { key: 'b', label: 'B Spotlight catalog', desc: 'Layout B · Spotlight + compact catalog: one highly active project as a horizontal feature (copy left, image right), with the rest as a compact text catalog.' },
      { key: 'c', label: 'C Environment matrix', desc: 'Layout C · Deployment environment matrix: group projects into Bento panels by Cloudflare, VPS, local deployment and more — pick by your own environment first.' },
    ],
    projects: (n: number) => `${n} projects`,
    commits: (n: string) => `${n} commits`,
    total: (n: string) => `total ${n}`,
    last52: '52 weeks',
    snap: 'Snapshot',
    desc: 'All',
    empty: 'No projects in this environment yet.',
    matrixNote: 'Grouped by each project’s first deployment environment; switch the Environment filter above to focus on one.',
    domain: 'Domain',
    geo: 'GEO audit',
    save: 'Save',
    viewDetails: 'View details',
    featured: 'Featured',
    stack: 'Stack',
    actions: 'Actions',
    view52: '52w',
    week: 'weeks',
    peak: 'peak',
    commitsWord: 'commits',
    openProject: 'Open project',
    details: 'details',
    filterByEnv: 'Filter by environment',
    filterAllLabel: 'All environments',
    openLibraryAria: 'Open project library filtered by',
    openLibraryTitle: 'Open project library filtered by',
    envAria: 'environment',
    moreProjects: 'More deployable projects',
    lookupLoading: 'Checking availability…',
    lookupAvailable: 'is available to apply for.',
    lookupUnavailable: 'is not available right now.',
    lookupAlternatives: 'You can also check:',
    lookupFailed: 'Lookup failed. Please try again shortly.',
    lookupInvalid: 'Use 1–63 lowercase letters, numbers or hyphens; it cannot start or end with a hyphen.',
    lookupAction: 'Continue to registration →',
    geoInvalid: 'Enter a valid http(s) project URL, e.g. https://your-project.example',
    geoRedirect: 'Opening GEO studio with',
    domainPrefill: (name: string, host: string) => `Filled ${name}: checking ${host}`,
    geoPrefill: (name: string, url: string) => url ? `Filled ${name} reference URL: ${url}` : `Switched to GEO audit (${name} has no public URL yet)`,
    geoNoUrl: (name: string) => `Switched to GEO audit (${name} has no public URL yet)`,
  } : {
    layouts: [
      { key: 'a', label: 'A 终端索引', desc: '方案 A · 终端索引列表：像包管理器一样逐行扫描，只展示核心数据与文字观点，无大图，适合快速比较。' },
      { key: 'b', label: 'B 主推目录', desc: '方案 B · 主推 + 紧凑目录：1 个高活跃项目横版主推（左文右图），其余项目以紧凑文字目录排列。' },
      { key: 'c', label: 'C 环境矩阵', desc: '方案 C · 部署环境矩阵：按 Cloudflare / VPS / 本地部署等环境分组成 Bento 面板，先按自己的环境选项目。' },
    ],
    projects: (n: number) => `${n} 个项目`,
    commits: (n: string) => `${n} 次提交`,
    total: (n: string) => `共 ${n} 个`,
    last52: '近 52 周',
    snap: '快照',
    desc: '全部环境',
    empty: '当前环境暂时没有项目。',
    matrixNote: '按项目的首选部署环境归类；切换上方「部署环境」可只看某一个环境。',
    domain: '配域名',
    geo: '测 GEO',
    save: '收藏',
    viewDetails: '查看详情',
    featured: '主推',
    stack: '技术栈',
    actions: '操作',
    view52: '52 周',
    week: '周',
    peak: '峰值',
    commitsWord: '次提交',
    openProject: '查看',
    details: '项目详情',
    filterByEnv: '按部署环境筛选',
    filterAllLabel: '全部环境',
    openLibraryAria: '在项目库查看',
    openLibraryTitle: '在项目库查看',
    envAria: '部署环境',
    moreProjects: '更多可部署项目',
    lookupLoading: '正在查询…',
    lookupAvailable: '可以申请。',
    lookupUnavailable: '暂不可用。',
    lookupAlternatives: '也可以看看：',
    lookupFailed: '查询失败，请稍后重试。',
    lookupInvalid: '请输入 1–63 位小写字母、数字或连字符，且不能以连字符开头结尾。',
    lookupAction: '前往注册 →',
    geoInvalid: '请输入有效的 http(s) 项目网址，例如 https://your-project.example',
    geoRedirect: '即将进入 GEO 工作台：',
    domainPrefill: (name: string, host: string) => `已带入 ${name}：查询 ${host}`,
    geoPrefill: (name: string, url: string) => `已带入 ${name} 参考网址：${url}`,
    geoNoUrl: (name: string) => `已切到 GEO 检测（${name} 暂无公开网址）`,
  };


  function activateSvc(svc: 'domain' | 'geo', focusTab = false): void {
    document.querySelectorAll<HTMLElement>('[data-nx-svc]').forEach((tab) => {
      const on = tab.dataset.nxSvc === svc;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focusTab) tab.focus({ preventScroll: true });
    });
    ['domain', 'geo'].forEach((key) => {
      const panel = document.getElementById(`svc-${key}`);
      if (panel) panel.hidden = key !== svc;
    });
  }


  function toDomain(slug: string): void {
    const p = projects.find((x) => x.slug === slug);
    if (!p) return;
    activateSvc('domain');
    document.getElementById('domains')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const prefix = document.getElementById('prefix') as HTMLInputElement | null;
    if (prefix) {
      prefix.value = p.slug;
      window.setTimeout(() => prefix.focus({ preventScroll: true }), 260);
    }
    const suffix = (document.getElementById('suffix') as HTMLSelectElement | null)?.value || '';
    showToast(copy.domainPrefill(p.name, `${p.slug}${suffix}`), 'info');
  }

  function toGeo(slug: string): void {
    const p = projects.find((x) => x.slug === slug);
    if (!p) return;

    activateSvc('geo');
    document.getElementById('domains')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const input = document.getElementById('geoUrl') as HTMLInputElement | null;
    if (input) {
      input.value = '';
      window.setTimeout(() => input.focus({ preventScroll: true }), 260);
    }
    showToast(isEn ? 'Enter your live site URL' : '请输入你已上线的网址', 'info');
  }

  function clearOut(out: HTMLElement | null): void {
    if (!out) return;
    out.hidden = true;
    out.textContent = '';
  }

  function bindLookup(): void {
    const form = document.getElementById('lookup') as HTMLFormElement | null;
    const prefix = document.getElementById('prefix') as HTMLInputElement | null;
    const suffix = document.getElementById('suffix') as HTMLSelectElement | null;
    const out = document.querySelector<HTMLElement>('[data-lookup-result]');
    if (!form || !prefix || !suffix) return;
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    let seq = 0;
    prefix.addEventListener('input', () => {
      prefix.removeAttribute('aria-invalid');
      clearOut(out);
    });
    suffix.addEventListener('change', () => clearOut(out));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = prefix.value.trim().toLowerCase();
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) {
        prefix.setAttribute('aria-invalid', 'true');
        if (out) { out.hidden = false; out.textContent = copy.lookupInvalid; }
        prefix.focus();
        return;
      }
      const rawSuffix = suffix.value.trim();
      if (!rawSuffix) {
        if (out) { out.hidden = false; out.textContent = isEn ? 'Domain registration is temporarily closed.' : '当前暂未开放域名注册。'; }
        return;
      }
      const normalizedSuffix = rawSuffix.startsWith('.') ? rawSuffix : `.${rawSuffix}`;
      const requestId = ++seq;
      if (out) { out.hidden = false; out.textContent = copy.lookupLoading; }
      if (submit) submit.disabled = true;
      const url = `/api/domains/check?name=${encodeURIComponent(value)}&suffix=${encodeURIComponent(normalizedSuffix)}`;
      fetch(url, { headers: { accept: 'application/json' }, credentials: 'same-origin' })
        .then(async (response) => {
          const payload = await response.json().catch(() => null) as {
            available?: boolean; reason?: string; label?: string; fullAddress?: string;
            alternatives?: Array<{ fullAddress?: string; available?: boolean; reason?: string }>;
            error?: string;
          } | null;
          if (!response.ok || !payload) throw new Error(payload?.error || `HTTP ${response.status}`);
          return payload;
        })
        .then((payload) => {
          if (requestId !== seq || !out) return;
          const full = payload.fullAddress || `${value}${normalizedSuffix}`;
          out.hidden = false;
          out.textContent = '';
          if (payload.available) {
            out.append(`${full} ${copy.lookupAvailable} `);
            const link = document.createElement('a');
            link.href = `/register/${encodeURIComponent(full)}`;
            link.textContent = copy.lookupAction;
            out.append(link);
          } else {
            out.textContent = `${full} ${copy.lookupUnavailable}${payload.reason ? `${isEn ? ' ' : ''}${payload.reason}` : ''}`;
            const alternatives = (payload.alternatives || []).filter((item) => item.available && item.fullAddress).slice(0, 3);
            if (alternatives.length) {
              out.append(` ${copy.lookupAlternatives} `);
              alternatives.forEach((item, index) => {
                if (index) out.append(isEn ? ', ' : '、');
                const link = document.createElement('a');
                link.href = `/register/${encodeURIComponent(item.fullAddress || '')}`;
                link.textContent = item.fullAddress || '';
                out.append(link);
              });
            }
          }
        })
        .catch((error) => {
          console.warn('[terminalHome] domain lookup failed', error);
          if (requestId !== seq || !out) return;
          out.hidden = false;
          out.textContent = copy.lookupFailed;
        })
        .finally(() => {
          if (submit) submit.disabled = false;
        });
    });
  }

  function bindGeoForm(): void {
    const form = document.getElementById('geoForm') as HTMLFormElement | null;
    const input = document.getElementById('geoUrl') as HTMLInputElement | null;
    const out = document.querySelector<HTMLElement>('[data-geo-result]');
    if (!form || !input) return;
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      clearOut(out);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const raw = input.value.trim();
      const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
      let url: URL | null = null;
      try {
        url = raw ? new URL(withScheme) : null;
      } catch (error) {
        console.warn('[terminalHome] invalid GEO URL input', raw, error);
      }
      if (!url || !['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || /\s/.test(url.hostname)) {
        input.setAttribute('aria-invalid', 'true');
        if (out) { out.hidden = false; out.textContent = copy.geoInvalid; }
        input.focus();
        return;
      }
      if (out) { out.hidden = false; out.textContent = `${copy.geoRedirect} ${url.hostname}`; }
      const base = isEn ? '/en/geo-studio' : '/geo-studio';
      window.location.href = `${base}?domain=${encodeURIComponent(url.hostname)}`;
    });
  }

  function bindEvents(): void {
    document.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (!target) return;
      const pic = target.closest<HTMLButtonElement>('[data-pic]');
      const big = root.querySelector<HTMLButtonElement>('#bigShot');
      if (pic && big && pic.dataset.pic) {
        root.querySelectorAll('[data-pic]').forEach((button) => button.setAttribute('aria-pressed', String(button === pic)));
        big.dataset.nxLightbox = pic.dataset.pic;
        const img = big.querySelector('img');
        if (img) { img.src = pic.dataset.pic; img.alt = pic.getAttribute('aria-label') || ''; }
        return;
      }
      const svcTab = target.closest<HTMLElement>('[data-nx-svc]');
      if (svcTab && root.contains(svcTab)) {
        activateSvc(svcTab.dataset.nxSvc === 'geo' ? 'geo' : 'domain');
        return;
      }
      const step = target.closest<HTMLElement>('[data-step-target]');
      if (step && root.contains(step)) {
        const dest = step.dataset.stepTarget;
        if (dest === 'projects') {
          document.getElementById('projects')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          activateSvc(dest === 'geo' ? 'geo' : 'domain');
          document.getElementById('domains')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      const toD = target.closest<HTMLElement>('[data-nx-to-domain]');
      if (toD && root.contains(toD)) {
        event.stopImmediatePropagation();
        shell()?.closeDrawer();
        toDomain(toD.dataset.nxToDomain || '');
        return;
      }
      const toG = target.closest<HTMLElement>('[data-nx-to-geo]');
      if (toG && root.contains(toG)) {
        event.stopImmediatePropagation();
        shell()?.closeDrawer();
        toGeo(toG.dataset.nxToGeo || '');
        return;
      }
    });


    document.querySelectorAll<HTMLElement>('[data-nx-svc]').forEach((tab) => {
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        activateSvc(tab.dataset.nxSvc === 'domain' ? 'geo' : 'domain', true);
      });
    });
  }

  function applyDeepLink(): void {
    const pre = params.get('prefix');
    if (pre) {
      const p = projects.find((x) => x.slug === pre);
      if (p) {
        activateSvc('domain');
        const input = document.getElementById('prefix') as HTMLInputElement | null;
        if (input) input.value = p.slug;
        document.getElementById('domains')?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }
    const geo = params.get('geo');
    if (geo) {
      const p = projects.find((x) => x.slug === geo);
      if (p) {

        activateSvc('geo');
        const input = document.getElementById('geoUrl') as HTMLInputElement | null;
        if (input) input.value = '';
        document.getElementById('domains')?.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }
    if (window.location.hash === '#domains' && !pre && !geo) activateSvc('domain');
  }


  bindEvents();
  bindLookup();
  bindGeoForm();
  applyDeepLink();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHome);
} else {
  initHome();
}
