import type { GeoCitationCheckRecord } from '../../types';

type Check = Pick<GeoCitationCheckRecord, 'domain' | 'promptType' | 'mentioned' | 'citedUrls'>;

type Citation = GeoCitationCheckRecord['citedUrls'][number];
type OwnedSourceCheck = Pick<GeoCitationCheckRecord, 'domain' | 'citedUrls'>;

// Unresolved search redirects are also tagged `grounding` by the producer.
function directSourceHost(item: Citation) {
  if (item.source !== 'grounding') return null;
  try {
    const url = new URL(item.url);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') ||
        url.username || url.password || url.port ||
        /(^|\.)vertexaisearch\.cloud\.google\.com\.?$/.test(url.hostname)) return null;
    return url.hostname;
  } catch {
    return null;
  }
}

export function hostIsOwned(host: string, domain: string) {
  const normalizedHost = host.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const normalizedDomain = domain.trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  return Boolean(normalizedHost && normalizedDomain &&
    (normalizedHost === normalizedDomain || normalizedHost.endsWith(`.${normalizedDomain}`)));
}

export function isDirectOwnedCitation(item: Citation, domain: string) {
  const host = directSourceHost(item);
  return host !== null && hostIsOwned(host, domain);
}

export function isInferredOwnedCitation(item: Citation, domain: string) {
  return item.source === 'grounding_title' &&
    typeof item.host === 'string' &&
    hostIsOwned(item.host, domain);
}

// Keep the evidence used for the answer's hit classification even beyond the display cap.
export function selectCitedUrls(urls: Citation[], domain: string) {
  const limit = 20;
  if (urls.length <= limit) return urls;

  const direct: Citation[] = [];
  const inferred: Citation[] = [];
  const other: Citation[] = [];
  for (const item of urls) {
    if (isDirectOwnedCitation(item, domain)) {
      direct.push(item);
      if (direct.length === limit) return direct;
    } else if (isInferredOwnedCitation(item, domain)) {
      if (inferred.length < limit) inferred.push(item);
    } else if (other.length < limit) {
      other.push(item);
    }
  }
  return [...direct, ...inferred, ...other].slice(0, limit);
}

export function hasDirectOwnedSource(record: OwnedSourceCheck) {
  return Array.isArray(record.citedUrls) &&
    record.citedUrls.some((item) => isDirectOwnedCitation(item, record.domain));
}

export function classifyOwnedSource(record: OwnedSourceCheck): 'direct' | 'inferred' | 'none' {
  if (hasDirectOwnedSource(record)) return 'direct';
  if (Array.isArray(record.citedUrls) &&
      record.citedUrls.some((item) => isInferredOwnedCitation(item, record.domain))) {
    return 'inferred';
  }
  return 'none';
}

export function summarizeBlindChecks(records: Check[]) {
  const stats = { neutral: 0, controls: 0, mentioned: 0, sourced: 0, owned: 0, inferred: 0 };
  for (const record of records) {
    if (record.promptType !== 'neutral_category') {
      stats.controls++;
      continue;
    }
    stats.neutral++;
    if (record.mentioned) stats.mentioned++;

    let direct = false;
    let owned = false;
    let inferred = false;
    for (const item of record.citedUrls) {
      if (isInferredOwnedCitation(item, record.domain)) inferred = true;
      const host = directSourceHost(item);
      if (!host) continue;
      direct = true;
      if (hostIsOwned(host, record.domain)) {
        owned = true;
        break;
      }
    }
    // Count each answer once. An official URL takes precedence over its title hint.
    if (direct) stats.sourced++;
    if (owned) stats.owned++;
    else if (inferred) stats.inferred++;
  }
  return stats;
}
