import { sanitizeReturnTo } from './authBff';

export const AUTH_TRANSIENT_QUERY_PARAMS = ['login', 'auth_error', 'ba_popup'] as const;

function isLoginPath(pathname: string): boolean {
  return pathname === '/login' || pathname === '/en/login';
}

export function resolveLoginEntryLocation(
  url: URL,
  options: { authenticated: boolean; lang: 'zh' | 'en' }
): string {
  const { authenticated, lang } = options;
  const fallbackPath = authenticated
    ? (lang === 'en' ? '/en' : '/dashboard')
    : (lang === 'en' ? '/en' : '/');

  const rawRedirect = sanitizeReturnTo(url.searchParams.get('redirect'), '');
  let target: URL | null = null;
  if (rawRedirect) {
    try {
      const candidate = new URL(rawRedirect, url.origin);
      if (candidate.origin === url.origin && !isLoginPath(candidate.pathname)) {
        for (const key of AUTH_TRANSIENT_QUERY_PARAMS) {
          candidate.searchParams.delete(key);
        }
        target = candidate;
      }
    } catch (err) {
      console.warn('[niux-auth] ignoring invalid login redirect target', err);
      target = null;
    }
  }

  const destination = target || new URL(fallbackPath, url.origin);
  const popup = url.searchParams.get('ba_popup') === '1';

  if (popup) {
    destination.searchParams.set('ba_popup', '1');
    destination.searchParams.delete('login');
  } else if (!authenticated) {
    destination.searchParams.delete('ba_popup');
    destination.searchParams.delete('auth_error');
    destination.searchParams.set('login', '1');
  } else {
    for (const key of AUTH_TRANSIENT_QUERY_PARAMS) {
      destination.searchParams.delete(key);
    }
  }

  return `${destination.pathname}${destination.search}${destination.hash}`;
}
