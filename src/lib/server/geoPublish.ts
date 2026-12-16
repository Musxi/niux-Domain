import type { GeoCreditLedgerEntry, GeoHostedAsset, SystemConfig, User } from '../../types';
import { normalizeGeoTierId } from '../geo/registry';

export type PublishInput = {
  user: User;
  domain: string;
  config: SystemConfig;
  registrationId: string;
  previous: GeoHostedAsset | null;
  asset: Omit<GeoHostedAsset, 'id' | 'version' | 'publishedAt' | 'updatedAt'>;
  operation: PublishOperation;
};

type PublishOperation = { id: string; auditId: string };

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

// The existing ledger PK serializes retries. The audit PK binds the receipt to
// this exact payload without putting the body or a digest in user-visible text.
export async function publishOperation(userId: string, key: string, payload: unknown): Promise<PublishOperation> {
  const id = `geo_pub_${await digest(JSON.stringify([userId, key]))}`;
  return { id, auditId: `${id}_${await digest(JSON.stringify(payload))}` };
}

export async function readPublishReceipt(db: D1Database, op: PublishOperation) {
  return db.prepare(`SELECT id, user_id AS userId, action, delta, balance_after AS balanceAfter,
      bucket, domain, detail, created_at AS createdAt,
      EXISTS(SELECT 1 FROM geo_hosted_assets h JOIN audit_logs a ON a.id = ? || ':' || h.version
        WHERE h.domain = geo_credit_ledger.domain AND h.owner_id = geo_credit_ledger.user_id) AS matches
    FROM geo_credit_ledger WHERE id = ?`).bind(op.auditId, op.id)
    .first<GeoCreditLedgerEntry & { matches: number }>();
}

// Both the preflight and the write require a live registration. The registration
// id also changes on release/re-registration by the same owner.
const liveDomain = `FROM domains d JOIN registrations r ON r.domain_name = d.full_address
    AND (r.domain_id = d.id OR r.domain_id IS NULL) AND r.owner_id = d.owner_id
  WHERE d.full_address = ? AND d.owner_id = ? AND d.status = 'sold' AND d.allow_registration = 0
    AND r.status = 'active' AND julianday(r.expires_at) > julianday('now')
    AND (d.expiry_date IS NULL OR date(d.expiry_date) >= date('now'))`;

export function readPublishTarget(db: D1Database, domain: string, ownerId: string) {
  return db.prepare(`SELECT d.description, r.id AS registrationId ${liveDomain} LIMIT 1`)
    .bind(domain, ownerId).first<{ description: string; registrationId: string }>();
}

export async function commitGeoPublish(db: D1Database, input: PublishInput) {
  const { domain, user, config, previous, asset, operation, registrationId } = input;
  const { tiers, actionCosts: { edgePublish: cost } } = config.geoConfig;
  if (!Number.isSafeInteger(cost) || cost < 0) throw new Error('Invalid GEO publish cost');
  const now = new Date().toISOString();
  const detail = `发布站内边缘托管资产 (${domain})`;
  const next: GeoHostedAsset = {
    ...asset, id: previous?.id ?? `geo_asset_${crypto.randomUUID()}`,
    version: (previous?.version ?? 0) + 1, publishedAt: previous?.publishedAt ?? now, updatedAt: now,
  };
  const auditId = `${operation.auditId}:${next.version}`;
  // D1 runs the batch in a transaction. Only the ledger INSERT decides eligibility.
  // No matching row means no writes. A duplicate operation fails the PK check and
  // is resolved from its committed receipt by the caller.
  const statements = [
    db.prepare(`INSERT INTO geo_credit_ledger
      (id, user_id, action, delta, balance_after, bucket, domain, detail, created_at)
      SELECT ?, u.id, 'edgePublish', ?, u.monthly + u.permanent - ?,
        CASE WHEN u.monthly >= ? THEN 'monthly' WHEN u.monthly > 0 THEN 'mixed' ELSE 'permanent' END,
        ?, ?, ?
      FROM (SELECT id, MAX(0,geo_credits) AS monthly, MAX(0,geo_permanent_credits) AS permanent,
        CASE WHEN geo_plan IN ('enterprise','flagship') THEN ? WHEN geo_plan IN ('pro','growth') THEN ? ELSE ? END AS cap
        FROM users WHERE id = ? AND typeof(geo_credits) = 'integer' AND typeof(geo_permanent_credits) = 'integer') u
      LEFT JOIN geo_hosted_assets h ON h.domain = ?
      WHERE u.monthly + u.permanent BETWEEN ? AND ?
        AND EXISTS (SELECT 1 ${liveDomain} AND r.id = ?)
        AND COALESCE(h.version,0) = ? AND h.id IS ? AND COALESCE(h.is_active,0) = ?
        AND (h.owner_id = u.id AND h.is_active = 1 OR u.cap = -1 OR
          (SELECT COUNT(*) FROM geo_hosted_assets WHERE owner_id = u.id AND is_active = 1)
            < CASE WHEN u.cap = 0 AND u.permanent > 0 THEN 1 ELSE u.cap END)
      RETURNING bucket, balance_after`)
      .bind(operation.id, -cost, cost, cost, domain, detail, now,
        tiers.enterprise.maxHostedDomains, tiers.pro.maxHostedDomains, tiers.free.maxHostedDomains,
        user.id, domain, cost, Number.MAX_SAFE_INTEGER, domain, user.id, registrationId,
        previous?.version ?? 0, previous?.id ?? null, previous?.isActive ? 1 : 0),
    db.prepare(`UPDATE users SET geo_credits = MAX(0, geo_credits - ?),
        geo_permanent_credits = MAX(0,geo_permanent_credits) - MAX(0, ? - MAX(0,geo_credits)),
        updated_at = CURRENT_TIMESTAMP WHERE id = ? AND changes() = 1
      RETURNING geo_credits, geo_permanent_credits, geo_plan, geo_last_free_claim`)
      .bind(cost, cost, user.id),
    db.prepare(`INSERT INTO geo_hosted_assets (id,domain,owner_id,llms_txt,llms_full_txt,robots_txt,
        schema_json_ld,sitemap_xml,indexnow_key,crawler_policy_json,is_active,version,published_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,1,?,?,? WHERE changes() = 1
      ON CONFLICT(domain) DO UPDATE SET owner_id=excluded.owner_id, llms_txt=excluded.llms_txt,
        llms_full_txt=excluded.llms_full_txt, robots_txt=excluded.robots_txt, schema_json_ld=excluded.schema_json_ld,
        sitemap_xml=excluded.sitemap_xml, indexnow_key=excluded.indexnow_key, crawler_policy_json=excluded.crawler_policy_json,
        is_active=1, version=excluded.version, updated_at=excluded.updated_at`)
      .bind(next.id, domain, user.id, next.llmsTxt, next.llmsFullTxt, next.robotsTxt, next.schemaJsonLd,
        next.sitemapXml, next.indexNowKey, JSON.stringify(next.crawlerPolicy), next.version, next.publishedAt, now),
    db.prepare(`INSERT INTO audit_logs (id,action,operator,status,details)
      SELECT ?, 'GEO Edge Publish', ?, 'success', ? WHERE changes() = 1`)
      .bind(auditId, user.email || user.id, `Published hosted GEO assets v${next.version} for ${domain}`),
    // RAISE(IGNORE) can skip a write without raising a SQL error. The chain of
    // changes() above then stops. Force a rollback *inside* the batch if a ledger
    // entry exists without its final audit receipt. SQLite aborts on invalid JSON.
    db.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM geo_credit_ledger WHERE id = ?)
          AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE id = ?)
        THEN json('incomplete GEO publish') ELSE COUNT(*) END AS total
      FROM geo_hosted_assets WHERE owner_id = ? AND is_active = 1`)
      .bind(operation.id, auditId, user.id),
  ];
  const results = await db.batch(statements);
  if (results.length !== statements.length || results.some(r => !r.success)) throw new Error('GEO publish not confirmed');
  if (results[0].meta.changes === 0) return null;
  const receipt = results[0].results[0] as { bucket: GeoCreditLedgerEntry['bucket']; balance_after: number };
  const row = results[1].results[0] as { geo_credits: number; geo_permanent_credits: number; geo_plan: string; geo_last_free_claim: string };
  const count = results[4].results[0] as { total: number };
  if (results.slice(0, 4).some(r => r.meta.changes !== 1) || !row || !receipt || !count) {
    throw new Error('GEO publish receipt incomplete');
  }
  const ledgerEntry: GeoCreditLedgerEntry = { id: operation.id, userId: user.id, action: 'edgePublish',
    delta: -cost, balanceAfter: receipt.balance_after, bucket: receipt.bucket, domain, detail, createdAt: now };
  return { asset: next, ledgerEntry, count: count.total, user: { ...user, geoCredits: row.geo_credits,
    geoPermanentCredits: row.geo_permanent_credits, geoTier: normalizeGeoTierId(row.geo_plan), geoLastFreeClaim: row.geo_last_free_claim } };
}
