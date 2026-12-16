export function rewriteUpstreamSetCookie(rawCookie: string, isHttps: boolean): string {
  const parts = rawCookie
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return rawCookie;

  const [nameValue, ...attrs] = parts;
  const cookieName = nameValue.split('=')[0]?.trim() || '';
  // __Host- and __Secure- prefixes are rejected by browsers unless Secure is present.
  const requiresSecurePrefix = cookieName.startsWith('__Host-') || cookieName.startsWith('__Secure-');
  const keepSecure = isHttps || requiresSecurePrefix;
  const nextAttrs: string[] = [];
  for (const attr of attrs) {
    const lower = attr.toLowerCase();
    if (lower.startsWith('domain=')) continue;
    if (lower.startsWith('path=')) continue;
    if (lower === 'secure' && !keepSecure) continue;
    // SameSite=None requires Secure; over plain HTTP dev downgrade to Lax so browsers accept the cookie.
    if (lower === 'samesite=none' && !isHttps) {
      nextAttrs.push('SameSite=Lax');
      continue;
    }
    nextAttrs.push(attr);
  }
  nextAttrs.push('Path=/');
  if (keepSecure && !nextAttrs.some((a) => a.toLowerCase() === 'secure')) {
    nextAttrs.push('Secure');
  }
  if (!nextAttrs.some((a) => a.toLowerCase().startsWith('samesite='))) {
    nextAttrs.push('SameSite=Lax');
  }
  if (!nextAttrs.some((a) => a.toLowerCase() === 'httponly')) {
    nextAttrs.push('HttpOnly');
  }
  return [nameValue, ...nextAttrs].join('; ');
}

export function appendRewrittenUpstreamCookies(
  upstream: Headers,
  target: Headers,
  isHttps: boolean
): void {
  const getSetCookie = (upstream as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === 'function') {
    for (const cookie of getSetCookie.call(upstream)) {
      target.append('Set-Cookie', rewriteUpstreamSetCookie(cookie, isHttps));
    }
    return;
  }
  const single = upstream.get('set-cookie');
  if (single) {
    target.append('Set-Cookie', rewriteUpstreamSetCookie(single, isHttps));
  }
}
