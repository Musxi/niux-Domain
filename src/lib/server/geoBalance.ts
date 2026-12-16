import type { DomainOrder, GeoCreditLedgerEntry, User, UserPlan } from '../../types';
import { normalizeGeoTierId } from '../geo/registry';

type BalanceChange = {
  userId: string;
  delta: number;
  detail: string;
} & (
  | { action: 'free_monthly_claim'; month: string; expected: ClaimSnapshot }
  | { action: 'tier_upgrade'; order: DomainOrder; tier: UserPlan; fromPlan: UserPlan; fromTier: UserPlan }
  | { action: 'pack_purchase'; order: DomainOrder }
  | { action: 'admin_adjust'; bucket: 'monthly' | 'permanent' }
);

export interface ClaimSnapshot {
  geo_credits: number;
  geo_permanent_credits: number;
  geo_last_free_claim: string | null;
}

interface BalanceRow extends ClaimSnapshot {
  id: string;
  name: string;
  email: string;
  role: User['role'];
  plan: UserPlan;
  geo_plan: string;
}

// The ledger INSERT decides eligibility inside the batch. Each following write
// depends on the preceding one, so a stale claim or tier never creates an order.
export async function commitGeoBalance(db: D1Database, change: BalanceChange) {
  const { userId, action, delta, detail } = change;
  if (!Number.isSafeInteger(delta)) throw new Error('Invalid GEO credit delta');
  const bucket = change.action === 'admin_adjust' ? change.bucket
    : change.action === 'pack_purchase' ? 'permanent' : 'monthly';
  const column = bucket === 'permanent' ? 'geo_permanent_credits' : 'geo_credits';
  const order = 'order' in change ? change.order : null;
  const id = `geo_led_${crypto.randomUUID()}`;
  const createdAt = order?.createdAt ?? new Date().toISOString();
  // Reject non-integral balances and overflow before D1 can commit an
  // amount that a JavaScript receipt cannot represent exactly.
  const conditions = [
    'id = ?', "typeof(geo_credits) = 'integer'", "typeof(geo_permanent_credits) = 'integer'",
    'MAX(0, geo_credits) + MAX(0, geo_permanent_credits) + ? <= ?',
  ];
  const expected: (string | number)[] = [userId, delta, Number.MAX_SAFE_INTEGER];
  const assignments = [`${column} = MAX(0, ${column}) + ?`, 'updated_at = CURRENT_TIMESTAMP'];
  const values: (string | number)[] = [delta];

  if (change.action === 'free_monthly_claim') {
    // Only the monthly bucket affects the grant. The ledger reads the live permanent balance.
    conditions.push('geo_credits = ?', "COALESCE(geo_last_free_claim, '') = ?",
      "COALESCE(geo_last_free_claim, '') < ?");
    expected.push(change.expected.geo_credits, change.expected.geo_last_free_claim ?? '', change.month);
    assignments.push('geo_last_free_claim = ?');
    values.push(change.month);
  } else if (change.action === 'tier_upgrade') {
    const legacy = change.fromTier === 'pro' ? 'growth' : change.fromTier === 'enterprise' ? 'flagship' : 'free';
    conditions.push('plan = ?', 'geo_plan IN (?, ?)');
    expected.push(change.fromPlan, change.fromTier, legacy);
    assignments.push('plan = ?', 'geo_plan = ?');
    values.push(change.tier, change.tier);
  } else if (delta < 0) {
    conditions.push(`${column} >= ?`);
    expected.push(-delta);
  }

  const statements = [db.prepare(
    `INSERT INTO geo_credit_ledger (id, user_id, action, delta, balance_after, bucket, domain, detail, created_at)
     SELECT ?, id, ?, ?, MAX(0, geo_credits) + MAX(0, geo_permanent_credits) + ?, ?, '', ?, ?
     FROM users WHERE ${conditions.join(' AND ')}`
  ).bind(id, action, delta, delta, bucket, detail, createdAt, ...expected)];
  if (order) {
    statements.push(db.prepare(
      `INSERT INTO domain_orders (id, domain_name, buyer_id, buyer_name, buyer_email, amount, currency,
         payment_method, order_type, status, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`
    ).bind(order.id, order.domainName, userId, order.buyerName, order.buyerEmail, order.amount,
      order.currency, order.paymentMethod, order.orderType, order.status, createdAt));
  }
  const updateIndex = statements.length;
  statements.push(db.prepare(
    `UPDATE users SET ${assignments.join(', ')} WHERE id = ? AND changes() = 1
     RETURNING id, name, email, role, plan, geo_plan, geo_credits, geo_permanent_credits, geo_last_free_claim`
  ).bind(...values, userId));
  // SQL errors roll back the entire D1 batch. RAISE(IGNORE) does not, so remove
  // only this attempt's provisional records if the order or update was skipped.
  statements.push(db.prepare('DELETE FROM geo_credit_ledger WHERE id = ? AND changes() = 0').bind(id));
  if (order) {
    statements.push(db.prepare('DELETE FROM domain_orders WHERE id = ? AND changes() = 1').bind(order.id));
  }

  const results = await db.batch<BalanceRow>(statements);
  if (results.length !== statements.length || results.some(r => !r.success)) {
    throw new Error('D1 GEO balance transaction failed');
  }
  if (results.every(r => r.meta.changes === 0)) return null;
  const row = results[updateIndex].results[0];
  if (results.some((r, i) => r.meta.changes !== (i <= updateIndex ? 1 : 0)) ||
      !row || !Number.isSafeInteger(row.geo_credits) || !Number.isSafeInteger(row.geo_permanent_credits)) {
    throw new Error('D1 GEO balance transaction not confirmed');
  }
  const user: User = {
    id: row.id, name: row.name, email: row.email, role: row.role, plan: row.plan,
    geoTier: normalizeGeoTierId(row.geo_plan), geoCredits: row.geo_credits,
    geoPermanentCredits: row.geo_permanent_credits, geoLastFreeClaim: row.geo_last_free_claim ?? '',
  };
  const ledgerEntry: GeoCreditLedgerEntry = {
    id, userId, action, delta, bucket, domain: '', detail, createdAt,
    balanceAfter: Math.max(0, row.geo_credits) + Math.max(0, row.geo_permanent_credits),
  };
  return { user, ledgerEntry };
}
