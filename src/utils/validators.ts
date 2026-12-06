import type { RecordType } from '../types';

/**
 * DNS & Subdomain Validators adapted from open-source subdomain registries
 * (is-a-dev/register, open-domains/register) and RFC 1123 / Cloudflare standards.
 */

const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_GROUP_REGEX = /^[0-9a-fA-F]{1,4}$/;
const HOSTNAME_REGEX = /^(([a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9])\.)*([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9])$/;
const SUBDOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DNS_HOST_STANDARD_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DNS_HOST_UNDERSCORE_LABEL_REGEX = /^_[a-z0-9_][a-z0-9_-]{0,61}$/;

function parseIPv6Hextets(raw: string): number[] | null {
  const clean = raw.trim();
  if (!clean || clean.includes('%') || clean.includes('[') || clean.includes(']') || /\s/.test(clean)) {
    return null;
  }

  const doubleColonParts = clean.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (segment: string, allowIpv4Tail: boolean): number[] | null => {
    if (!segment) return [];
    if (segment.startsWith(':') || segment.endsWith(':')) return null;
    const parts = segment.split(':');
    const out: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (allowIpv4Tail && i === parts.length - 1 && part.includes('.')) {
        if (!IPV4_REGEX.test(part)) return null;
        const octets = part.split('.').map(Number);
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!IPV6_GROUP_REGEX.test(part)) return null;
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0], true);
    if (!groups || groups.length !== 8) return null;
    return groups;
  }

  const left = parseSegment(doubleColonParts[0], false);
  const right = parseSegment(doubleColonParts[1], true);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export const RESERVED_SUBDOMAINS = new Set([
  'www', 'api', 'admin', 'administrator', 'root', 'system', 'internal',
  'mail', 'email', 'smtp', 'imap', 'pop', 'pop3', 'webmail', 'mx',
  'ns', 'ns1', 'ns2', 'ns3', 'ns4', 'dns', 'whois', 'rdap',
  'ftp', 'sftp', 'ssh', 'vpn', 'proxy', 'cdn', 'static', 'assets', 'media', 'img', 'files',
  'auth', 'login', 'logout', 'signin', 'signup', 'register', 'oauth', 'oidc', 'sso', 'account', 'accounts',
  'pay', 'payment', 'payments', 'billing', 'checkout', 'invoice', 'pricing',
  'support', 'help', 'status', 'docs', 'doc', 'wiki', 'blog', 'news', 'forum', 'community',
  'app', 'dashboard', 'portal', 'panel', 'console', 'manage', 'settings',
  'localhost', 'local', 'test', 'testing', 'staging', 'stage', 'dev-admin', 'sandbox',
  'security', 'abuse', 'postmaster', 'webmaster', 'hostmaster', 'noc', 'cert', 'ssl',
  'cloudflare', 'niux', 'official', 'staff', 'mod', 'moderator', 'owner', 'verify',
]);

export interface DnsPreset {
  id: string;
  label: string;
  description: string;
  recordType: RecordType;
  host: string;
  placeholderValue: string;
  proxied: boolean;
  icon: string;
}

export const DNS_PRESETS: DnsPreset[] = [
  {
    id: 'github-pages',
    label: 'GitHub Pages',
    description: 'Point your subdomain to <username>.github.io via CNAME',
    recordType: 'CNAME',
    host: '@',
    placeholderValue: 'your-username.github.io',
    proxied: true,
    icon: 'code',
  },
  {
    id: 'vercel',
    label: 'Vercel',
    description: 'Bind directly to Vercel edge deployment',
    recordType: 'CNAME',
    host: '@',
    placeholderValue: 'cname.vercel-dns.com',
    proxied: false,
    icon: 'change_history',
  },
  {
    id: 'cf-pages',
    label: 'Cloudflare Pages',
    description: 'Route traffic to your *.pages.dev site',
    recordType: 'CNAME',
    host: '@',
    placeholderValue: 'your-project.pages.dev',
    proxied: true,
    icon: 'cloud',
  },
  {
    id: 'url-redirect',
    label: 'Link Redirect',
    description: 'Forward visitors to X, GitHub, or Linktree (Free Plan)',
    recordType: 'REDIRECT',
    host: '@',
    placeholderValue: 'https://github.com/your-handle',
    proxied: false,
    icon: 'alt_route',
  },
  {
    id: 'txt-verify',
    label: 'Site Verification (TXT)',
    description: 'Add TXT record for Google / GitHub / Bluesky verification',
    recordType: 'TXT',
    host: '@',
    placeholderValue: 'google-site-verification=your-token',
    proxied: false,
    icon: 'verified_user',
  },
];

export const Validators = {
  isReservedSubdomain: (label: string): boolean => {
    const clean = label.toLowerCase().replace(/\.niux\.com$/i, '').trim();
    return RESERVED_SUBDOMAINS.has(clean);
  },

  validateSubdomainLabel: (
    raw: string,
    extraReserved?: string[]
  ): { valid: boolean; reason?: string; isReserved?: boolean } => {
    const clean = raw.toLowerCase().replace(/\.niux\.com$/i, '').trim();
    if (clean.length < 2 || clean.length > 63) {
      return { valid: false, reason: 'Subdomain must be between 2 and 63 characters.' };
    }
    if (!SUBDOMAIN_LABEL_REGEX.test(clean) || clean.includes('--')) {
      return { valid: false, reason: 'Only lowercase letters, numbers, and single hyphens are allowed.' };
    }
    const extraSet = new Set((extraReserved || []).map((s) => s.trim().toLowerCase()).filter(Boolean));
    if (RESERVED_SUBDOMAINS.has(clean) || extraSet.has(clean)) {
      return { valid: false, isReserved: true, reason: 'This subdomain is reserved by the platform.' };
    }
    return { valid: true };
  },

  /**
   * Public IPv4 validation (blocks loopback 127.x, RFC1918 private, link-local 169.254.x, 0.x, multicast)
   */
  isValidIP: (ip: string): boolean => {
    const clean = ip.trim();
    if (!IPV4_REGEX.test(clean)) return false;
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false;
    return true;
  },

  /**
   * Public IPv6 validation (blocks ::, ::1, fe80::/10 link-local, fc00::/7 ULA, ff00::/8 multicast,
   * fec0::/10 site-local, and IPv4-mapped/compatible private/loopback/link-local addresses).
   */
  isValidIPv6: (ip: string): boolean => {
    const groups = parseIPv6Hextets(ip);
    if (!groups) return false;
    const [h0, h1, h2, h3, h4, h5, h6, h7] = groups;

    // Unspecified (::) & Loopback (::1)
    const prefix96Zero = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;
    if (prefix96Zero) {
      if (h6 === 0 && (h7 === 0 || h7 === 1)) return false;
      // Deprecated IPv4-compatible ::/96
      const embeddedIpv4 = `${h6 >> 8}.${h6 & 0xff}.${h7 >> 8}.${h7 & 0xff}`;
      if (!Validators.isValidIP(embeddedIpv4)) return false;
    }

    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
      const mappedIpv4 = `${h6 >> 8}.${h6 & 0xff}.${h7 >> 8}.${h7 & 0xff}`;
      if (!Validators.isValidIP(mappedIpv4)) return false;
    }

    // Link-local fe80::/10 & deprecated site-local fec0::/10
    if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return false;

    // Unique Local Address (ULA) fc00::/7
    if ((h0 & 0xfe00) === 0xfc00) return false;

    // Multicast ff00::/8
    if ((h0 & 0xff00) === 0xff00) return false;

    return true;
  },

  isValidHostname: (hostname: string): boolean => {
    const clean = hostname.trim().replace(/\.$/, '');
    return clean.length > 0 && clean.length <= 253 && HOSTNAME_REGEX.test(clean) && clean.includes('.');
  },

  /**
   * Strict http:// or https:// URL validation (blocks javascript:, data:, vbscript:)
   */
  isValidUrl: (url: string): boolean => {
    try {
      const parsed = new URL(url.trim());
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.includes('.');
    } catch {
      return false;
    }
  },

  isSafeHttpUrl: (url?: string): boolean => {
    if (!url) return false;
    try {
      const parsed = new URL(url.trim());
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  },

  isSafeImageSrc: (src?: string): boolean => {
    if (!src) return false;
    const trimmed = src.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
    if (trimmed.startsWith('data:image/')) return !trimmed.toLowerCase().startsWith('data:image/svg');
    return Validators.isSafeHttpUrl(trimmed);
  },

  toSafeExternalHref: (domainOrUrl?: string): string => {
    if (!domainOrUrl) return '#';
    const trimmed = domainOrUrl.trim();
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return '#';
    } catch {
      return '#';
    }
  },

  canProxyRecordType: (type: RecordType): boolean => {
    return type === 'A' || type === 'AAAA' || type === 'CNAME';
  },

  validateDnsHost: (host: string): { valid: boolean; normalized: string; reason?: string } => {
    const clean = (host || '').trim().toLowerCase();
    if (!clean || clean === '@') {
      return { valid: true, normalized: '@' };
    }
    if (clean.length > 128) {
      return { valid: false, normalized: clean, reason: 'DNS host must be 128 characters or fewer.' };
    }
    if (clean.startsWith('.') || clean.endsWith('.') || clean.includes('..')) {
      return {
        valid: false,
        normalized: clean,
        reason: 'DNS host cannot start or end with a dot or contain consecutive dots.',
      };
    }
    const segments = clean.split('.');
    for (const seg of segments) {
      if (seg.length < 1 || seg.length > 63) {
        return {
          valid: false,
          normalized: clean,
          reason: 'Each DNS host label must be between 1 and 63 characters.',
        };
      }
      if (!DNS_HOST_STANDARD_LABEL_REGEX.test(seg) && !DNS_HOST_UNDERSCORE_LABEL_REGEX.test(seg)) {
        return {
          valid: false,
          normalized: clean,
          reason:
            'Invalid DNS host label. Use lowercase letters, digits, hyphens, or valid underscore service labels (e.g. _acme-challenge).',
        };
      }
    }
    return { valid: true, normalized: clean };
  },

  validateDnsValue: (type: string, value: string): { valid: boolean; reason?: string } => {
    const clean = (value || '').trim();
    if (!clean) return { valid: false, reason: 'Record value is required.' };
    switch (type) {
      case 'REDIRECT':
        return Validators.isSafeHttpUrl(clean)
          ? { valid: true }
          : { valid: false, reason: 'Redirect URL must be a valid http:// or https:// address.' };
      case 'A':
        return Validators.isValidIP(clean)
          ? { valid: true }
          : { valid: false, reason: 'A record must be a valid public IPv4 address (private/loopback IPs blocked).' };
      case 'AAAA':
        return Validators.isValidIPv6(clean)
          ? { valid: true }
          : { valid: false, reason: 'AAAA record must be a valid public IPv6 address (loopback/ULA/link-local/private mapped IPs blocked).' };
      case 'CNAME':
      case 'NS':
        return Validators.isValidHostname(clean)
          ? { valid: true }
          : { valid: false, reason: `${type} record must be a valid domain hostname.` };
      case 'MX':
        return Validators.isValidMX(clean)
          ? { valid: true }
          : { valid: false, reason: 'MX record must be "<priority> <hostname>" or valid mail server hostname.' };
      case 'TXT':
        return Validators.isValidTXT(clean)
          ? { valid: true }
          : { valid: false, reason: 'TXT record value must be 1–255 characters.' };
      default:
        return { valid: false, reason: 'Unsupported DNS record type.' };
    }
  },

  isValidTXT: (text: string): boolean => {
    const clean = text.trim();
    return clean.length > 0 && clean.length <= 255;
  },

  isValidMX: (value: string): boolean => {
    const clean = value.trim();
    const parts = clean.split(/\s+/);
    if (parts.length === 2) {
      const priority = Number(parts[0]);
      return Number.isInteger(priority) && priority >= 0 && priority <= 65535 && Validators.isValidHostname(parts[1]);
    }
    return Validators.isValidHostname(clean);
  },

  isValidNS: (nameserver: string): boolean => {
    return Validators.isValidHostname(nameserver);
  },

  /**
   * Check whether a DNS value (URL, IP, CNAME, or MX target) matches any blocked target entry
   */
  isBlockedTarget: (
    value: string,
    blockedTargets?: string[]
  ): { blocked: boolean; matched?: string } => {
    const list = (blockedTargets || []).map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (list.length === 0) return { blocked: false };

    const raw = (value || '').trim().toLowerCase();
    if (!raw) return { blocked: false };

    let candidateHost = raw;
    if (/^https?:\/\//i.test(raw)) {
      try {
        candidateHost = new URL(raw).hostname.toLowerCase();
      } catch {
        candidateHost = raw;
      }
    } else if (/^\d+\s+/.test(raw)) {
      candidateHost = raw.replace(/^\d+\s+/, '').trim();
    }
    candidateHost = candidateHost.replace(/\.$/, '');

    const matched = list.find(
      (blocked) =>
        candidateHost === blocked ||
        candidateHost.endsWith(`.${blocked}`) ||
        raw === blocked
    );
    return matched ? { blocked: true, matched } : { blocked: false };
  },

  /**
   * Prevent 302 redirect self-loops pointing back to the same domain/subdomain
   */
  isRedirectSelfLoop: (domainFullAddress: string, targetUrl: string): boolean => {
    const selfHost = (domainFullAddress || '').trim().toLowerCase().replace(/\.$/, '');
    if (!selfHost) return false;
    try {
      const targetHost = new URL(targetUrl.trim()).hostname.toLowerCase().replace(/\.$/, '');
      return targetHost === selfHost || targetHost.endsWith(`.${selfHost}`);
    } catch {
      return false;
    }
  },
};
