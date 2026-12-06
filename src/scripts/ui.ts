import { downloadCsv, type CsvColumn } from '../utils/csvExport';
import {
  FormDirtyTracker,
  ModalStateMachine,
  ToastQueueManager,
  type FormSnapshot,
  type ToastItem,
  type ToastType,
} from './uiControllers';

export { downloadCsv, type CsvColumn, type ToastType };

const PREVIEW_TOKEN_KEY = 'niux_preview_session';
const PREVIEW_NAV_MODE_KEY = 'niux_preview_nav_mode';
const WINDOW_NAME_PREFIX = '__NIUX_PREVIEW__:';
let memoryPreviewToken: string | null = null;
let memoryPreviewNavMode: boolean | null = null;

function readWindowNamePreview(): { token?: string; nav?: boolean } | null {
  try {
    if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      return JSON.parse(window.name.slice(WINDOW_NAME_PREFIX.length)) as { token?: string; nav?: boolean };
    }
  } catch {
    // ignore
  }
  return null;
}

function writeWindowNamePreview(token: string | null, nav: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (!token) {
      if (typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
        window.name = '';
      }
      return;
    }
    window.name = `${WINDOW_NAME_PREFIX}${JSON.stringify({ token, nav })}`;
  } catch {
    // ignore
  }
}

function getPreviewSessionToken(): string | null {
  if (memoryPreviewToken) return memoryPreviewToken;
  try {
    const fromSession = sessionStorage.getItem(PREVIEW_TOKEN_KEY);
    if (fromSession) {
      memoryPreviewToken = fromSession;
      return fromSession;
    }
  } catch {
    // ignore
  }
  try {
    const fromLocal = localStorage.getItem(PREVIEW_TOKEN_KEY);
    if (fromLocal) {
      memoryPreviewToken = fromLocal;
      return fromLocal;
    }
  } catch {
    // ignore
  }
  const fromWin = readWindowNamePreview();
  if (fromWin?.token) {
    memoryPreviewToken = fromWin.token;
    return fromWin.token;
  }
  return null;
}

function setPreviewSessionToken(token: string, useInPlaceNav?: boolean): void {
  memoryPreviewToken = token;
  const navFlag = typeof useInPlaceNav === 'boolean' ? useInPlaceNav : isPreviewNavMode();
  try {
    sessionStorage.setItem(PREVIEW_TOKEN_KEY, token);
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(PREVIEW_TOKEN_KEY, token);
  } catch {
    // ignore
  }
  if (typeof useInPlaceNav === 'boolean') {
    setPreviewNavMode(useInPlaceNav);
  }
  writeWindowNamePreview(token, navFlag);
}

function setPreviewNavMode(enabled: boolean): void {
  memoryPreviewNavMode = enabled;
  try {
    sessionStorage.setItem(PREVIEW_NAV_MODE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(PREVIEW_NAV_MODE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
  if (memoryPreviewToken) {
    writeWindowNamePreview(memoryPreviewToken, enabled);
  }
}

function isPreviewNavMode(): boolean {
  if (memoryPreviewNavMode !== null) return memoryPreviewNavMode;
  try {
    const v = sessionStorage.getItem(PREVIEW_NAV_MODE_KEY) ?? localStorage.getItem(PREVIEW_NAV_MODE_KEY);
    if (v === '1') {
      memoryPreviewNavMode = true;
      return true;
    }
    if (v === '0') {
      memoryPreviewNavMode = false;
      return false;
    }
  } catch {
    // ignore
  }
  const fromWin = readWindowNamePreview();
  if (typeof fromWin?.nav === 'boolean') {
    memoryPreviewNavMode = fromWin.nav;
    return fromWin.nav;
  }
  return Boolean(getPreviewSessionToken());
}

function clearPreviewSessionToken(): void {
  memoryPreviewToken = null;
  memoryPreviewNavMode = null;
  try {
    sessionStorage.removeItem(PREVIEW_TOKEN_KEY);
    sessionStorage.removeItem(PREVIEW_NAV_MODE_KEY);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(PREVIEW_TOKEN_KEY);
    localStorage.removeItem(PREVIEW_NAV_MODE_KEY);
  } catch {
    // ignore
  }
  writeWindowNamePreview(null, false);
}

function isNavigableSameOriginHtmlUrl(url: URL): boolean {
  if (url.origin !== window.location.origin) return false;
  const p = url.pathname;
  if (p.endsWith('.xml') || p.endsWith('.txt') || p.endsWith('.json') || p.startsWith('/api/')) {
    return false;
  }
  return true;
}

function buildPreviewUrl(rawUrl: string, forceToken?: string): string {
  const token = forceToken || (isPreviewNavMode() ? getPreviewSessionToken() : null);
  if (!token) return rawUrl;
  try {
    const u = new URL(rawUrl, window.location.origin);
    if (!isNavigableSameOriginHtmlUrl(u)) return rawUrl;
    u.searchParams.set('_niux_s', token);
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function decorateAnchorElement(link: HTMLAnchorElement): void {
  const token = getPreviewSessionToken();
  if (!token || !isPreviewNavMode()) return;
  if (link.hasAttribute('download') || link.target === '_blank') return;
  const rawHref = link.getAttribute('href') || '';
  if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
    return;
  }
  try {
    const u = new URL(link.href, window.location.origin);
    if (!isNavigableSameOriginHtmlUrl(u)) return;
    if (u.searchParams.get('_niux_s') !== token) {
      u.searchParams.set('_niux_s', token);
      link.setAttribute('href', `${u.pathname}${u.search}${u.hash}`);
    }
  } catch {
    // ignore invalid href
  }
}

function decorateAllPreviewLinks(): void {
  if (!getPreviewSessionToken() || !isPreviewNavMode()) return;
  document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => decorateAnchorElement(a));
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { skipPreviewAuth?: boolean } = {}
): Promise<T> {
  const { skipPreviewAuth, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers || {});
  headers.set('X-Requested-With', 'fetch');
  if (fetchOptions.body && !headers.has('Content-Type') && typeof fetchOptions.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  let effectiveUrl = url;
  if (!skipPreviewAuth) {
    const previewToken = getPreviewSessionToken();
    if (previewToken) {
      if (!headers.has('X-NIUX-Preview-Session')) {
        headers.set('X-NIUX-Preview-Session', previewToken);
      }
      if (isPreviewNavMode()) {
        try {
          const parsed = new URL(url, window.location.origin);
          if (parsed.origin === window.location.origin && !parsed.searchParams.has('_niux_s')) {
            parsed.searchParams.set('_niux_s', previewToken);
            effectiveUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
          }
        } catch {
          // ignore
        }
      }
    }
  }

  const res = await fetch(effectiveUrl, {
    credentials: 'include',
    cache: 'no-store',
    ...fetchOptions,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

/* =========================================================================
 * Standardized Button Loading State & Inline Alert Helpers
 * ========================================================================= */

export function setButtonLoading(
  btn: HTMLButtonElement | HTMLElement | null,
  loading: boolean,
  loadingText?: string
): void {
  if (!btn) return;
  const button = btn as HTMLButtonElement;
  const spinner = button.querySelector('[data-btn-spinner]') as HTMLElement | null;
  const icons = button.querySelectorAll('[data-btn-icon]');
  const label = button.querySelector('[data-btn-label]') as HTMLElement | null;

  if (loading) {
    if (!button.dataset.prevDisabled) {
      button.dataset.prevDisabled = button.disabled ? '1' : '0';
    }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    spinner?.classList.remove('hidden');
    icons.forEach((ic) => ic.classList.add('hidden'));
    if (loadingText) {
      if (label) {
        if (!button.dataset.origLabel) button.dataset.origLabel = label.textContent || '';
        label.textContent = loadingText;
      } else {
        if (!button.dataset.origLabel) button.dataset.origLabel = button.textContent || '';
        button.textContent = loadingText;
      }
    }
  } else {
    button.disabled = button.dataset.prevDisabled === '1';
    delete button.dataset.prevDisabled;
    button.removeAttribute('aria-busy');
    spinner?.classList.add('hidden');
    icons.forEach((ic) => ic.classList.remove('hidden'));
    if (button.dataset.origLabel !== undefined) {
      if (label) {
        label.textContent = button.dataset.origLabel;
      } else {
        button.textContent = button.dataset.origLabel;
      }
      delete button.dataset.origLabel;
    }
  }
}

export function showInlineAlert(
  idOrEl: string | HTMLElement | null,
  message: string,
  title?: string
): void {
  const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  if (!el) return;
  const msgEl = el.querySelector('[data-alert-message]') as HTMLElement | null;
  const titleEl = el.querySelector('[data-alert-title]') as HTMLElement | null;
  if (title !== undefined && titleEl) {
    titleEl.textContent = title;
  }
  if (msgEl) {
    msgEl.textContent = message;
  } else {
    el.textContent = message;
  }
  el.classList.remove('hidden');
}

export function hideInlineAlert(idOrEl: string | HTMLElement | null): void {
  const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  if (!el) return;
  el.classList.add('hidden');
}

/* =========================================================================
 * Standardized Form Dirty-State Tracking & Unsaved Protection
 * ========================================================================= */

export interface FormGuardHandle {
  container: HTMLElement;
  isDirty: () => boolean;
  sync: () => boolean;
  reset: (silent?: boolean) => void;
  commit: () => void;
  destroy: () => void;
}

export interface FormGuardOptions {
  getExtraState?: () => FormSnapshot;
  applyExtraReset?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  resetToast?: string;
  pageScope?: boolean;
}

const activeFormGuards = new Set<FormGuardHandle>();
const containerGuardMap = new WeakMap<HTMLElement, FormGuardHandle>();

function captureDomSnapshot(container: HTMLElement, getExtra?: () => FormSnapshot): FormSnapshot {
  const snap: FormSnapshot = {};
  const fields = container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([data-ignore-dirty]), select:not([data-ignore-dirty]), textarea:not([data-ignore-dirty])'
  );
  const radioGroups = new Set<string>();
  let anonIdx = 0;

  fields.forEach((field) => {
    const key = field.id || field.name || `_f_${anonIdx++}`;
    if (field instanceof HTMLInputElement && field.type === 'radio') {
      const groupKey = field.name || key;
      if (!radioGroups.has(groupKey)) {
        radioGroups.add(groupKey);
        const checked = container.querySelector<HTMLInputElement>(
          `input[type="radio"][name="${CSS.escape(groupKey)}"]:checked`
        );
        snap[`radio:${groupKey}`] = checked ? checked.value : '';
      }
      return;
    }
    if (field instanceof HTMLInputElement && field.type === 'checkbox') {
      const checkboxKey = field.id ? `chk:${field.id}` : `chk:${field.name || key}:${field.value}`;
      snap[checkboxKey] = field.checked;
      return;
    }
    snap[`val:${key}`] = field.value;
  });

  if (getExtra) {
    const extra = getExtra();
    for (const [k, v] of Object.entries(extra)) {
      snap[`extra:${k}`] = v;
    }
  }
  return snap;
}

function restoreDomSnapshot(container: HTMLElement, baseline: FormSnapshot): void {
  const fields = container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([data-ignore-dirty]), select:not([data-ignore-dirty]), textarea:not([data-ignore-dirty])'
  );
  let anonIdx = 0;

  fields.forEach((field) => {
    const key = field.id || field.name || `_f_${anonIdx++}`;
    if (field instanceof HTMLInputElement && field.type === 'radio') {
      const groupKey = field.name || key;
      const targetVal = baseline[`radio:${groupKey}`];
      if (typeof targetVal === 'string') {
        field.checked = field.value === targetVal;
      }
      return;
    }
    if (field instanceof HTMLInputElement && field.type === 'checkbox') {
      const checkboxKey = field.id ? `chk:${field.id}` : `chk:${field.name || key}:${field.value}`;
      const targetVal = baseline[checkboxKey];
      if (typeof targetVal === 'boolean') {
        field.checked = targetVal;
      }
      return;
    }
    const targetVal = baseline[`val:${key}`];
    if (typeof targetVal === 'string') {
      field.value = targetVal;
    }
  });
}

export function attachFormGuard(
  containerOrId: string | HTMLElement | null,
  options: FormGuardOptions = {}
): FormGuardHandle | null {
  const container =
    typeof containerOrId === 'string' ? document.getElementById(containerOrId) : containerOrId;
  if (!container) return null;

  const existing = containerGuardMap.get(container);
  if (existing) {
    existing.destroy();
  }

  const updateIndicators = (dirty: boolean) => {
    container.dataset.dirty = dirty ? 'true' : 'false';
    container.querySelectorAll<HTMLElement>('[data-dirty-indicator]').forEach((el) => {
      el.classList.toggle('hidden', !dirty);
    });
    container.querySelectorAll<HTMLButtonElement>('[data-form-reset]').forEach((btn) => {
      if (btn.dataset.alwaysEnabled === 'true') return;
      btn.disabled = !dirty;
    });
    options.onDirtyChange?.(dirty);
  };

  const tracker = new FormDirtyTracker(captureDomSnapshot(container, options.getExtraState), updateIndicators);
  updateIndicators(false);

  const sync = (): boolean => tracker.update(captureDomSnapshot(container, options.getExtraState));

  const onFieldChange = () => {
    sync();
  };

  const onResetClick = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest('[data-form-reset]')) return;
    e.preventDefault();
    handle.reset(false);
  };

  container.addEventListener('input', onFieldChange);
  container.addEventListener('change', onFieldChange);
  container.addEventListener('click', onResetClick);

  const handle: FormGuardHandle = {
    container,
    isDirty: () => tracker.isDirty(),
    sync,
    reset: (silent = false) => {
      const base = tracker.reset();
      restoreDomSnapshot(container, base);
      options.applyExtraReset?.();
      tracker.commit(captureDomSnapshot(container, options.getExtraState));
      updateIndicators(false);
      // Also clear any inline error alert inside this container
      container.querySelectorAll<HTMLElement>('[data-ui-alert="error"]').forEach((al) => {
        al.classList.add('hidden');
      });
      if (!silent && options.resetToast !== '') {
        showToast(options.resetToast || '已恢复到上次保存的配置', 'info');
      }
    },
    commit: () => {
      tracker.commit(captureDomSnapshot(container, options.getExtraState));
      updateIndicators(false);
    },
    destroy: () => {
      container.removeEventListener('input', onFieldChange);
      container.removeEventListener('change', onFieldChange);
      container.removeEventListener('click', onResetClick);
      activeFormGuards.delete(handle);
      containerGuardMap.delete(container);
    },
  };

  if (options.pageScope !== false) {
    activeFormGuards.add(handle);
  }
  containerGuardMap.set(container, handle);
  return handle;
}

export function clearPageFormGuards(): void {
  for (const guard of Array.from(activeFormGuards)) {
    guard.destroy();
  }
  activeFormGuards.clear();
}

export function hasUnsavedChanges(scopeEl?: HTMLElement | null): boolean {
  if (scopeEl) {
    const direct = containerGuardMap.get(scopeEl);
    if (direct && direct.isDirty()) return true;
    const nestedForms = scopeEl.querySelectorAll<HTMLElement>('[data-dirty="true"]');
    return nestedForms.length > 0;
  }
  for (const guard of activeFormGuards) {
    if (guard.container.isConnected && guard.isDirty()) {
      // Skip hidden modal forms if the modal itself isn't open
      const modal = guard.container.closest('[data-modal-backdrop]') as HTMLElement | null;
      if (modal && !isModalOpen(modal)) continue;
      return true;
    }
  }
  return false;
}

export async function confirmDiscardIfDirty(
  scopeEl?: HTMLElement | null,
  customMessage?: string
): Promise<boolean> {
  if (!hasUnsavedChanges(scopeEl)) return true;
  const isEn = document.documentElement.lang === 'en';
  const ok = await confirmDialog({
    title: isEn ? 'Discard unsaved changes?' : '放弃未保存的更改？',
    message:
      customMessage ||
      (isEn
        ? 'You have unsaved edits. Continuing will discard those changes.'
        : '当前页面或弹窗中有尚未保存的修改，继续操作将丢失这些更改。'),
    confirmLabel: isEn ? 'Discard Changes' : '放弃更改',
    cancelLabel: isEn ? 'Keep Editing' : '继续编辑',
    danger: true,
  });
  if (ok) {
    if (scopeEl) {
      const direct = containerGuardMap.get(scopeEl);
      direct?.reset(true);
      scopeEl.querySelectorAll<HTMLElement>('[data-dirty="true"]').forEach((el) => {
        containerGuardMap.get(el)?.reset(true);
      });
    } else {
      for (const guard of activeFormGuards) {
        if (guard.container.isConnected && guard.isDirty()) {
          guard.reset(true);
        }
      }
    }
  }
  return ok;
}

/* =========================================================================
 * Universal Accessible Modal Manager (Safari 14 / macOS 11 compatible)
 * ========================================================================= */

const modalMachine = new ModalStateMachine();
const modalReturnFocus = new Map<string, HTMLElement | null>();

function resolveModalEl(elOrId: string | HTMLElement | null): HTMLElement | null {
  if (!elOrId) return null;
  return typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
}

function isModalDirty(modalEl: HTMLElement): boolean {
  if (modalEl.getAttribute('data-dirty-guard') === 'false') return false;
  return hasUnsavedChanges(modalEl);
}

function resetModalGuards(modalEl: HTMLElement): void {
  const direct = containerGuardMap.get(modalEl);
  direct?.reset(true);
  modalEl.querySelectorAll<HTMLElement>('[data-dirty]').forEach((el) => {
    containerGuardMap.get(el)?.reset(true);
  });
}

export function openModal(
  elOrId: string | HTMLElement | null,
  options: { focusSelector?: string } = {}
): void {
  const el = resolveModalEl(elOrId);
  if (!el) return;
  const id = el.id || `modal_${Date.now()}`;
  if (!el.id) el.id = id;

  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active && !el.contains(active)) {
    modalReturnFocus.set(id, active);
  }

  el.classList.remove('hidden');
  el.classList.add('flex');
  el.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  if (id !== 'niux-confirm-dialog') {
    modalMachine.open({
      id,
      dirtyGuard: el.getAttribute('data-dirty-guard') !== 'false',
      isDirty: () => isModalDirty(el),
      onDiscard: () => resetModalGuards(el),
      restoreFocusId: active?.id || null,
    });
  }

  requestAnimationFrame(() => {
    const focusTarget =
      (options.focusSelector ? el.querySelector<HTMLElement>(options.focusSelector) : null) ||
      el.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([data-close-dialog]):not([disabled])'
      ) ||
      el;
    focusTarget?.focus({ preventScroll: true });
  });
}

export async function closeModal(
  elOrId: string | HTMLElement | null,
  options: { force?: boolean } = {}
): Promise<boolean> {
  const el = resolveModalEl(elOrId);
  if (!el) return false;
  const id = el.id;

  if (id && id !== 'niux-confirm-dialog' && modalMachine.isOpen(id)) {
    const isEn = document.documentElement.lang === 'en';
    const result = await modalMachine.requestClose(
      id,
      () =>
        confirmDialog({
          title: isEn ? 'Discard unsaved changes?' : '放弃未保存的更改？',
          message: isEn
            ? 'Closing this dialog will discard the content you entered.'
            : '当前弹窗中还有未保存的内容，关闭后所填内容将不会被保存。',
          confirmLabel: isEn ? 'Discard & Close' : '放弃并关闭',
          cancelLabel: isEn ? 'Continue Editing' : '继续编辑',
          danger: true,
        }),
      options
    );
    if (!result.closed) return false;
  }

  el.classList.add('hidden');
  el.classList.remove('flex');
  el.setAttribute('aria-hidden', 'true');

  const anyOpen = document.querySelector('[data-modal-backdrop][aria-hidden="false"]');
  if (!anyOpen) {
    document.body.style.overflow = '';
  }

  if (id) {
    const returnTarget = modalReturnFocus.get(id);
    modalReturnFocus.delete(id);
    if (returnTarget && returnTarget.isConnected) {
      returnTarget.focus({ preventScroll: true });
    }
  }
  return true;
}

export function isModalOpen(elOrId: string | HTMLElement | null): boolean {
  const el = resolveModalEl(elOrId);
  if (!el) return false;
  return el.getAttribute('aria-hidden') === 'false' && !el.classList.contains('hidden');
}

function syncThemeIcons(): void {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const isDark = current === 'dark' || current === 'midnight' || current === 'forest';
  document.querySelectorAll('[data-theme-icon]').forEach((icon) => {
    icon.textContent = isDark ? 'light_mode' : 'dark_mode';
  });
}

/* =========================================================================
 * Upgraded Standardized Toast Queue (max 4, dismiss button, hover pause)
 * ========================================================================= */

const toastQueue = new ToastQueueManager({
  maxVisible: 4,
  defaultDurationMs: 3800,
  onChange: renderToastStack,
});

function renderToastStack(items: ToastItem[]): void {
  const stack = document.getElementById('niux-toast-stack');
  if (!stack) return;

  const palette: Record<ToastType, string> = {
    success: 'border-success/40 bg-surface text-text-main',
    error: 'border-error/45 bg-surface text-text-main',
    warning: 'border-warning/45 bg-surface text-text-main',
    info: 'border-border bg-surface text-text-main',
  };

  const iconMap: Record<ToastType, string> = {
    success: 'check_circle',
    error: 'error',
    warning: 'warning',
    info: 'info',
  };

  const iconColor: Record<ToastType, string> = {
    success: 'text-success',
    error: 'text-error',
    warning: 'text-warning',
    info: 'text-primary',
  };

  stack.innerHTML = '';
  for (const item of items) {
    const el = document.createElement('div');
    el.dataset.toastId = item.id;
    el.dataset.toastType = item.type;
    el.setAttribute('role', item.type === 'error' ? 'alert' : 'status');
    el.setAttribute('aria-live', item.ariaLive);
    el.className = `pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-lg text-sm transition-all duration-150 ${palette[item.type] || palette.info}`;
    el.innerHTML = `
      <span class="material-symbols-outlined mt-0.5 text-[18px] shrink-0 ${iconColor[item.type]}" aria-hidden="true">${iconMap[item.type]}</span>
      <span class="flex-1 text-xs sm:text-sm leading-snug text-text-main">${escapeHtml(item.message)}</span>
      <button
        type="button"
        data-toast-close="${escapeHtml(item.id)}"
        aria-label="关闭通知"
        class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted hover:bg-background hover:text-text-main transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
      </button>
    `;
    el.addEventListener('mouseenter', () => toastQueue.pause(item.id));
    el.addEventListener('mouseleave', () => toastQueue.resume(item.id));
    stack.appendChild(el);
  }
}

export function showToast(
  message: string,
  type: ToastType = 'info',
  durationMs?: number
): { id: string; dismiss: () => void } {
  const item = toastQueue.push(message, type, durationMs);
  return {
    id: item.id,
    dismiss: () => toastQueue.dismiss(item.id),
  };
}

export function dismissToast(id: string): void {
  toastQueue.dismiss(id);
}

/* =========================================================================
 * Native Browser Navigation (Preview Cookie-less Safe)
 * ========================================================================= */

export async function navigateWithPreviewSession(
  targetUrl: string,
  opts: {
    replace?: boolean;
    keepScroll?: boolean;
    isHydration?: boolean;
    pushHistory?: boolean;
    skipDirtyCheck?: boolean;
    forceReload?: boolean;
  } = {}
): Promise<boolean> {
  if (!opts.isHydration && !opts.skipDirtyCheck && !opts.forceReload) {
    const canLeave = await confirmDiscardIfDirty();
    if (!canLeave) return false;
  }

  clearPageFormGuards();

  const token = getPreviewSessionToken();
  const nextUrl = buildPreviewUrl(targetUrl, opts.isHydration && token ? token : undefined);

  try {
    const parsedTarget = new URL(nextUrl, window.location.origin);
    const parsedCurrent = new URL(window.location.href);
    const isSameExactHref = parsedTarget.href === parsedCurrent.href;

    if (isSameExactHref) {
      window.location.reload();
      return true;
    }

    if (opts.replace || opts.isHydration) {
      window.location.replace(parsedTarget.href);
    } else {
      window.location.assign(parsedTarget.href);
    }
    return true;
  } catch {
    window.location.href = targetUrl;
    return true;
  }
}

/* =========================================================================
 * Standardized Confirm Dialog
 * ========================================================================= */

export function confirmDialog(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const dlg = document.getElementById('niux-confirm-dialog');
    if (!dlg) {
      resolve(true);
      return;
    }

    const titleEl = dlg.querySelector('[data-confirm-title]');
    const msgEl = dlg.querySelector('[data-confirm-message]');
    const iconEl = dlg.querySelector('[data-confirm-icon]');
    const okBtn = dlg.querySelector('[data-confirm-ok]') as HTMLButtonElement | null;
    const cancelBtn = dlg.querySelector('[data-confirm-cancel]') as HTMLButtonElement | null;
    const okLabel = okBtn?.querySelector('[data-btn-label]') || okBtn;
    const cancelLabel = cancelBtn?.querySelector('[data-btn-label]') || cancelBtn;

    if (titleEl) titleEl.textContent = options.title;
    if (msgEl) msgEl.textContent = options.message;
    if (iconEl) {
      iconEl.textContent = options.danger ? 'warning' : 'help';
      iconEl.className = options.danger
        ? 'material-symbols-outlined mt-0.5 text-[22px] text-error shrink-0'
        : 'material-symbols-outlined mt-0.5 text-[22px] text-primary shrink-0';
    }
    if (okLabel) okLabel.textContent = options.confirmLabel || '确认';
    if (okBtn) {
      okBtn.classList.remove('bg-primary', 'bg-error');
      okBtn.classList.add(options.danger ? 'bg-error' : 'bg-primary');
    }
    if (cancelLabel) cancelLabel.textContent = options.cancelLabel || '取消';

    const cleanup = (result: boolean) => {
      okBtn?.removeEventListener('click', onOk);
      cancelBtn?.removeEventListener('click', onCancel);
      document.removeEventListener('keydown', onKey, true);
      void closeModal(dlg, { force: true });
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isModalOpen(dlg)) {
        e.preventDefault();
        e.stopPropagation();
        cleanup(false);
      }
    };

    okBtn?.addEventListener('click', onOk);
    cancelBtn?.addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey, true);
    openModal(dlg, { focusSelector: options.danger ? '[data-confirm-cancel]' : '[data-confirm-ok]' });
  });
}

/* =========================================================================
 * Authentication Dialog & Preview-Compatible Session Flow
 * ========================================================================= */

function setAuthDialogError(message: string | null): void {
  const dlg = document.getElementById('niux-auth-dialog');
  const errEl = dlg?.querySelector('[data-auth-error]') as HTMLElement | null;
  if (!errEl) return;
  if (!message) {
    hideInlineAlert(errEl);
    return;
  }
  showInlineAlert(errEl, message);
}

function setAuthDialogBusy(busy: boolean): void {
  const dlg = document.getElementById('niux-auth-dialog');
  if (!dlg) return;
  dlg.querySelectorAll('button[data-action^="sign-in-"], form[data-auth-email-form] button[type="submit"]').forEach((btn) => {
    (btn as HTMLButtonElement).disabled = busy;
  });
}

let pendingAuthRedirect: string | undefined;

export function openAuthDialog(redirectTo?: string): void {
  const dlg = document.getElementById('niux-auth-dialog');
  pendingAuthRedirect = redirectTo && redirectTo.startsWith('/') ? redirectTo : undefined;
  setAuthDialogError(null);
  setAuthDialogBusy(false);
  openModal(dlg);
}

export async function signInAs(
  roleOrOptions: 'user' | 'admin' | { role?: 'user' | 'admin'; email?: string },
  redirectTo?: string
): Promise<void> {
  const effectiveRedirect = redirectTo || pendingAuthRedirect;
  const payload = typeof roleOrOptions === 'string' ? { role: roleOrOptions } : roleOrOptions;
  const dlg = document.getElementById('niux-auth-dialog');
  const isEn = dlg?.dataset.lang === 'en' || document.documentElement.lang === 'en';

  setAuthDialogError(null);
  setAuthDialogBusy(true);

  const performLoginAndCheckCookie = async () => {
    const res = await apiFetch<{ user?: { id?: string; name?: string; role?: string }; previewToken?: string }>(
      '/api/auth/session',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        skipPreviewAuth: true,
      }
    );
    const verify = await apiFetch<{ user?: { id?: string; name?: string; role?: string } | null }>(
      '/api/auth/session',
      {
        method: 'GET',
        skipPreviewAuth: true,
      }
    );
    return { res, cookieAccepted: Boolean(verify?.user?.id) };
  };

  try {
    let { res, cookieAccepted } = await performLoginAndCheckCookie();

    if (!cookieAccepted && typeof (document as any).requestStorageAccess === 'function') {
      try {
        await (document as any).requestStorageAccess();
        const retry = await performLoginAndCheckCookie();
        res = retry.res;
        cookieAccepted = retry.cookieAccepted;
      } catch {
        // Storage access denied or unsupported
      }
    }

    const roleLabel =
      res?.user?.role === 'admin'
        ? isEn
          ? 'Signed in as Platform Admin'
          : '已切换为管理员身份'
        : isEn
          ? 'Signed in successfully'
          : '登录成功';

    if (cookieAccepted) {
      // Keep previewToken as a safety fallback if an iframe drops cookies on top-level navigation,
      // while leaving native cookie navigation active (useInPlaceNav = false).
      if (res?.previewToken) {
        setPreviewSessionToken(res.previewToken, false);
      } else {
        clearPreviewSessionToken();
      }
      pendingAuthRedirect = undefined;
      await closeModal(dlg, { force: true });
      showToast(roleLabel, 'success');
      if (effectiveRedirect) {
        window.location.href = effectiveRedirect;
      } else {
        window.location.reload();
      }
      return;
    }

    if (res?.previewToken) {
      setPreviewSessionToken(res.previewToken, true);
      pendingAuthRedirect = undefined;
      await closeModal(dlg, { force: true });
      showToast(roleLabel, 'success');
      const target = buildPreviewUrl(effectiveRedirect || window.location.href, res.previewToken);
      window.location.replace(target);
      return;
    }

    setAuthDialogBusy(false);
    setAuthDialogError(
      isEn
        ? 'Session cookie could not be persisted in this browser context.'
        : '当前浏览器无法保持登录状态，请重试或检查浏览器隐私设置。'
    );
  } catch (err: any) {
    setAuthDialogBusy(false);
    const msg = err?.message || (isEn ? 'Sign in failed. Please try again.' : '登录失败，请稍后重试');
    if (isModalOpen(dlg)) {
      setAuthDialogError(msg);
    } else {
      showToast(msg, 'error');
    }
  }
}

export async function signOut(): Promise<void> {
  const canLeave = await confirmDiscardIfDirty();
  if (!canLeave) return;
  clearPreviewSessionToken();
  try {
    // Revoke the first-party Band Auth session established via the same-origin proxy
    await fetch('/api/auth/band/sign-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: '{}',
    });
  } catch {
    // Band Auth may be unconfigured; ignore
  }
  try {
    await apiFetch('/api/auth/session', { method: 'DELETE', skipPreviewAuth: true });
  } catch {
    // ignore network errors on sign out
  }
  window.location.href = '/api/auth/oidc/logout';
}

export function toggleTheme(): void {
  const root = document.documentElement;
  const current = root.getAttribute('data-theme') || 'light';
  const next = current === 'dark' || current === 'midnight' || current === 'forest' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try {
    localStorage.setItem('niux_theme', next);
  } catch {
    // ignore
  }
  syncThemeIcons();
}

/* =========================================================================
 * Domain Search & Onboarding Guidance Modal
 * ========================================================================= */

interface DomainCheckAlternative {
  fullAddress: string;
  suffix: string;
  zoneSlug: string;
  available: boolean;
  approvalPolicy: 'auto' | 'manual';
  salePrice: number;
  currency: string;
  description?: string;
  reason?: string;
}

interface DomainCheckResponse {
  available: boolean;
  reason?: string;
  label: string;
  suffix: string;
  fullAddress: string;
  approvalPolicy: 'auto' | 'manual';
  zoneDescription?: string;
  registrationQuota?: number;
  domain?: {
    salePrice?: number;
    currency?: string;
  } | null;
  alternatives?: DomainCheckAlternative[];
}

async function runModalDomainLookup(rawName: string, suffix?: string): Promise<void> {
  const dlg = document.getElementById('niux-domain-search-dialog');
  const body = document.getElementById('niux-domain-search-body');
  const prefixInput = document.getElementById('niux-modal-prefix-input') as HTMLInputElement | null;
  const suffixSelect = document.getElementById('niux-modal-suffix-select') as HTMLSelectElement | null;
  if (!dlg || !body) return;

  const isEn = dlg.dataset.lang === 'en' || document.documentElement.lang === 'en';
  const cleanRaw = rawName.trim();
  const chosenSuffix = suffix || suffixSelect?.value || '.niux.com';

  if (prefixInput) prefixInput.value = cleanRaw;
  if (suffixSelect && chosenSuffix) {
    const matchedOpt = Array.from(suffixSelect.options).find((o) => o.value === chosenSuffix);
    if (matchedOpt) suffixSelect.value = chosenSuffix;
  }

  if (!cleanRaw) {
    body.innerHTML = `<div class="rounded-xl border border-border bg-background/50 p-6 text-center text-sm text-text-muted">${
      isEn ? 'Please enter a domain prefix (e.g. alex, docs, studio).' : '请输入想要查询的域名前缀（例如 alex、docs、studio）。'
    }</div>`;
    prefixInput?.focus();
    return;
  }

  body.innerHTML = `
    <div class="space-y-4 animate-pulse">
      <div class="rounded-xl border border-border bg-background/60 p-5 space-y-3">
        <div class="flex items-center gap-2 text-xs text-text-muted">
          <span class="material-symbols-outlined text-[16px] text-primary">hourglass_top</span>
          <span>${isEn ? 'Checking multi-suffix edge registry...' : '正在实时查询多后缀边缘注册库...'}</span>
        </div>
        <div class="h-6 w-56 rounded bg-border/60"></div>
        <div class="h-4 w-80 max-w-full rounded bg-border/40"></div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="h-20 rounded-lg border border-border bg-background/40"></div>
        <div class="h-20 rounded-lg border border-border bg-background/40"></div>
        <div class="h-20 rounded-lg border border-border bg-background/40"></div>
      </div>
    </div>`;

  try {
    const qs = new URLSearchParams({ name: cleanRaw, suffix: chosenSuffix });
    const data = await apiFetch<DomainCheckResponse>(`/api/domains/check?${qs.toString()}`);

    const fqdnEsc = escapeHtml(data.fullAddress || `${cleanRaw}${chosenSuffix}`);
    const registerHref = `/register/${encodeURIComponent(data.fullAddress)}`;
    const marketHref = isEn ? '/en/marketplace' : '/marketplace';
    const isManual = data.approvalPolicy === 'manual';
    const priceNum = Number(data.domain?.salePrice || 0);
    const priceText =
      priceNum > 0
        ? `$${escapeHtml(priceNum)} ${escapeHtml(data.domain?.currency || 'USD')}`
        : isEn
          ? 'Free Forever'
          : '永久免费开通';

    const policyText = isManual
      ? isEn
        ? 'Manual Review'
        : '需人工审核'
      : isEn
        ? 'Instant Auto-Sync'
        : '即时自动生效';

    let primarySection = '';
    if (data.available) {
      primarySection = `
        <div class="rounded-xl border border-success/40 bg-success/[0.04] p-5 space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div class="space-y-2 min-w-0">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="inline-flex items-center gap-1 font-semibold text-success">
                  <span class="material-symbols-outlined text-[15px]" aria-hidden="true">check_circle</span>
                  ${isEn ? 'Available' : '可立即注册'}
                </span>
                <span class="text-text-muted" aria-hidden="true">·</span>
                <span class="font-medium ${isManual ? 'text-warning' : 'text-text-muted'}">${policyText}</span>
              </div>
              <div class="font-mono text-xl sm:text-2xl font-bold tracking-tight text-text-main break-all">${fqdnEsc}</div>
              <p class="text-xs text-text-muted leading-relaxed">
                ${escapeHtml(
                  data.zoneDescription ||
                    (isEn
                      ? 'Includes global Edge DNS multi-record sync, automatic HTTPS, and millisecond 302 redirects.'
                      : '支持全球边缘 DNS 多记录解析、自动 Edge SSL 证书签发与毫秒级 302 跳转。')
                )}
              </p>
            </div>
            <div class="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
              <div class="text-right">
                <div class="text-[11px] text-text-muted">${isEn ? 'Registration Fee' : '注册费用'}</div>
                <div class="font-mono text-base font-bold tabular-nums text-text-main">${priceText}</div>
              </div>
              <a
                href="${registerHref}"
                class="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:opacity-95 transition whitespace-nowrap"
              >
                <span>${isEn ? 'Claim This Domain' : '立即开通此域名'}</span>
                <span class="material-symbols-outlined text-[17px]" aria-hidden="true">arrow_forward</span>
              </a>
            </div>
          </div>
        </div>

        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold text-text-muted">
              ${isEn ? '3-Step Onboarding Guide' : '三步完成域名开通与上线引导'}
            </h4>
            <span class="font-mono text-[11px] text-primary">
              ${isManual ? (isEn ? 'Curated Zone Flow' : '人工审核流程') : isEn ? 'Takes ~30 Seconds' : '最快 30 秒生效'}
            </span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="rounded-lg border border-border bg-background/50 p-3.5 space-y-1.5">
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-primary">01</span>
                <span class="text-xs font-semibold text-text-main">${isEn ? 'Sign In & Confirm' : '登录并确认域名'}</span>
              </div>
              <p class="text-[11px] text-text-muted leading-relaxed">
                ${
                  isEn
                    ? 'Click Claim above to verify your account quota and lock the subdomain.'
                    : '点击上方「立即开通」，校验账号配额并锁定该子域名归属权。'
                }
              </p>
            </div>
            <div class="rounded-lg border border-border bg-background/50 p-3.5 space-y-1.5">
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-primary">02</span>
                <span class="text-xs font-semibold text-text-main">${isEn ? 'Pick DNS or 302 Preset' : '选择解析或跳转预设'}</span>
              </div>
              <p class="text-[11px] text-text-muted leading-relaxed">
                ${
                  isEn
                    ? 'One-click presets for GitHub Pages, Vercel, Cloudflare Pages, or 302 redirect.'
                    : '支持一键套用 GitHub Pages、Vercel、CF Pages 或直连 302 跳转。'
                }
              </p>
            </div>
            <div class="rounded-lg border border-border bg-background/50 p-3.5 space-y-1.5">
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs font-bold text-primary">03</span>
                <span class="text-xs font-semibold text-text-main">${isEn ? 'Auto Edge SSL Live' : '边缘 SSL 自动生效'}</span>
              </div>
              <p class="text-[11px] text-text-muted leading-relaxed">
                ${
                  isManual
                    ? isEn
                      ? 'Your DNS snapshot is saved securely and synced globally as soon as approved.'
                      : '初始解析将安全暂存，管理员审核通过后立即推送全球边缘节点生效。'
                    : isEn
                      ? 'Syncs instantly across global Anycast edge nodes with automatic HTTPS.'
                      : '提交后自动同步至全球 Anycast 边缘网络并签发 HTTPS。'
                }
              </p>
            </div>
          </div>
        </div>`;
    } else {
      const cleanLabel = (data.label || cleanRaw).replace(/[^a-z0-9-]/gi, '').toLowerCase();
      const suggestedPrefixes =
        cleanLabel.length >= 2
          ? [`${cleanLabel}-app`, `${cleanLabel}-dev`, `${cleanLabel}-hub`, `my-${cleanLabel}`]
          : ['studio', 'docs', 'blog', 'app'];

      const suggestionButtons = suggestedPrefixes
        .map(
          (p) =>
            `<button type="button" data-modal-retry-prefix="${escapeHtml(p)}" data-modal-retry-suffix="${escapeHtml(data.suffix || chosenSuffix)}" class="rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-text-main hover:border-primary hover:text-primary transition whitespace-nowrap">${escapeHtml(p)}${escapeHtml(data.suffix || chosenSuffix)}</button>`
        )
        .join('');

      primarySection = `
        <div class="rounded-xl border border-error/35 bg-error/[0.04] p-5 space-y-3.5">
          <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div class="space-y-1.5 min-w-0">
              <div class="inline-flex items-center gap-1 text-xs font-semibold text-error">
                <span class="material-symbols-outlined text-[15px]" aria-hidden="true">block</span>
                ${isEn ? 'Unavailable' : '当前不可注册'}
              </div>
              <div class="font-mono text-xl font-bold text-text-main break-all">${fqdnEsc}</div>
              <p class="text-xs text-text-muted leading-relaxed">
                ${escapeHtml(data.reason || (isEn ? 'This domain is already taken or reserved.' : '该域名已被占用、格式不符合规范或属于平台保留词。'))}
              </p>
            </div>
            <a
              href="${marketHref}"
              class="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-surface px-3.5 text-xs font-semibold text-text-main hover:border-primary hover:text-primary transition whitespace-nowrap shrink-0"
            >
              <span>${isEn ? 'Browse Marketplace' : '逛逛精选市场'}</span>
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">storefront</span>
            </a>
          </div>

          <div class="border-t border-border/70 pt-3 space-y-2">
            <div class="text-xs font-medium text-text-muted">
              ${isEn ? 'Try these available-style prefix ideas:' : '试试这些相近前缀（点击立即重查）：'}
            </div>
            <div class="flex flex-wrap gap-2">${suggestionButtons}</div>
          </div>
        </div>`;
    }

    const alts = Array.isArray(data.alternatives) ? data.alternatives : [];
    let alternativesSection = '';
    if (alts.length > 0) {
      const altRows = alts
        .map((alt) => {
          const altFqdn = escapeHtml(alt.fullAddress);
          const altStatusText = alt.available
            ? alt.approvalPolicy === 'manual'
              ? `<span class="text-[11px] font-medium text-warning">${isEn ? 'Manual' : '人工审核'}</span>`
              : `<span class="text-[11px] font-medium text-success">${isEn ? 'Instant' : '即时生效'}</span>`
            : `<span class="text-[11px] font-medium text-error">${isEn ? 'Taken' : '已占用'}</span>`;
          const altPrice = alt.salePrice > 0 ? `$${escapeHtml(alt.salePrice)}` : isEn ? 'Free' : '免费';

          return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-border bg-background/40 px-4 py-3">
              <div class="min-w-0 space-y-0.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-sm font-semibold text-text-main truncate">${altFqdn}</span>
                  <span class="text-text-muted text-xs" aria-hidden="true">·</span>
                  ${altStatusText}
                </div>
                ${alt.description ? `<p class="text-[11px] text-text-muted line-clamp-1">${escapeHtml(alt.description)}</p>` : ''}
              </div>
              <div class="flex items-center gap-3 shrink-0">
                <span class="font-mono text-xs font-medium tabular-nums text-text-muted">${altPrice}</span>
                ${
                  alt.available
                    ? `<a href="/register/${encodeURIComponent(alt.fullAddress)}" class="inline-flex h-8 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary hover:text-white transition whitespace-nowrap">
                        ${isEn ? 'Select →' : '选择注册 →'}
                      </a>`
                    : `<a href="${isEn ? `/en/suffix/${encodeURIComponent(alt.zoneSlug)}` : `/suffix/${encodeURIComponent(alt.zoneSlug)}`}" class="text-xs font-medium text-text-muted hover:text-primary transition whitespace-nowrap">
                        ${isEn ? 'View zone' : '查看专区'}
                      </a>`
                }
              </div>
            </div>`;
        })
        .join('');

      alternativesSection = `
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold text-text-muted">
              ${isEn ? 'Same Prefix Across Other Suffixes' : '同一前缀在其他后缀的可用状态'}
            </h4>
            <span class="text-[11px] text-text-muted tabular-nums">
              ${isEn ? `${alts.filter((a) => a.available).length} available` : `${alts.filter((a) => a.available).length} 个后缀可注册`}
            </span>
          </div>
          <div class="space-y-2">${altRows}</div>
        </div>`;
    }

    body.innerHTML = `${primarySection}${alternativesSection}`;
  } catch (err: any) {
    body.innerHTML = `
      <div role="alert" class="flex items-start gap-3 rounded-lg border border-error/40 bg-error/[0.08] px-4 py-3 text-xs text-error">
        <span class="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">error</span>
        <span>${escapeHtml(err?.message || (isEn ? 'Lookup temporarily unavailable. Please retry.' : '查询服务暂时不可用，请稍后重试。'))}</span>
      </div>`;
  }
}

export function openDomainSearchModal(rawName: string, suffix?: string): void {
  const dlg = document.getElementById('niux-domain-search-dialog');
  if (!dlg) return;
  openModal(dlg, { focusSelector: '#niux-modal-prefix-input' });
  void runModalDomainLookup(rawName, suffix);
}

declare global {
  interface Window {
    __niuxOpenDomainSearch?: (rawName: string, suffix?: string) => void;
    __niuxOpenAuth?: () => void;
    __niuxUiInitialized?: boolean;
  }
}

export function initGlobalUi(): void {
  window.__niuxOpenDomainSearch = openDomainSearchModal;
  window.__niuxOpenAuth = openAuthDialog;

  if (window.__niuxUiInitialized) return;
  window.__niuxUiInitialized = true;

  syncThemeIcons();

  // Reconcile preview session query param (_niux_s) & cookie-less hydration cleanly
  const currentAuthUser = document.body?.getAttribute('data-auth-user') || '';
  try {
    const currentUrl = new URL(window.location.href);
    const urlPreviewToken = currentUrl.searchParams.get('_niux_s')?.trim() || '';
    if (urlPreviewToken) {
      if (currentAuthUser) {
        setPreviewSessionToken(urlPreviewToken, true);
      } else {
        // Server rejected _niux_s (expired/invalid) — clear to prevent any redirect loop
        clearPreviewSessionToken();
      }
      currentUrl.searchParams.delete('_niux_s');
      const cleanRel = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
      try {
        window.history.replaceState(null, '', cleanRel);
      } catch {
        // ignore history errors
      }
    } else if (!currentAuthUser && getPreviewSessionToken()) {
      const storedToken = getPreviewSessionToken()!;
      setPreviewNavMode(true);
      const nextUrl = buildPreviewUrl(window.location.href, storedToken);
      if (nextUrl !== window.location.href) {
        window.location.replace(nextUrl);
        return;
      }
    }
  } catch {
    // ignore URL parsing errors
  }

  // Decorate links passively for cookie-less preview iframes (never calls e.preventDefault on menus)
  decorateAllPreviewLinks();
  const ensureLinkDecorated = (e: Event) => {
    if (!getPreviewSessionToken() || !isPreviewNavMode()) return;
    const raw = e.target;
    const el = raw instanceof Element ? raw : raw instanceof Node ? raw.parentElement : null;
    const link = el?.closest('a[href]') as HTMLAnchorElement | null;
    if (link) decorateAnchorElement(link);
  };
  document.addEventListener('pointerdown', ensureLinkDecorated, { passive: true, capture: true });
  document.addEventListener('focusin', ensureLinkDecorated, { passive: true, capture: true });

  // Warn before native browser reload/unload if there are unsaved page edits
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Fully delegated click handling
  document.addEventListener('click', (e) => {
    const rawTarget = e.target;
    const target = (
      rawTarget instanceof Element ? rawTarget : rawTarget instanceof Node ? rawTarget.parentElement : null
    ) as HTMLElement | null;
    if (!target) return;

    // 0. Toast manual close button
    const toastCloseBtn = target.closest('[data-toast-close]') as HTMLElement | null;
    if (toastCloseBtn) {
      const id = toastCloseBtn.getAttribute('data-toast-close');
      if (id) dismissToast(id);
      return;
    }

    // 0.5. Dismissible inline Alert button
    const dismissAlertBtn = target.closest('[data-dismiss-alert]');
    if (dismissAlertBtn) {
      const alertEl = dismissAlertBtn.closest('[data-ui-alert]') as HTMLElement | null;
      hideInlineAlert(alertEl);
      return;
    }

    // 1. User dropdown menu toggle & outside close
    const menuBtn = target.closest('#niux-user-menu-btn');
    const menuPanel = document.getElementById('niux-user-menu-panel');
    if (menuBtn && menuPanel) {
      e.stopPropagation();
      menuPanel.classList.toggle('hidden');
      if (!menuPanel.classList.contains('hidden')) {
        decorateAllPreviewLinks();
      }
      return;
    }
    if (menuPanel && !menuPanel.classList.contains('hidden') && !target.closest('#niux-user-menu-panel')) {
      menuPanel.classList.add('hidden');
    }

    // 2. Mobile nav drawer toggle
    if (target.closest('#niux-mobile-nav-btn')) {
      const mobilePanel = document.getElementById('niux-mobile-nav-panel');
      if (mobilePanel) {
        mobilePanel.classList.toggle('hidden');
        if (!mobilePanel.classList.contains('hidden')) {
          decorateAllPreviewLinks();
        }
      }
      return;
    }

    // 3. Global data-action buttons
    const actionEl = target.closest('[data-action]') as HTMLElement | null;
    if (actionEl) {
      const action = actionEl.getAttribute('data-action');
      if (action === 'toggle-theme') {
        toggleTheme();
        return;
      }
      if (action === 'open-auth') {
        if (menuPanel) menuPanel.classList.add('hidden');
        const nextRedirect = actionEl.getAttribute('data-auth-redirect') || undefined;
        openAuthDialog(nextRedirect);
        return;
      }
      if (action === 'sign-in-user') {
        const nextRedirect = actionEl.getAttribute('data-auth-redirect') || undefined;
        void signInAs('user', nextRedirect);
        return;
      }
      if (action === 'sign-in-admin') {
        const nextRedirect = actionEl.getAttribute('data-auth-redirect') || undefined;
        void signInAs('admin', nextRedirect);
        return;
      }
      if (action === 'sign-out') {
        void signOut();
        return;
      }
    }

    // 4. Close modal button (triggers dirty guard if modal has unsaved form edits)
    const closeBtn = target.closest('[data-close-dialog]');
    if (closeBtn) {
      const modal = closeBtn.closest('[data-modal-backdrop]') as HTMLElement | null;
      if (modal) {
        void closeModal(modal);
      }
      return;
    }

    // 5. Retry prefix chip inside Domain Search Modal
    const retryBtn = target.closest('[data-modal-retry-prefix]') as HTMLElement | null;
    if (retryBtn) {
      const nextPrefix = retryBtn.getAttribute('data-modal-retry-prefix') || '';
      const nextSuffix = retryBtn.getAttribute('data-modal-retry-suffix') || undefined;
      void runModalDomainLookup(nextPrefix, nextSuffix);
      return;
    }

    // 6. Close modal when clicking directly on the dark backdrop (except confirm dialog)
    if (target.hasAttribute('data-modal-backdrop') && target.id !== 'niux-confirm-dialog') {
      void closeModal(target);
      return;
    }

    // 7. Native link navigation: passively ensure preview token & ONLY intercept if unsaved form edits exist
    const link = target.closest('a[href]') as HTMLAnchorElement | null;
    if (
      link &&
      !link.hasAttribute('download') &&
      link.target !== '_blank' &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey &&
      (e as MouseEvent).button === 0
    ) {
      decorateAnchorElement(link);
      const rawHref = link.getAttribute('href') || '';
      if (!rawHref.startsWith('#') && !rawHref.startsWith('mailto:') && !rawHref.startsWith('tel:')) {
        try {
          const url = new URL(link.href, window.location.origin);
          if (isNavigableSameOriginHtmlUrl(url)) {
            if (menuPanel) menuPanel.classList.add('hidden');
            const mobilePanel = document.getElementById('niux-mobile-nav-panel');
            if (mobilePanel) mobilePanel.classList.add('hidden');

            if (hasUnsavedChanges()) {
              e.preventDefault();
              void (async () => {
                const canLeave = await confirmDiscardIfDirty();
                if (canLeave) {
                  window.location.assign(buildPreviewUrl(url.href));
                }
              })();
            }
          }
        } catch {
          // ignore invalid href
        }
      }
    }
  });

  // Delegated form submissions for Auth Email Form & Modal Re-Search Form
  document.addEventListener('submit', (e) => {
    const form = e.target as HTMLFormElement | null;
    if (!form) return;

    if (form.matches('[data-auth-email-form]')) {
      e.preventDefault();
      const input = form.querySelector('input[name="email"]') as HTMLInputElement | null;
      const email = input?.value.trim() || '';
      if (!email) {
        input?.focus();
        return;
      }
      void signInAs({ email });
      return;
    }

    if (form.id === 'niux-modal-search-form') {
      e.preventDefault();
      const input = document.getElementById('niux-modal-prefix-input') as HTMLInputElement | null;
      const select = document.getElementById('niux-modal-suffix-select') as HTMLSelectElement | null;
      void runModalDomainLookup(input?.value || '', select?.value);
    }
  });

  // Escape key closes the topmost open modal (ConfirmDialog handles itself with capture priority)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isModalOpen('niux-confirm-dialog')) return;
    const top = modalMachine.getTop();
    if (top) {
      e.preventDefault();
      void closeModal(top.id);
    }
  });
}
