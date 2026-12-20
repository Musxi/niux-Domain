import { apiFetch, confirmDialog, setButtonLoading } from './ui';

const disconnected = '接口尚未连接';
const unsupported = 'FEED_CHANGE_FEED_UNSUPPORTED';
const cursorExpired = 'FEED_CURSOR_EXPIRED';
const unsupportedMessage = 'Feed 尚未部署 /v1/delivery-changes，请升级上游后再同步（FEED_CHANGE_FEED_UNSUPPORTED）。';
const cursorExpiredMessage = 'Feed 同步游标已过期。可重置游标并重新同步，本地历史会保留。';
const inboxPath = '/admin/intelligence/inbox';
const lifecycleLabels = new Map(Object.entries({
  active: '有效', archived: '已归档', withdrawn: '已撤回',
}));
const newsLabels = new Map(Object.entries({ pending: '待处理', ignored: '已忽略' }));
const geoLabels = new Map(Object.entries({
  none: '未使用', candidate: '候选', approved: '已批准', rejected: '未采用',
}));
const syncLabels = new Map(Object.entries({
  pending: '待同步', synced: '已同步', failed: '同步失败', retrying: '正在重试',
}));
const reviewTargets = {
  ignore: {
    field: 'newsStatus', value: 'ignored', message: '已在 NiuX 忽略这条新闻，GEO 状态不变',
    allowed: ['pending'],
  },
  geo_candidate: {
    field: 'geoStatus', value: 'candidate', message: '已标为 GEO 候选',
    allowed: ['none', 'rejected'],
  },
  geo_approve: {
    field: 'geoStatus', value: 'approved', message: '已批准用于 GEO',
    allowed: ['candidate'],
  },
  geo_reject: {
    field: 'geoStatus', value: 'rejected', message: 'GEO 已标为不采用',
    allowed: ['none', 'candidate'],
  },
} as const;
type ReviewAction = keyof typeof reviewTargets;
const outcomes = new Map(Object.entries({ adopted: '已采用', rejected: '均不采用', merged: '已合并' }));
const ackStates = new Map(Object.entries({
  pending: '已入队，等待同步发送', sending: '发送中', sent: '已发送',
  failed: '发送失败，可在情报总览重试', dead: '已停止自动发送，可在情报总览重试',
}));
type AckRequest = Omit<ReviewRequest, 'action'> & { outcome: 'adopted' | 'rejected'; confirmed: true };
type GeoRequest = Omit<ReviewRequest, 'action'> & { shared: boolean; confirmed: true };

interface ReviewRequest {
  deliveryId: string;
  revision: number;
  changeSeq: number;
  action: ReviewAction;
}

interface Delivery {
  deliveryId: string;
  title: string;
  summary: string;
  body: string;
  sourceNames: string[];
  publishedAt: string;
  lifecycle: string;
  revision: number | null;
  changeSeq: number | null;
  newsStatus: string;
  geoStatus: string;
  geoSource: { title: string; url: string; publishedAt: string } | null;
  geoShared: boolean;
  conflict: boolean | null;
  syncStatus: string;
  ackOutcome: string;
  ackRevision: number | null;
  ackStatus: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function positiveInteger(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseGeoSource(value: unknown): Delivery['geoSource'] {
  const source = value as Record<string, unknown> | null;
  const title = text(source?.title);
  const url = text(source?.url);
  const publishedAt = text(source?.publishedAt);
  if (!title || !/^https:\/\//i.test(url) || !Number.isFinite(Date.parse(publishedAt))) return null;
  try {
    const link = new URL(url);
    if (link.protocol !== 'https:' || link.username || link.password) return null;
    return { title, url, publishedAt };
  } catch {
    return null;
  }
}

function parseDelivery(value: unknown): Delivery {
  const row = value as Record<string, unknown> | null;
  const deliveryId = text(row?.deliveryId);
  if (!row || !deliveryId || deliveryId !== row.deliveryId) throw new Error(disconnected);
  const lifecycle = text(row.lifecycle);
  const withdrawn = lifecycle === 'withdrawn';
  return {
    deliveryId,
    title: withdrawn ? '已撤回的投递' : text(row.title) || '未提供标题',
    summary: withdrawn ? '' : text(row.summary),
    body: withdrawn ? '' : typeof row.body === 'string' ? row.body : '',
    sourceNames: Array.isArray(row.sourceNames) ? row.sourceNames.map(text).filter(Boolean) : [],
    publishedAt: text(row.publishedAt),
    lifecycle,
    revision: positiveInteger(row.revision),
    changeSeq: positiveInteger(row.changeSeq),
    newsStatus: text(row.newsStatus),
    geoStatus: text(row.geoStatus),
    geoSource: lifecycle === 'active' && row.conflict === false ? parseGeoSource(row.geoSource) : null,
    geoShared: row.geoShared === true,
    conflict: typeof row.conflict === 'boolean' ? row.conflict : null,
    syncStatus: text(row.syncStatus),
    ackOutcome: text(row.ackOutcome),
    ackRevision: positiveInteger(row.ackRevision),
    ackStatus: text(row.ackStatus),
  };
}

async function get<T>(url: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const data = await apiFetch<T & { ok: boolean }>(url, { method: 'GET', signal: controller.signal });
    if (data?.ok !== true) throw new Error(disconnected);
    return data;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function readPage(status: string, cursor = '') {
  const params = new URLSearchParams({ status });
  if (cursor) params.set('cursor', cursor);
  const data = await get<{ items?: unknown[]; nextCursor?: unknown }>(`/api/admin/intelligence/inbox?${params}`);
  if (!Array.isArray(data.items) || (data.nextCursor !== null && typeof data.nextCursor !== 'string')) {
    throw new Error(disconnected);
  }
  return { items: data.items.map(parseDelivery), nextCursor: data.nextCursor || '' };
}

function errorMessage(error: unknown, writing = false) {
  const { status, data, retryAfter } = (error ?? {}) as {
    status?: number;
    data?: { code?: string; error?: string };
    retryAfter?: string | null;
  };
  if (status === 401) return '登录已失效，请重新登录。';
  if (status === 403) return '权限或请求来源校验未通过，请刷新页面后重试。';
  if (status === 429) {
    const seconds = Number(retryAfter);
    return Number.isFinite(seconds) && seconds > 0
      ? `请求过于频繁，请约 ${Math.ceil(seconds)} 秒后重试。`
      : '请求过于频繁，请稍后重试。';
  }
  if (data?.code === unsupported) return unsupportedMessage;
  if (data?.code === cursorExpired) return cursorExpiredMessage;
  if (data?.code && text(data.error)) return text(data.error).slice(0, 200);
  if (status === 404 || status === 405) return disconnected;
  if (writing) return '未能确认操作结果，请刷新收件箱核对。';
  if (status && status >= 500) return '收件箱暂时无法读取，请稍后重试。';
  return disconnected;
}

function errorCode(error: unknown): string {
  const data = (error as { data?: { code?: unknown } } | null)?.data;
  return typeof data?.code === 'string' ? data.code : '';
}

async function post<T>(url: string, body?: ReviewRequest | AckRequest | GeoRequest | { id?: string }) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const data = await apiFetch<T & { ok: boolean }>(url, {
      method: 'POST', body: JSON.stringify(body), signal: controller.signal,
    });
    if (data?.ok !== true) throw Object.assign(new Error(disconnected), { data });
    return data;
  } finally {
    window.clearTimeout(timer);
  }
}

function report(element: HTMLElement, content: string, failed = false) {
  element.hidden = !content;
  element.textContent = content;
  element.classList.toggle('border-error/60', failed);
}

interface SyncState {
  status: string;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  hasCursor: boolean;
  reason?: string | null;
  backlog?: number | boolean | string | null;
  hasMore?: boolean | null;
}

interface AckResult {
  attempted: number;
  sent: number;
  failed: number;
}

interface AckRetryResult extends AckResult {
  queued: number;
}

interface SyncResult {
  received: number;
  applied: number;
  pages: number;
  hasMore: boolean;
  nextCursor: string | null;
  acks: AckResult;
  sync?: Pick<SyncState, 'status' | 'reason' | 'backlog' | 'hasMore'>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function ackSummary(acks: AckResult) {
  if (![acks?.attempted, acks?.sent, acks?.failed].every(isCount)) {
    return '回执发送结果未确认，请查看情报总览。';
  }
  return `回执尝试 ${acks.attempted} 条，已发送 ${acks.sent} 条，失败 ${acks.failed} 条。`;
}

function syncMessage(value: unknown): string {
  const raw = text(value);
  if (raw === unsupported || raw.includes(unsupported)) return unsupportedMessage;
  if (raw === cursorExpired || raw.includes(cursorExpired)) return cursorExpiredMessage;
  return raw;
}

function isCursorExpired(value: unknown): boolean {
  return text(value).includes(cursorExpired);
}

function backlogMessage(value: unknown, hasMore: boolean | null | undefined): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return `${value.toLocaleString('zh-CN')} 条`;
  }
  if (typeof value === 'boolean') return value ? '仍有待同步变更' : '已追到最新';
  if (typeof value === 'string' && value.trim()) return syncMessage(value);
  if (typeof hasMore === 'boolean') return hasMore ? '仍有下一页' : '已追到最新';
  return '—';
}

// Keep local reads, Feed sync, manual ACK retry and reviews mutually exclusive.
function bindToolbar(root: HTMLElement, reload: () => Promise<void>, onBusy?: (busy: boolean) => void) {
  const refresh = root.querySelector<HTMLButtonElement>('[data-refresh]')!;
  const sync = root.querySelector<HTMLButtonElement>('#sync-feed')!;
  const reset = root.querySelector<HTMLButtonElement>('[data-reset-cursor]');
  const result = root.querySelector<HTMLElement>('[data-sync-result]')!;
  let busy = false;

  async function run(button: HTMLButtonElement, label: string, work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    setButtonLoading(button, true, label);
    refresh.disabled = sync.disabled = true;
    if (reset) reset.disabled = true;
    onBusy?.(true);
    try {
      await work();
    } finally {
      setButtonLoading(button, false);
      busy = refresh.disabled = sync.disabled = false;
      if (reset) reset.disabled = false;
      onBusy?.(false);
    }
  }

  const refreshLocal = () => run(refresh, '刷新中…', async () => {
    report(result, '');
    await reload();
  });
  refresh.addEventListener('click', refreshLocal);
  const syncFeed = async () => {
    report(result, '正在同步 Feed…');
    try {
      const data = await post<SyncResult>('/api/admin/intelligence/sync');
      if (!isCount(data.received) || !isCount(data.applied) || !isCount(data.pages) || data.pages < 1 || data.pages > 10 ||
          typeof data.hasMore !== 'boolean' ||
          !data.acks || !isCount(data.acks.attempted) || !isCount(data.acks.sent) || !isCount(data.acks.failed)) {
        report(result, '同步结果未确认，请刷新收件箱核对。', true);
      } else {
        const next = data.hasMore ? '仍有下一页，请再次点击同步。' : '已追到最新变更。';
        report(result, `本次同步完成 · 处理 ${data.pages} 页 · 已接收 ${data.received} 条，已应用 ${data.applied} 条。${next}${ackSummary(data.acks)}`,
          data.acks.failed > 0);
      }
    } catch (error) {
      if (reset) reset.hidden = errorCode(error) !== cursorExpired;
      report(result, `同步失败：${errorMessage(error, true)}`, true);
    }
    // A failed attempt also changes the persisted Feed status.
    await reload();
  };
  sync.addEventListener('click', () => run(sync, '同步中…', syncFeed));
  reset?.addEventListener('click', () => run(reset, '重置并同步…', async () => {
    report(result, '正在重置 Feed 游标…');
    try {
      const data = await post<{ reset: boolean; preservedHistory: boolean }>('/api/admin/intelligence/reset', {});
      if (data.reset !== true || data.preservedHistory !== true) {
        throw new Error(disconnected);
      }
      reset.hidden = true;
      await syncFeed();
    } catch (error) {
      reset.hidden = errorCode(error) !== cursorExpired;
      report(result, `重置失败：${errorMessage(error, true)}`, true);
      await reload();
    }
  }));
  void refreshLocal();
  return run;
}

function publishedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '发布时间未知' : date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function reviewSummary(item: Delivery) {
  if (item.lifecycle === 'withdrawn') return '已撤回';
  return `新闻 · ${newsLabels.get(item.newsStatus) ?? disconnected}　GEO · ${geoLabels.get(item.geoStatus) ?? disconnected}`;
}

// External Feed text stays in text nodes; delivery IDs never become selectors or HTML.
function deliveryRow(item: Delivery, preview: boolean) {
  const li = document.createElement('li');
  const link = document.createElement('a');
  const hash = new URLSearchParams({ delivery: item.deliveryId });
  link.href = `${preview ? inboxPath : ''}#${hash}`;
  link.className = 'block rounded-lg border-l-[3px] border-transparent px-4 py-4 [overflow-wrap:anywhere] hover:bg-background focus-visible:outline-primary aria-[current=true]:border-primary aria-[current=true]:bg-primary/5';
  li.append(link);

  const meta = document.createElement('span');
  meta.className = 'mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-text-muted';
  const sources = item.sourceNames;
  const source = sources.length > 1 ? `${sources[0]} 等 ${sources.length} 个来源` : sources[0] || '来源未知';
  meta.textContent = `${source} · ${publishedAt(item.publishedAt)}`;
  if (item.revision !== null) meta.append(` · r${item.revision}`);
  const title = document.createElement('span');
  title.className = 'line-clamp-2 text-sm font-semibold leading-relaxed';
  title.textContent = item.title;
  link.append(meta, title);
  if (item.summary && !preview) {
    const summary = document.createElement('span');
    summary.className = 'mt-1 line-clamp-2 text-sm leading-relaxed text-text-muted';
    summary.textContent = item.summary;
    link.append(summary);
  }
  if (!preview) {
    const states = document.createElement('span');
    states.dataset.reviewSummary = '';
    states.className = 'mt-2 block text-xs text-text-muted';
    states.textContent = reviewSummary(item);
    link.append(states);
  }
  const flags = [
    item.conflict && '内容冲突',
    item.syncStatus === 'failed' && '同步失败',
  ].filter(Boolean);
  if (flags.length) {
    const flag = document.createElement('span');
    flag.className = 'mt-2 inline-block rounded border border-warning/40 bg-warning/10 px-2 py-1 text-xs font-medium';
    flag.textContent = flags.join(' · ');
    link.append(flag);
  }
  return li;
}

interface Overview {
  news?: {excluded:{language:number;source:number;other:number};received:number;filtered:number;zh:number;en:number;translated:number;pending:number;invalid:number;paused:boolean} | null;
  counts: Record<string, number>;
  ack: Record<string, number>;
  sync: SyncState;
  lastError?: string | null;
}

const feedStatusLabels = new Map(Object.entries({
  never: '尚未同步', ok: '最近一次同步成功', failed: '最近一次同步失败',
  syncing: '同步中', backlog: '仍有待同步变更', unsupported: '上游尚未支持变更同步',
  cursor_expired: '游标已过期',
}));

function syncTime(value: string | null) {
  if (value === null) return '—';
  if (!text(value)) return disconnected;
  // D1 CURRENT_TIMESTAMP is UTC, without a time zone suffix.
  const instant = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? value.replace(' ', 'T') + 'Z' : value;
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? disconnected : date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

export function initOverview(root: HTMLElement) {
  const message = root.querySelector<HTMLElement>('[data-message]')!;
  const preview = root.querySelector<HTMLElement>('[data-deliveries]')!;
  const counts = [...root.querySelectorAll<HTMLElement>('[data-count]')];
  const notice = root.querySelector<HTMLElement>('[data-overview-message]')!;
  const status = root.querySelector<HTMLElement>('[data-sync-status]')!;
  const attempt = root.querySelector<HTMLElement>('[data-last-attempt]')!;
  const success = root.querySelector<HTMLElement>('[data-last-success]')!;
  const cursor = root.querySelector<HTMLElement>('[data-sync-cursor]')!;
  const failure = root.querySelector<HTMLElement>('[data-sync-error]')!;
  const reason = root.querySelector<HTMLElement>('[data-sync-reason]')!;
  const backlog = root.querySelector<HTMLElement>('[data-sync-backlog]')!;
  const ackCounts = [...root.querySelectorAll<HTMLElement>('[data-ack]')];
  const retry = root.querySelector<HTMLButtonElement>('#retry-acks')!;
  const reset = root.querySelector<HTMLButtonElement>('[data-reset-cursor]');
  const ackResult = root.querySelector<HTMLElement>('[data-ack-result]')!;
  let canRetry = false;

  async function loadOverview() {
    const publication = root.querySelector<HTMLElement>('[data-news-overview]');
    if (publication) publication.textContent = '正在核对稿件…';
    notice.textContent = '读取中…';
    for (const count of [...counts, ...ackCounts]) count.textContent = '—';
    canRetry = false;
    if (reset) reset.hidden = true;
    status.textContent = '读取中…';
    status.classList.remove('text-error');
    attempt.textContent = success.textContent = cursor.textContent = reason.textContent = backlog.textContent = '—';
    failure.hidden = true;
    failure.textContent = '';
    try {
      const data = await get<Overview>('/api/admin/intelligence/overview');
      const n = data.news;
      if (publication) publication.textContent = n
        ? `已收 ${n.received} · 筛除 ${n.filtered}（语种不明 ${n.excluded.language}、来源不明 ${n.excluded.source}、开源关联或格式等其他原因 ${n.excluded.other}） · 中文原稿 ${n.zh} · 英文原稿 ${n.en} · 有效译稿 ${n.translated} · 待译 ${n.pending} · 校验失败 ${n.invalid}${n.paused?' · 已暂停展示译文':''}`
        : '暂时无法读取稿件统计';
      const values = counts.map(el => data.counts?.[el.dataset.count!]);
      if (!values.every(isCount)) throw new Error(disconnected);
      counts.forEach((el, index) => el.textContent = values[index].toLocaleString('zh-CN'));
      notice.textContent = '';
      const { sync } = data;
      if (!text(sync?.status) || typeof sync.hasCursor !== 'boolean') throw new Error(disconnected);
      const state = sync.status === 'ok' && sync.hasMore ? 'backlog' : sync.status;
      status.textContent = feedStatusLabels.get(state) ?? state;
      status.classList.toggle('text-error', sync.status === 'failed');
      attempt.textContent = syncTime(sync.lastAttemptAt);
      success.textContent = syncTime(sync.lastSuccessAt);
      cursor.textContent = sync.hasCursor ? '已保存' : '未保存';
      const lastError = syncMessage(sync.lastError || data.lastError);
      const syncReason = syncMessage(sync.reason);
      reason.textContent = syncReason || lastError || (sync.status === 'never' ? '尚未执行同步' : '—');
      backlog.textContent = backlogMessage(sync.backlog, sync.hasMore);
      failure.textContent = lastError ? `最近错误：${lastError}` : '';
      failure.hidden = !lastError || reason.textContent === lastError;
      if (reset) {
        reset.hidden = !(sync.status === 'cursor_expired' || isCursorExpired(sync.reason) ||
          isCursorExpired(sync.lastError) || isCursorExpired(data.lastError));
      }
      for (const el of ackCounts) {
        const n = data.ack?.[el.dataset.ack!];
        el.textContent = isCount(n) ? n.toLocaleString('zh-CN') : '—';
        el.classList.toggle('text-error', ['failed', 'dead'].includes(el.dataset.ack ?? '') && isCount(n) && n > 0);
      }
      canRetry = ['failed', 'dead'].some(key => isCount(data.ack?.[key]) && data.ack[key] > 0);
    } catch (error) {
      notice.textContent = errorMessage(error);
      status.textContent = disconnected;
      if (reset) reset.hidden = errorCode(error) !== cursorExpired;
    }
  }

  async function loadPreview() {
    message.hidden = false;
    message.textContent = '正在读取收件箱…';
    preview.replaceChildren();
    try {
      const { items, nextCursor } = await readPage('all');
      preview.replaceChildren(...items.slice(0, 5).map(item => deliveryRow(item, true)));
      message.hidden = items.length > 0;
      message.textContent = nextCursor ? '本页暂无投递，可前往收件箱加载更多。' : '暂无投递';
    } catch (error) {
      message.textContent = errorMessage(error);
    }
  }
  const run = bindToolbar(root, async () => {
    report(ackResult, '');
    await Promise.all([loadOverview(), loadPreview()]);
  }, busy => {
    retry.disabled = busy || !canRetry;
  });
  retry.addEventListener('click', () => {
    if (!canRetry || retry.disabled) return;
    void run(retry, '重试中…', async () => {
      report(root.querySelector<HTMLElement>('[data-sync-result]')!, '');
      report(ackResult, '正在重新发送失败回执…');
      try {
        const data = await post<AckRetryResult>('/api/admin/intelligence/ack-retry', {});
        if (![data.queued, data.attempted, data.sent, data.failed].every(isCount)) {
          report(ackResult, '重试结果未确认，请查看情报总览。', true);
        } else {
          report(ackResult, `重新排队 ${data.queued} 条。${ackSummary(data)}`, data.failed > 0);
        }
      } catch (error) {
        report(ackResult, `重试失败：${errorMessage(error, true)}`, true);
      }
      await loadOverview();
    });
  });
}

function renderDetail(article: HTMLElement, item: Delivery) {
  const source = item.lifecycle === 'active' ? item.geoSource : null;
  article.querySelector<HTMLElement>('[data-geo-source]')!.hidden = !source;
  const link = article.querySelector<HTMLAnchorElement>('[data-geo-link]')!;
  link.textContent = source?.url ?? '';
  if (source) link.href = source.url;
  else link.removeAttribute('href');
  const fields: Record<string, string> = {
    geoTitle: source?.title ?? '',
    geoDate: source ? publishedAt(source.publishedAt) : '',
    title: item.title,
    deliveryId: item.deliveryId,
    publishedAt: publishedAt(item.publishedAt),
    summary: item.lifecycle === 'withdrawn' ? '该投递已撤回。' : item.summary || '暂无摘要',
    body: item.lifecycle === 'withdrawn' ? '已撤回，不展示正文。' : item.body || '收件箱未提供正文。',
    sourceNames: item.sourceNames.join('、') || '未提供来源',
    revision: item.revision === null ? disconnected : String(item.revision),
    changeSeq: item.changeSeq === null ? disconnected : String(item.changeSeq),
    conflict: item.conflict === null ? disconnected : item.conflict ? '有冲突' : '无冲突',
    lifecycle: lifecycleLabels.get(item.lifecycle) ?? disconnected,
    newsStatus: newsLabels.get(item.newsStatus) ?? disconnected,
    geoStatus: geoLabels.get(item.geoStatus) ?? disconnected,
    syncStatus: syncLabels.get(item.syncStatus) ?? disconnected,
  };
  article.querySelectorAll<HTMLElement>('[data-field]').forEach(field => {
    field.textContent = fields[field.dataset.field!];
  });
}

export function initInbox(root: HTMLElement) {
  const status = root.dataset.status!;
  const more = root.querySelector<HTMLButtonElement>('#load-more')!;
  const pagination = root.querySelector<HTMLElement>('[data-pagination]')!;
  const list = root.querySelector<HTMLElement>('[data-deliveries]')!;
  const loaded = root.querySelector<HTMLElement>('[data-loaded]')!;
  const message = root.querySelector<HTMLElement>('[data-message]')!;
  const empty = root.querySelector<HTMLElement>('[data-empty]')!;
  const emptyText = empty.querySelector('p')!;
  const emptyIcon = empty.querySelector('span')!;
  const placeholder = root.querySelector<HTMLElement>('[data-placeholder]')!;
  const detail = root.querySelector<HTMLElement>('article')!;
  const body = detail.querySelector<HTMLDetailsElement>('[data-body]')!;
  const controls = detail.querySelector<HTMLElement>('[data-review-controls]')!;
  const candidateHint = controls.querySelector<HTMLElement>('[data-candidate-hint]')!;
  const readOnly = detail.querySelector<HTMLElement>('[data-readonly]')!;
  const result = detail.querySelector<HTMLElement>('[data-review-result]')!;
  const buttons = [...controls.querySelectorAll<HTMLButtonElement>('[data-review]')];
  const ackState = detail.querySelector<HTMLElement>('[data-ack-state]')!;
  const ackControls = detail.querySelector<HTMLElement>('[data-ack-controls]')!;
  const ackButtons = [...ackControls.querySelectorAll<HTMLButtonElement>('[data-outcome]')];
  const geoState = detail.querySelector<HTMLElement>('[data-geo-state]')!;
  const geoControls = detail.querySelector<HTMLElement>('[data-geo-controls]')!;
  const geoShare = geoControls.querySelector<HTMLButtonElement>('[data-geo-share]')!;
  const geoShareLabel = geoShare.querySelector<HTMLElement>('[data-btn-label]')!;
  const items = new Map<string, Delivery>();
  const rows = new Map<string, HTMLAnchorElement>();
  let selected: HTMLAnchorElement | undefined;
  let current: Delivery | undefined;
  let busy = false;
  let stale = false;
  let submitting: Delivery | undefined;
  let cursor = '';

  function canChangeReference(item: Delivery) {
    return !stale && item.revision !== null && item.changeSeq !== null &&
      (item.geoShared || (item.lifecycle === 'active' && item.geoStatus === 'approved' &&
        item.geoSource !== null && item.ackOutcome !== 'rejected' && item.ackOutcome !== 'merged'));
  }

  function updateControls() {
    const item = current;
    const reviewingOther = submitting && submitting !== item;
    const reviewable = item && (item.lifecycle === 'active' || item.lifecycle === 'archived') &&
      item.revision !== null && item.changeSeq !== null && item.syncStatus === 'synced' && item.conflict !== null &&
      newsLabels.has(item.newsStatus) && geoLabels.has(item.geoStatus) && !stale && !reviewingOther;
    controls.hidden = !reviewable;
    readOnly.hidden = Boolean(reviewable);
    readOnly.textContent = item?.lifecycle === 'withdrawn' ? '已撤回，不能审核。'
      : reviewingOther ? '正在提交另一条投递的审核结果…'
      : stale ? '请刷新收件箱，核对最新投递后再审核。' : '投递状态、修订版本或变更序号不明确，暂不可审核。';
    candidateHint.hidden = !reviewable || item.geoStatus === 'candidate' || item.geoStatus === 'approved';
    const outcome = !reviewable || item.ackOutcome ? null : item.geoStatus === 'approved' ? 'adopted'
      : item.newsStatus === 'ignored' && item.geoStatus === 'rejected' ? 'rejected' : null;
    ackState.textContent = item?.ackOutcome
      ? `r${item.ackRevision} · ${outcomes.get(item.ackOutcome) ?? '已记录'} · ${ackStates.get(item.ackStatus) ?? '状态未知'}。此投递的终态不可更改。`
      : outcome ? '请核实实际使用情况。确认后回执将入队，后续修订也不能更改终态。'
      : '未记录回执。本地审核不会自动发送回执。';
    ackControls.hidden = !outcome;
    geoControls.hidden = !item || !canChangeReference(item);
    geoShare.disabled = busy || geoControls.hidden;
    if (!busy) geoShareLabel.textContent = item?.geoShared ? '撤下选题参考' : '展示为选题参考';
    geoState.textContent = item?.geoShared ? '已允许展示。同步追平后可匹配相关问题，撤下不影响审核和回执。'
      : !item?.geoSource || item.lifecycle !== 'active' ? '暂无可公开的近 30 天原文。'
      : '未展示。仅展示近 30 天的原文，批准 GEO 不会自动公开。';
    for (const button of ackButtons) {
      button.hidden = button.dataset.outcome !== outcome;
      button.classList.toggle('hidden', button.hidden);
      button.disabled = busy || button.hidden;
    }
    for (const button of buttons) {
      const action = button.dataset.review as ReviewAction;
      const target = reviewTargets[action];
      button.disabled = busy || !reviewable || !target || item[target.field] === target.value ||
        !target.allowed.some(value => value === item[target.field]);
    }
  }

  function showMessage(content: string, icon = 'info') {
    empty.hidden = items.size > 0;
    message.hidden = !items.size || !content;
    message.textContent = items.size ? content : '';
    emptyText.textContent = items.size ? '' : content;
    emptyIcon.textContent = icon;
  }

  function selectDelivery(moveFocus: boolean) {
    const id = new URLSearchParams(location.hash.slice(1)).get('delivery');
    const item = id ? items.get(id) : items.values().next().value;
    const previous = selected;
    if (current !== item) {
      report(result, '');
      // The Feed body is the reviewer's source text. Show it on selection so
      // the detail panel does not look empty while the summary is visible.
      body.open = Boolean(item?.body || item?.lifecycle === 'withdrawn');
    }
    current = item;
    updateControls();
    selected?.removeAttribute('aria-current');
    selected = item && rows.get(item.deliveryId);
    selected?.setAttribute('aria-current', 'true');
    root.toggleAttribute('data-detail-open', Boolean(id && item));
    detail.hidden = !item;
    placeholder.hidden = Boolean(item);
    placeholder.textContent = id
      ? '已加载的投递中未找到这条记录。'
      : '选择一条投递查看正文、来源与处理状态。';
    if (item) {
      renderDetail(detail, item);
      if (previous !== selected) detail.parentElement!.scrollTop = 0;
    } else {
      detail.querySelectorAll('[data-field]').forEach(field => field.textContent = '');
    }
    if (moveFocus && window.matchMedia('(max-width: 767px)').matches) {
      if (id && item) {
        detail.querySelector('h3')!.focus({ preventScroll: true });
        detail.parentElement!.scrollIntoView();
      } else if (!id && previous) {
        previous.focus({ preventScroll: true });
        previous.scrollIntoView({ block: 'center' });
      }
    }
  }

  function removeDelivery(item: Delivery) {
    rows.get(item.deliveryId)?.parentElement?.remove();
    rows.delete(item.deliveryId);
    items.delete(item.deliveryId);
    loaded.textContent = `已加载 ${items.size} 条`;
    if (current === item) history.replaceState(history.state, '', '#list');
    selectDelivery(false);
  }

  async function load(append: boolean) {
    showMessage(append ? '正在加载更多…' : '正在读取收件箱…', 'schedule');
    list.setAttribute('aria-busy', 'true');
    try {
      const page = await readPage(status, append ? cursor : '');
      if (!append) {
        stale = false;
        items.clear();
        rows.clear();
        list.replaceChildren();
      }
      for (const item of page.items) {
        const row = deliveryRow(item, false);
        const existing = rows.get(item.deliveryId);
        if (existing) existing.parentElement!.replaceWith(row);
        else list.append(row);
        items.set(item.deliveryId, item);
        rows.set(item.deliveryId, row.querySelector('a')!);
      }
      const stalled = append && page.nextCursor === cursor;
      cursor = stalled ? '' : page.nextCursor;
      loaded.textContent = `已加载 ${items.size} 条`;
      if (stalled) showMessage('分页未更新，请刷新收件箱。', 'warning');
      else if (!items.size) showMessage(cursor ? '本页暂无投递。' : '暂无投递', 'apps');
      else showMessage('');
      selectDelivery(!append);
    } catch (error) {
      if (!append) stale = true;
      showMessage(errorMessage(error) + (items.size ? ' 当前仍显示上次读取的内容。' : ''), 'cloud_off');
    } finally {
      pagination.hidden = !cursor;
      list.removeAttribute('aria-busy');
    }
  }

  window.addEventListener('hashchange', () => selectDelivery(true));
  const run = bindToolbar(root, () => load(false), (loading) => {
    busy = loading;
    more.disabled = busy || stale;
    updateControls();
  });
  more.addEventListener('click', () => run(more, '加载中…', () => load(true)));

  geoShare.addEventListener('click', async () => {
    const item = current;
    if (!item || geoShare.disabled || geoControls.hidden || !canChangeReference(item)) return;
    const { deliveryId, revision, changeSeq, geoSource, geoShared } = item;
    if (revision === null || changeSeq === null) return;
    if (!document.querySelector('#niux-confirm-dialog [data-confirm-ok]')) {
      report(result, '无法打开确认窗口，请刷新后重试。', true);
      return;
    }
    const shared = !geoShared;
    const preview = geoSource ? `《${geoSource.title}》\n${geoSource.url}` : `投递 ${deliveryId}（原文预览已失效）`;
    const confirmed = await confirmDialog({
      title: shared ? '展示为选题参考？' : '撤下选题参考？',
      message: `${preview}\n仅展示近 30 天的原文。${shared ? '用户可见标题、日期和原文地址，请确认链接安全且不含敏感信息。' : ''}不改变 GEO 审核，不发送或更改 Feed 回执。`,
      confirmLabel: shared ? '确认展示' : '确认撤下',
      danger: true,
    });
    if (!confirmed) return;
    if (current !== item || busy || geoShare.disabled || geoControls.hidden || !canChangeReference(item) ||
        item.revision !== revision || item.changeSeq !== changeSeq || item.geoShared !== geoShared || item.geoSource !== geoSource) {
      showMessage('投递状态已变化，请刷新收件箱后重新确认。', 'warning');
      return;
    }
    await run(geoShare, '提交中…', async () => {
      submitting = item;
      report(result, '');
      try {
        const data = await post<Pick<Delivery, 'deliveryId' | 'geoShared'>>(
          '/api/admin/intelligence/geo-reference', { deliveryId, revision, changeSeq, shared, confirmed: true }
        );
        if (data.deliveryId !== deliveryId || data.geoShared !== shared) throw new Error(disconnected);
        item.geoShared = data.geoShared;
        const summary = shared ? '已允许作为选题参考。' : '已撤下选题参考。';
        if (current === item) report(result, summary);
        else showMessage(`${item.title} · ${summary}`, 'check_circle');
      } catch (error) {
        stale = true;
        if (['DELIVERY_WITHDRAWN', 'DELIVERY_NOT_FOUND'].includes(errorCode(error))) removeDelivery(item);
        const reason = errorMessage(error, true);
        const failure = `选题参考更新失败：${reason}${reason.includes('刷新') ? '' : ' 请刷新收件箱核对。'}`;
        if (current === item) report(result, failure, true);
        else showMessage(`投递 ${deliveryId} · ${failure}`, 'warning');
      } finally {
        submitting = undefined;
      }
    });
  });

  for (const button of ackButtons) {
    button.addEventListener('click', async () => {
      const item = current;
      const outcome = button.dataset.outcome;
      if (!item || button.disabled || ackControls.hidden || (outcome !== 'adopted' && outcome !== 'rejected')) return;
      const { deliveryId, revision, changeSeq } = item;
      if (revision === null || changeSeq === null) return;
      // confirmDialog otherwise defaults to success when its modal is missing.
      if (!document.querySelector('#niux-confirm-dialog [data-confirm-ok]')) {
        report(result, '无法打开确认窗口，请刷新后重试。', true);
        return;
      }
      const confirmed = await confirmDialog({
        title: outcome === 'adopted' ? 'GEO 已实际采用这条投递？' : '新闻和 GEO 均不采用这条投递？',
        message: `《${item.title.slice(0, 80)}》r${revision}。回执将发给 Feed，后续修订也不能更改终态。`,
        confirmLabel: outcome === 'adopted' ? '确认已采用' : '确认均不采用',
        danger: true,
      });
      if (!confirmed || current !== item || button.disabled || ackControls.hidden) return;
      await run(button, '记录中…', async () => {
        submitting = item;
        report(result, '');
        try {
          const data = await post<Pick<Delivery, 'deliveryId' | 'ackOutcome' | 'ackRevision' | 'ackStatus'>>(
            '/api/admin/intelligence/ack', { deliveryId, revision, changeSeq, outcome, confirmed: true }
          );
          if (data.deliveryId !== deliveryId || data.ackOutcome !== outcome ||
              !positiveInteger(data.ackRevision) || !ackStates.has(data.ackStatus)) throw new Error(disconnected);
          item.ackOutcome = outcome;
          item.ackRevision = data.ackRevision;
          item.ackStatus = data.ackStatus;
          const summary = `r${item.ackRevision} 回执：${outcomes.get(outcome)}，${ackStates.get(item.ackStatus)}。`;
          if (current === item) report(result, summary);
          else showMessage(`${item.title} · ${summary}`, 'check_circle');
        } catch (error) {
          stale = true;
          if (['DELIVERY_WITHDRAWN', 'DELIVERY_NOT_FOUND'].includes(errorCode(error))) removeDelivery(item);
          await load(false);
          const failure = `回执确认失败：${errorMessage(error, true)}`;
          if (current?.deliveryId === deliveryId) report(result, failure, true);
          else showMessage(`投递 ${deliveryId} · ${failure}`, 'warning');
        } finally {
          submitting = undefined;
        }
      });
    });
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const item = current;
      if (!item || button.disabled || controls.hidden) return;
      const { deliveryId, revision, changeSeq } = item;
      if (revision === null || changeSeq === null) return;
      const action = button.dataset.review as ReviewAction;
      const target = reviewTargets[action];
      void run(button, '提交中…', async () => {
        submitting = item;
        report(result, '');
        try {
          const data = await post<Pick<Delivery, 'deliveryId' | 'newsStatus' | 'geoStatus' | 'lifecycle'>>(
            '/api/admin/intelligence/inbox', { deliveryId, action, revision, changeSeq }
          );
          if (data?.ok !== true || data.deliveryId !== item.deliveryId || data[target.field] !== target.value ||
              !newsLabels.has(data.newsStatus) || !geoLabels.has(data.geoStatus) ||
              (data.lifecycle !== 'active' && data.lifecycle !== 'archived')) {
            throw new Error(disconnected);
          }
          item.newsStatus = data.newsStatus;
          item.geoStatus = data.geoStatus;
          item.lifecycle = data.lifecycle;
          if (status !== 'all' && item.newsStatus !== status) removeDelivery(item);
          const states = rows.get(item.deliveryId)?.querySelector('[data-review-summary]');
          if (states) states.textContent = reviewSummary(item);
          if (current === item) {
            renderDetail(detail, item);
            report(result, target.message);
          } else {
            showMessage(`${item.title} · ${target.message}。${!items.size && !cursor ? '暂无其他投递。' : ''}`, 'check_circle');
          }
        } catch (error) {
          const code = (error as { data?: { code?: string } })?.data?.code;
          stale = true;
          const changed = code === 'DELIVERY_CHANGED';
          if (code === 'DELIVERY_WITHDRAWN' || code === 'DELIVERY_NOT_FOUND') {
            // Do not retain withdrawn content if the follow-up GET also fails.
            removeDelivery(item);
            await load(false);
          } else if (changed) {
            // A newer change can have the same revision. Never retry a review automatically.
            if (current === item) {
              history.replaceState(history.state, '', `#${new URLSearchParams({ delivery: deliveryId })}`);
            }
            await load(false);
          }
          const failure = changed
            ? '投递或审核状态已更新，本次操作未生效，请核对后重新审核。'
            : `审核失败：${errorMessage(error, true)}`;
          if (current?.deliveryId === deliveryId) report(result, failure, true);
          else showMessage(`投递 ${deliveryId} · ${failure}${stale ? ' 请刷新收件箱。' : ''}`, 'warning');
        } finally {
          submitting = undefined;
        }
      });
    });
  }
}
