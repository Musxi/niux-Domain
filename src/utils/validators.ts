import type { RecordType } from '../types';

/**
 * DNS & Subdomain Validators adapted from open-source subdomain registries
 * (is-a-dev/register, open-domains/register) and RFC 1123 / Cloudflare standards.
 */

const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const HOSTNAME_REGEX = /^(([a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9])\.)*([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9])$/;
const SUBDOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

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
    return type === 'A' || type === 'CNAME';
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
