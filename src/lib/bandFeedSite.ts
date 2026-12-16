// Matches Feed's SiteIdSchema. A site identifies a delivery stream, not a host.
export const DEFAULT_FEED_SITE_ID = 'niux';
export const LEGACY_FEED_SITE_ID = 'niux.com';
// Escaping '-' also makes the pattern valid in HTML's Unicode Sets mode.
export const FEED_SITE_ID_PATTERN = /^[a-z0-9][a-z0-9_\-]{0,31}$/;
export const FEED_SITE_ID_HINT = `Site ID 为 1–32 位，以小写字母或数字开头，可含短横线和下划线，例如 ${DEFAULT_FEED_SITE_ID}。历史配置 ${LEGACY_FEED_SITE_ID} 是域名格式，请改为 ${DEFAULT_FEED_SITE_ID}。`;

export function isFeedSiteId(value: unknown): value is string {
  return typeof value === 'string' && FEED_SITE_ID_PATTERN.test(value);
}

export class InvalidFeedSiteId extends Error {
  constructor() {
    super(FEED_SITE_ID_HINT);
  }
}
