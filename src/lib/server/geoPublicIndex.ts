import type { DomainListing, SystemConfig } from '../../types';
import { ServerStore } from './store';

type Address = Pick<DomainListing, 'fullAddress'>;
type Suffix = Pick<DomainListing, 'fullAddress' | 'description' | 'registrationQuota' | 'approvalPolicy'>;
type Listing = Pick<DomainListing, 'fullAddress' | 'description' | 'salePrice' | 'currency' | 'listingType'>;
type IndexView = 'llms' | 'full' | 'sitemap';
const SHORT_LIMIT = 12;

// These are exact suffixes, so no parent-zone search or per-row sorting is needed.
export function suffixApproval(zone: Suffix, config: SystemConfig) {
  return zone.approvalPolicy === 'manual' || zone.approvalPolicy === 'auto'
    ? zone.approvalPolicy
    : config.security.registrationApprovalMode === 'manual' ? 'manual' : 'auto';
}

export function getGeoPublicIndex(env: CloudflareEnv, view: 'sitemap'):
  Promise<{ zones: Address[]; domains: Address[] }>;
export function getGeoPublicIndex(env: CloudflareEnv, view: 'llms' | 'full'):
  Promise<{ zones: Suffix[]; domains: Listing[] }>;
export async function getGeoPublicIndex(env: CloudflareEnv, view: IndexView) {
  if (!env.DB) {
    const [zones, domains] = await Promise.all([
      ServerStore.getZones(env),
      ServerStore.getDomains(env, { marketplaceOnly: true }),
    ]);
    const available = domains.filter((d) => d.status === 'available' && !d.ownerId);
    return {
      zones: zones.filter((z) => z.allowRegistration && !z.ownerId),
      domains: view === 'llms' ? available.slice(0, SHORT_LIMIT) : available,
    };
  }

  // Public inventory is unassigned. The owner index skips registered customer domains.
  const address = 'full_address AS fullAddress';
  const description = "COALESCE(description, '') AS description";
  const zoneFields = view === 'sitemap' ? address :
    `${address}, ${description}, registration_quota AS registrationQuota, approval_policy AS approvalPolicy`;
  const marketFields = view === 'sitemap' ? address :
    `${address}, ${description}, sale_price AS salePrice, currency, listing_type AS listingType`;
  const [zones, domains] = await env.DB.batch<Address>([
    env.DB.prepare(`SELECT ${zoneFields} FROM domains
      WHERE owner_id IS NULL AND allow_registration = 1
      ORDER BY full_address ASC`),
    env.DB.prepare(`SELECT ${marketFields} FROM domains
      WHERE owner_id IS NULL AND status = 'available'
        AND is_marketplace_listed = 1 AND allow_registration = 0
      ORDER BY created_at DESC, rowid ASC${view === 'llms' ? ` LIMIT ${SHORT_LIMIT}` : ''}`),
  ]);
  return { zones: zones.results, domains: domains.results };
}
