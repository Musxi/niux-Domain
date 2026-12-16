import {
  mountBandAuthModal,
  sanitizeReturnTo,
  type BandAuthModalAppearance,
  type BandAuthModalController,
  type BandAuthModalOptions,
  type BandAuthModalThemeMode,
} from '@band-auth/web';
import { showToast } from './ui';

interface AuthPageData {
  configured?: boolean;
  authBaseUrl?: string;
  clientId?: string;
  bffBasePath?: string;
  locale?: 'zh-CN' | 'en-US';
  returnTo?: string;
  autoOpen?: boolean;
  initialSession?: unknown;
  appearance?: BandAuthModalAppearance;
}

const AUTH_LIFECYCLE_CHANNEL = 'band-auth-lifecycle';
const TRANSIENT_AUTH_QUERY_KEYS = ['login', 'auth_error', 'ba_popup'] as const;

let pageData: AuthPageData | null = null;
let controller: BandAuthModalController | null = null;
let mountedReturnTo = '';
let mountedTheme: BandAuthModalThemeMode = 'light';
let mounted = false;
let navigating = false;
let popupCallback = false;
let lifecycleBound = false;
let activeChannel: BroadcastChannel | null = null;

function readPageData(): AuthPageData | null {
  const el = document.getElementById('niux-auth-page-data');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent) as AuthPageData;
  } catch (err) {
    console.warn('[niux-auth] failed to parse page data', err);
    return null;
  }
}

function isLoginTarget(raw: string): boolean {
  try {
    const url = new URL(raw, window.location.origin);
    return url.pathname === '/login' || url.pathname === '/en/login';
  } catch (err) {
    console.warn('[niux-auth] failed to parse auth target', err);
    return false;
  }
}

function stripTransientAuthParams(raw: string): string {
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return '';
    for (const key of TRANSIENT_AUTH_QUERY_KEYS) {
      url.searchParams.delete(key);
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch (err) {
    console.warn('[niux-auth] failed to normalize auth target', err);
    return '';
  }
}

function sanitizeAuthTarget(raw: string | undefined, fallback: string): string {
  const base = sanitizeReturnTo(stripTransientAuthParams(fallback) || '/', '/');
  const candidate = sanitizeReturnTo(raw || base, base);
  if (isLoginTarget(candidate)) return base;
  return stripTransientAuthParams(candidate) || base;
}

function clearTransientAuthParams(): void {
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of TRANSIENT_AUTH_QUERY_KEYS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (!changed) return;
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch (err) {
    console.warn('[niux-auth] failed to clear transient auth params', err);
  }
}

function isEnglishHost(): boolean {
  return document.documentElement.lang === 'en' || pageData?.locale === 'en-US';
}

function resolveThemeMode(): BandAuthModalThemeMode {
  const theme = document.documentElement.getAttribute('data-theme') || 'terminal';
  if (theme === 'system') {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  // terminal is dark; legacy values (dark/midnight/forest) also resolve dark, only explicit light stays light.
  return theme === 'light' ? 'light' : 'dark';
}

function navigateOnce(target: string): void {
  if (navigating) return;
  navigating = true;
  controller?.close();
  window.location.assign(sanitizeAuthTarget(target, '/'));
}

function detectPopupCallback(): boolean {
  try {
    return new URL(window.location.href).searchParams.get('ba_popup') === '1';
  } catch (err) {
    console.warn('[niux-auth] failed to inspect popup callback URL', err);
    return false;
  }
}

function bindLifecycleChannel(): void {
  if (lifecycleBound) return;
  lifecycleBound = true;

  const handleEvent = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const event = raw as { type?: unknown; reason?: unknown };
    if (event.type !== 'AUTH_LOGIN' || event.reason !== 'oauth_popup') return;
    if (popupCallback || navigating) return;
    if (document.documentElement.dataset.authModalOpen !== '1') return;
    navigateOnce(mountedReturnTo || pageData?.returnTo || '/');
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      activeChannel = new BroadcastChannel(AUTH_LIFECYCLE_CHANNEL);
      activeChannel.onmessage = (message) => handleEvent(message.data);
    }
  } catch (err) {
    console.warn('[niux-auth] BroadcastChannel unavailable, using storage fallback', err);
    activeChannel = null;
  }

  if (!activeChannel && typeof window !== 'undefined') {
    window.addEventListener('storage', (storageEvent) => {
      if (storageEvent.key !== AUTH_LIFECYCLE_CHANNEL || !storageEvent.newValue) return;
      try {
        handleEvent(JSON.parse(storageEvent.newValue));
      } catch (err) {
        console.warn('[niux-auth] invalid lifecycle payload', err);
      }
    });
  }
}

function mountModal(returnTo: string, autoOpen: boolean): void {
  if (!pageData || !pageData.configured || !pageData.authBaseUrl || !pageData.clientId) return;
  const root = document.getElementById('niux-auth-root');
  if (!root) return;

  if (controller) {
    controller.destroy();
    controller = null;
  }
  root.replaceChildren();

  const themeMode = resolveThemeMode();
  const locale = pageData.locale === 'en-US' ? 'en-US' : 'zh-CN';
  const bffBasePath = pageData.bffBasePath || '/api/auth';
  const options: BandAuthModalOptions = {
    baseUrl: pageData.authBaseUrl,
    bffBasePath,
    clientId: pageData.clientId,
    returnTo,
    locale,
    themeMode,
    hidePlatformBrand: true,
    closeOnBackdrop: true,
    autoOpen: false,
    initialSession: (pageData.initialSession ?? null) as BandAuthModalOptions['initialSession'],
    appearance: pageData.appearance,
    onOpenChange(open) {
      document.documentElement.dataset.authModalOpen = open ? '1' : '0';
      if (!open) clearTransientAuthParams();
    },
    onSuccess(detail) {
      navigateOnce(sanitizeAuthTarget(detail.returnTo || returnTo, returnTo));
    },
    onError(detail) {
      console.warn('[niux-auth]', detail.code, detail.message);
    },
  };

  controller = mountBandAuthModal(root, options);
  mountedReturnTo = returnTo;
  mountedTheme = themeMode;
  mounted = true;
  if (autoOpen) controller.open();
}

export function openNiuxAuthModal(redirectTo?: string): boolean {
  if (!pageData) pageData = readPageData();
  if (!pageData?.configured || !pageData.authBaseUrl || !pageData.clientId) return false;
  const fallback = sanitizeAuthTarget(mountedReturnTo || pageData.returnTo || '/', '/');
  const target = sanitizeAuthTarget(redirectTo || fallback, fallback);
  const isOpen = document.documentElement.dataset.authModalOpen === '1';
  const themeMode = resolveThemeMode();

  if (!controller || (!isOpen && (!mounted || mountedReturnTo !== target || mountedTheme !== themeMode))) {
    mountModal(target, false);
  }
  if (!controller) return false;
  controller.open();
  return true;
}

function bootstrapPage(): void {
  pageData = readPageData();
  popupCallback = detectPopupCallback();
  bindLifecycleChannel();

  let loginRequested = false;
  let hasAuthError = false;
  try {
    const params = new URL(window.location.href).searchParams;
    loginRequested = params.get('login') === '1';
    hasAuthError = params.has('auth_error');
  } catch (err) {
    console.warn('[niux-auth] failed to inspect auth query params', err);
  }

  const w = window as typeof window & { __niuxOpenAuthModal?: (redirectTo?: string) => boolean };
  w.__niuxOpenAuthModal = openNiuxAuthModal;

  if (hasAuthError) {
    showToast(
      isEnglishHost()
        ? 'Sign-in was not completed. Please try again.'
        : '登录未完成，请重新登录。',
      'error'
    );
    clearTransientAuthParams();
  }

  if (!pageData?.configured || !pageData.authBaseUrl || !pageData.clientId) {
    if (loginRequested && !hasAuthError) {
      showToast(
        isEnglishHost()
          ? 'Sign-in is temporarily unavailable. Please try again later.'
          : '登录服务暂时不可用，请稍后重试。',
        'error'
      );
      clearTransientAuthParams();
    }
    return;
  }

  if (popupCallback) {
    mountModal(sanitizeAuthTarget(pageData.returnTo, '/'), false);
    if (controller) {
      void controller.refreshSession().catch((err) => {
        console.warn('[niux-auth] popup session refresh failed', err);
      });
    }
    return;
  }

  if (pageData.autoOpen) {
    mountModal(sanitizeAuthTarget(pageData.returnTo, '/'), true);
    return;
  }

  if (loginRequested) {
    clearTransientAuthParams();
  }
}

export function installBandAuthModal(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = window as typeof window & {
    __niuxAuthModalInstalled?: boolean;
    __niuxOpenAuthModal?: (redirectTo?: string) => boolean;
  };
  if (w.__niuxAuthModalInstalled) {
    w.__niuxOpenAuthModal = openNiuxAuthModal;
    return;
  }
  w.__niuxAuthModalInstalled = true;

  document.addEventListener('astro:before-swap', () => {
    controller?.destroy();
    controller = null;
    mounted = false;
    mountedReturnTo = '';
  });
  document.addEventListener('astro:page-load', () => {
    bootstrapPage();
  });
  bootstrapPage();
}
