import type {
  GeoActionKey,
  GeoDimensionKey,
  GeoServiceConfig,
  GeoTierId,
  User,
} from '../../types';

export interface GeoEngineRegistryItem {
  id: string;
  region: 'global' | 'domestic';
  nameZh: string;
  nameEn: string;
  primaryBot: string;
  secondaryBots?: string[];
  requiresLlmsTxt: boolean;
  requiresSchema: boolean;
  pushProtocol: 'indexnow' | 'baidu' | 'sitemap';
  weight: number;
  descriptionZh: string;
  descriptionEn: string;
}

export interface GeoCrawlerPreset {
  bot: string;
  vendor: string;
  region: 'global' | 'domestic';
  purpose: 'retrieval' | 'training';
  recommendedAllow: boolean;
  labelZh: string;
  labelEn: string;
  noteZh: string;
  noteEn: string;
}

export interface GeoDimensionMeta {
  key: GeoDimensionKey;
  weight: number; // Sum across all 5 dimensions = 100
  category: 'geo' | 'seo';
  labelZh: string;
  labelEn: string;
  shortZh: string;
  shortEn: string;
  descriptionZh: string;
  descriptionEn: string;
}

export interface GeoActionMeta {
  key: GeoActionKey;
  labelZh: string;
  labelEn: string;
  descriptionZh: string;
  descriptionEn: string;
  icon: string;
}

/**
 * Single Source of Truth for Global (5) + Domestic (5) AI & Search Engines.
 * UI matrices, scoring, and comparison cards read exclusively from this registry.
 */
export const GEO_ENGINE_REGISTRY: GeoEngineRegistryItem[] = [
  // Global Engines (5)
  {
    id: 'google_ai',
    region: 'global',
    nameZh: 'Google 搜索与 AI Overviews',
    nameEn: 'Google Search & AI Overviews',
    primaryBot: 'Googlebot',
    secondaryBots: ['Google-Extended'],
    requiresLlmsTxt: false,
    requiresSchema: true,
    pushProtocol: 'sitemap',
    weight: 1.2,
    descriptionZh: '依赖规范 TDK、Canonical、JSON-LD 实体与 sitemap 索引',
    descriptionEn: 'Relies on clean TDK, Canonical, Schema JSON-LD & XML sitemap',
  },
  {
    id: 'bing_copilot',
    region: 'global',
    nameZh: 'Bing 与 ChatGPT Search',
    nameEn: 'Bing & ChatGPT Search',
    primaryBot: 'Bingbot',
    secondaryBots: ['OAI-SearchBot'],
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'indexnow',
    weight: 1.2,
    descriptionZh: '深度接入 IndexNow 免费秒推协议，并联动 ChatGPT 联网搜索索引',
    descriptionEn: 'Native IndexNow push protocol powering Bing & ChatGPT Search',
  },
  {
    id: 'openai_search',
    region: 'global',
    nameZh: 'OpenAI 实时检索 (OAI-SearchBot)',
    nameEn: 'OpenAI Live Search (OAI-SearchBot)',
    primaryBot: 'OAI-SearchBot',
    secondaryBots: ['ChatGPT-User'],
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'indexnow',
    weight: 1.1,
    descriptionZh: '放行 OAI-SearchBot 可在屏蔽 GPTBot 训练的同时获得 ChatGPT 引用',
    descriptionEn: 'Allowing OAI-SearchBot enables ChatGPT citations even if GPTBot is blocked',
  },
  {
    id: 'perplexity',
    region: 'global',
    nameZh: 'Perplexity AI 答案引擎',
    nameEn: 'Perplexity Answer Engine',
    primaryBot: 'PerplexityBot',
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'indexnow',
    weight: 1.0,
    descriptionZh: '高度偏好结构化 H1/H2 问答、/llms.txt 与权威实体摘要',
    descriptionEn: 'Strongly prefers structured H1/H2 Q&A, /llms.txt & entity summaries',
  },
  {
    id: 'claude',
    region: 'global',
    nameZh: 'Claude Web Search',
    nameEn: 'Claude Web Search',
    primaryBot: 'Claude-SearchBot',
    secondaryBots: ['ClaudeBot'],
    requiresLlmsTxt: true,
    requiresSchema: false,
    pushProtocol: 'sitemap',
    weight: 0.9,
    descriptionZh: '优先抓取规范 Markdown / llms.txt 语料与清晰语义页面',
    descriptionEn: 'Prefers clean Markdown / llms.txt corpora and semantic HTML',
  },

  // Domestic Engines (5)
  {
    id: 'baidu_ernie',
    region: 'domestic',
    nameZh: '百度搜索与文心一言',
    nameEn: 'Baidu Search & ERNIE',
    primaryBot: 'Baiduspider',
    requiresLlmsTxt: false,
    requiresSchema: true,
    pushProtocol: 'baidu',
    weight: 1.2,
    descriptionZh: '中文核心搜索入口，支持百度站长免费主动推送 API 快速收录',
    descriptionEn: 'Core CN search & ERNIE index supporting free Baidu Link Submit API',
  },
  {
    id: 'doubao_bytedance',
    region: 'domestic',
    nameZh: '字节豆包与头条搜索',
    nameEn: 'ByteDance Doubao & Toutiao',
    primaryBot: 'Bytespider',
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'sitemap',
    weight: 1.1,
    descriptionZh: '依赖 Bytespider 放行策略、中文语义摘要与完整 OpenGraph 元数据',
    descriptionEn: 'Depends on Bytespider access, Chinese semantic copy & OpenGraph tags',
  },
  {
    id: 'deepseek',
    region: 'domestic',
    nameZh: 'DeepSeek 联网搜索',
    nameEn: 'DeepSeek Web Search',
    primaryBot: 'DeepSeekBot',
    secondaryBots: ['Baiduspider', 'Bingbot'],
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'indexnow',
    weight: 1.1,
    descriptionZh: '结合 /llms.txt 清晰事实列表与结构化技术文档可显著提升引用权重',
    descriptionEn: 'Combines clean /llms.txt fact lists with structured technical docs',
  },
  {
    id: 'kimi_moonshot',
    region: 'domestic',
    nameZh: 'Kimi 智能助手搜索',
    nameEn: 'Kimi AI Search',
    primaryBot: 'MoonshotBot',
    secondaryBots: ['Sogou web spider'],
    requiresLlmsTxt: true,
    requiresSchema: false,
    pushProtocol: 'sitemap',
    weight: 0.9,
    descriptionZh: '偏好长文结构清晰的 H1-H3 目录层次与标准 /llms-full.txt 摘要',
    descriptionEn: 'Favors clear H1-H3 hierarchy and clean /llms-full.txt summaries',
  },
  {
    id: 'qwen_yuanbao',
    region: 'domestic',
    nameZh: '通义千问 / 腾讯元宝',
    nameEn: 'Alibaba Qwen / Tencent Yuanbao',
    primaryBot: 'YisouSpider',
    secondaryBots: ['Sogou web spider', '360Spider'],
    requiresLlmsTxt: true,
    requiresSchema: true,
    pushProtocol: 'sitemap',
    weight: 0.9,
    descriptionZh: '覆盖阿里夸克/通义与腾讯搜狗/元宝检索生态，重视 FAQ 与实体结构',
    descriptionEn: 'Covers Qwen/Quark & Tencent Sogou/Yuanbao retrieval ecosystems',
  },
];

/**
 * Declarative AI Crawler Presets separating Retrieval/Citation bots from Training bots.
 */
export const GEO_CRAWLER_PRESETS: GeoCrawlerPreset[] = [
  {
    bot: 'OAI-SearchBot',
    vendor: 'OpenAI',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'ChatGPT 实时搜索爬虫',
    labelEn: 'ChatGPT Live Search Bot',
    noteZh: '放行以在 ChatGPT 联网答案中获得引用链接',
    noteEn: 'Allow for live citations in ChatGPT Search',
  },
  {
    bot: 'PerplexityBot',
    vendor: 'Perplexity',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Perplexity 答案引擎爬虫',
    labelEn: 'Perplexity Answer Bot',
    noteZh: '放行以进入 Perplexity 实时来源列表',
    noteEn: 'Allow for Perplexity cited answers',
  },
  {
    bot: 'Claude-SearchBot',
    vendor: 'Anthropic',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Claude 联网检索爬虫',
    labelEn: 'Claude Search Bot',
    noteZh: '放行以供 Claude 实时检索引用',
    noteEn: 'Allow for Claude web retrieval citations',
  },
  {
    bot: 'Googlebot',
    vendor: 'Google',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Google 搜索主爬虫',
    labelEn: 'Google Search Core Bot',
    noteZh: 'Google 搜索与 AI Overviews 核心收录通道',
    noteEn: 'Core indexing bot for Google & AI Overviews',
  },
  {
    bot: 'Bingbot',
    vendor: 'Microsoft',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Bing 搜索主爬虫',
    labelEn: 'Bing Search Core Bot',
    noteZh: '支持 IndexNow 实时触发与 Copilot 引用',
    noteEn: 'Powers Bing, IndexNow & Copilot answers',
  },
  {
    bot: 'Baiduspider',
    vendor: 'Baidu',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '百度与文心检索爬虫',
    labelEn: 'Baidu & ERNIE Spider',
    noteZh: '国内百度搜索及文心一言核心抓取通道',
    noteEn: 'Primary China search & ERNIE indexing bot',
  },
  {
    bot: 'Bytespider',
    vendor: 'ByteDance',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '字节豆包 / 头条爬虫',
    labelEn: 'ByteDance Doubao Spider',
    noteZh: '豆包与头条搜索检索入口，可按需开启或关闭',
    noteEn: 'Retrieval crawler for Doubao & Toutiao',
  },
  {
    bot: 'Sogou web spider',
    vendor: 'Tencent / Sogou',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '搜狗与腾讯元宝爬虫',
    labelEn: 'Sogou & Tencent Yuanbao Spider',
    noteZh: '支撑微信搜一搜与腾讯元宝生态检索',
    noteEn: 'Feeds WeChat Search & Tencent Yuanbao',
  },
  {
    bot: 'GPTBot',
    vendor: 'OpenAI',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'OpenAI 模型训练爬虫',
    labelEn: 'OpenAI Model Training Bot',
    noteZh: '仅用于基座模型训练，屏蔽不影响 ChatGPT 联网引用',
    noteEn: 'Used for training; blocking does not hurt ChatGPT Search',
  },
  {
    bot: 'Google-Extended',
    vendor: 'Google',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'Google AI 训练授权标识',
    labelEn: 'Google AI Training Token',
    noteZh: '控制内容是否用于 AI 模型训练，不影响普通搜索排名',
    noteEn: 'Controls AI training usage without impacting Google Search ranking',
  },
];

/**
 * 5 Evaluation Dimensions summing cleanly to 100 points.
 */
export const GEO_DIMENSION_REGISTRY: GeoDimensionMeta[] = [
  {
    key: 'technicalSeo',
    weight: 25,
    category: 'seo',
    labelZh: '基础技术 SEO',
    labelEn: 'Technical SEO',
    shortZh: '技术 SEO',
    shortEn: 'Tech SEO',
    descriptionZh: 'TTFB 响应、TDK 标题描述、Canonical 规范链接、OpenGraph 与 H1/H2 语义结构',
    descriptionEn: 'TTFB, Title/Description, Canonical, OpenGraph & H1/H2 hierarchy',
  },
  {
    key: 'aiCorpus',
    weight: 25,
    category: 'geo',
    labelZh: 'AI 语料可读性 (llms.txt)',
    labelEn: 'AI Corpus (llms.txt)',
    shortZh: 'AI 语料',
    shortEn: 'AI Corpus',
    descriptionZh: '/llms.txt 标准索引文件、清晰事实摘要、问答段落与低噪声信息密度',
    descriptionEn: '/llms.txt specification, crisp factual summary, Q&A density',
  },
  {
    key: 'entitySchema',
    weight: 20,
    category: 'geo',
    labelZh: '实体与结构化数据',
    labelEn: 'Entity & Schema',
    shortZh: '实体结构',
    shortEn: 'Schema',
    descriptionZh: 'Schema.org JSON-LD（WebSite / Organization / SoftwareApplication / FAQPage）',
    descriptionEn: 'Schema.org JSON-LD entities (WebSite, Organization, FAQPage)',
  },
  {
    key: 'crawlerAccess',
    weight: 15,
    category: 'geo',
    labelZh: '国内外 AI 爬虫治理',
    labelEn: 'AI Crawler Governance',
    shortZh: '爬虫放行',
    shortEn: 'Crawlers',
    descriptionZh: 'robots.txt 对国内（百度/豆包/搜狗）与海外（OAI/Perplexity/Google/Bing）检索爬虫的精准放行',
    descriptionEn: 'robots.txt readiness for global & domestic AI retrieval crawlers',
  },
  {
    key: 'indexPush',
    weight: 15,
    category: 'seo',
    labelZh: '索引与主动推送协议',
    labelEn: 'Indexing & Push Protocol',
    shortZh: '索引推送',
    shortEn: 'Indexing',
    descriptionZh: 'sitemap.xml 完整度、IndexNow 协议密钥校验与百度主动推送就绪度',
    descriptionEn: 'sitemap.xml validity, IndexNow key & Baidu push readiness',
  },
];

export const GEO_ACTION_META: Record<GeoActionKey, GeoActionMeta> = {
  liteAudit: {
    key: 'liteAudit',
    labelZh: '轻量 GEO/SEO 评测',
    labelEn: 'Lite GEO/SEO Audit',
    descriptionZh: '6 阶段实时探测页面 TDK、Schema、robots.txt、llms.txt 与 10 引擎就绪矩阵',
    descriptionEn: '6-stage live probe of TDK, Schema, robots.txt, llms.txt & 10-engine matrix',
    icon: 'radar',
  },
  deepAudit: {
    key: 'deepAudit',
    labelZh: '深度诊断与提排推演',
    labelEn: 'Deep Audit & Lift Plan',
    descriptionZh: '完整内容密度剖析、逐项提分推演与国内外平台修复优先级清单',
    descriptionEn: 'Full density audit, What-If score lift modeling & prioritized fixes',
    icon: 'analytics',
  },
  monitorRefresh: {
    key: 'monitorRefresh',
    labelZh: '监控复测验收',
    labelEn: 'Monitoring Re-Check',
    descriptionZh: '重新探测目标站点并生成前后基线对比、引擎转绿验收与趋势点',
    descriptionEn: 'Re-probe target to verify score gain, engine green-flips & trend points',
    icon: 'monitoring',
  },
  assetGenerate: {
    key: 'assetGenerate',
    labelZh: '全套优化资产生成',
    labelEn: 'Generate Optimization Bundle',
    descriptionZh: '一键生成标准 llms.txt、AI robots.txt、Schema JSON-LD 与 sitemap.xml',
    descriptionEn: 'Generate llms.txt, AI robots.txt, Schema JSON-LD & sitemap.xml',
    icon: 'auto_awesome',
  },
  edgePublish: {
    key: 'edgePublish',
    labelZh: '站内边缘一键托管',
    labelEn: '1-Click Edge Hosting',
    descriptionZh: '将全套优化文件零代码部署至 NIUX 边缘节点，立即可被国内外爬虫抓取',
    descriptionEn: 'Zero-code edge deploy for your NIUX subdomain, live for crawlers immediately',
    icon: 'cloud_upload',
  },
  pushSubmit: {
    key: 'pushSubmit',
    labelZh: '双通道主动推送',
    labelEn: 'Dual-Channel Push',
    descriptionZh: '通过免费 IndexNow 国际协议或百度站长 API 提交 URL 加速收录',
    descriptionEn: 'Submit URLs via free IndexNow or Baidu Link Submit API',
    icon: 'send',
  },
};

export const GEO_TIER_ORDER: GeoTierId[] = ['free', 'pro', 'enterprise'];

export function normalizeGeoTierId(raw?: string | null): GeoTierId {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'enterprise' || clean === 'flagship') return 'enterprise';
  if (clean === 'pro' || clean === 'growth') return 'pro';
  return 'free';
}

export const DEFAULT_GEO_CONFIG: GeoServiceConfig = {
  enabled: true,
  freeSignupBonus: 30,
  freeMonthlyGrant: 20,
  freeBalanceCap: 50,
  actionCosts: {
    liteAudit: 2,
    deepAudit: 5,
    monitorRefresh: 3,
    assetGenerate: 4,
    edgePublish: 5,
    pushSubmit: 2,
  },
  tiers: {
    free: {
      id: 'free',
      nameZh: '免费基础版',
      nameEn: 'Starter Free',
      priceMonthly: 0,
      priceUsd: 0,
      priceCny: 0,
      currency: 'USD',
      monthlyPointsGrant: 20,
      maxHostedDomains: 0,
      allowIndexNow: false,
      allowBaiduPush: false,
      allowDeepAudit: true,
      allowMonitoring: true,
      allowExport: true,
      descriptionZh: '免费二级域名起步 + 注册赠 30 积分、每月领 20 积分，支持实时 GEO 诊断与资产导出',
      descriptionEn: 'Free subdomain starter + 30 signup pts & 20/mo free claim for live audits and asset export',
    },
    pro: {
      id: 'pro',
      nameZh: '专业版',
      nameEn: 'Pro',
      badgeZh: '最受欢迎',
      badgeEn: 'Recommended',
      priceMonthly: 9,
      priceUsd: 9,
      priceCny: 39,
      currency: 'USD',
      monthlyPointsGrant: 400,
      maxHostedDomains: 5,
      allowIndexNow: true,
      allowBaiduPush: true,
      allowDeepAudit: true,
      allowMonitoring: true,
      allowExport: true,
      descriptionZh: '融合完整多记录 DNS、多域名配额、400 积分/月、5 个站内边缘托管及国内外双通道推送',
      descriptionEn: 'Full multi-record DNS, expanded subdomains, 400 pts/mo, 5 edge-hosted domains & IndexNow + Baidu push',
    },
    enterprise: {
      id: 'enterprise',
      nameZh: '企业旗舰版',
      nameEn: 'Enterprise',
      badgeZh: '无限托管',
      badgeEn: 'Unlimited',
      priceMonthly: 39,
      priceUsd: 39,
      priceCny: 199,
      currency: 'USD',
      monthlyPointsGrant: 2500,
      maxHostedDomains: -1,
      allowIndexNow: true,
      allowBaiduPush: true,
      allowDeepAudit: true,
      allowMonitoring: true,
      allowExport: true,
      descriptionZh: '无限二级域名与站内边缘托管、每月 2,500 GEO 积分、全通道推送与专属优先技术支持',
      descriptionEn: 'Unlimited subdomains & edge hosting, 2,500 GEO pts/mo, full push channels & dedicated priority SLA',
    },
  },
  creditPacks: [
    {
      id: 'pack_starter',
      nameZh: '轻量加油包',
      nameEn: 'Starter Pack',
      points: 200,
      price: 5,
      priceUsd: 5,
      priceCny: 29,
      currency: 'USD',
    },
    {
      id: 'pack_growth',
      nameZh: '增长加速包',
      nameEn: 'Growth Pack',
      points: 700,
      price: 15,
      priceUsd: 15,
      priceCny: 99,
      currency: 'USD',
      badgeZh: '省 14%',
      badgeEn: 'Save 14%',
    },
    {
      id: 'pack_agency',
      nameZh: '旗舰海量包',
      nameEn: 'Enterprise Pack',
      points: 2200,
      price: 39,
      priceUsd: 39,
      priceCny: 259,
      currency: 'USD',
      badgeZh: '性价比最高',
      badgeEn: 'Best Value',
    },
  ],
  probeLimits: {
    timeoutMs: 6000,
    maxBodyBytes: 512 * 1024,
    maxRedirects: 3,
  },
};

export function resolveEffectiveGeoTier(user?: Pick<User, 'plan' | 'geoTier'> | null): GeoTierId {
  if (!user) return 'free';
  if (user.geoTier) {
    return normalizeGeoTierId(user.geoTier);
  }
  if (user.plan === 'enterprise') return 'enterprise';
  return user.plan === 'pro' ? 'pro' : 'free';
}

export function mergeGeoConfig(incoming?: Partial<GeoServiceConfig> | null): GeoServiceConfig {
  if (!incoming || typeof incoming !== 'object') {
    return structuredClone(DEFAULT_GEO_CONFIG);
  }
  const rawTiers = (incoming.tiers || {}) as Record<string, Partial<GeoServiceConfig['tiers']['free']> | undefined>;
  const mergedTiers = {} as Record<GeoTierId, GeoServiceConfig['tiers']['free']>;
  for (const id of GEO_TIER_ORDER) {
    const legacySource =
      id === 'enterprise'
        ? rawTiers.enterprise || rawTiers.flagship
        : id === 'pro'
        ? rawTiers.pro || rawTiers.growth
        : rawTiers.free;
    const def = DEFAULT_GEO_CONFIG.tiers[id];
    const priceUsd =
      typeof legacySource?.priceUsd === 'number' && Number.isFinite(legacySource.priceUsd)
        ? legacySource.priceUsd
        : typeof legacySource?.priceMonthly === 'number' && Number.isFinite(legacySource.priceMonthly)
        ? legacySource.priceMonthly
        : def.priceUsd;
    const priceCny =
      typeof legacySource?.priceCny === 'number' && Number.isFinite(legacySource.priceCny)
        ? legacySource.priceCny
        : def.priceCny;
    mergedTiers[id] = {
      ...def,
      ...(legacySource || {}),
      id,
      priceUsd,
      priceMonthly: priceUsd,
      priceCny,
    };
  }
  return {
    enabled: incoming.enabled !== false,
    freeSignupBonus:
      typeof incoming.freeSignupBonus === 'number' && Number.isFinite(incoming.freeSignupBonus)
        ? Math.max(0, Math.min(1000, Math.round(incoming.freeSignupBonus)))
        : DEFAULT_GEO_CONFIG.freeSignupBonus,
    freeMonthlyGrant:
      typeof incoming.freeMonthlyGrant === 'number' && Number.isFinite(incoming.freeMonthlyGrant)
        ? Math.max(0, Math.min(1000, Math.round(incoming.freeMonthlyGrant)))
        : DEFAULT_GEO_CONFIG.freeMonthlyGrant,
    freeBalanceCap:
      typeof incoming.freeBalanceCap === 'number' && Number.isFinite(incoming.freeBalanceCap)
        ? Math.max(0, Math.min(5000, Math.round(incoming.freeBalanceCap)))
        : DEFAULT_GEO_CONFIG.freeBalanceCap,
    actionCosts: {
      ...DEFAULT_GEO_CONFIG.actionCosts,
      ...(incoming.actionCosts || {}),
    },
    tiers: mergedTiers,
    creditPacks:
      Array.isArray(incoming.creditPacks) && incoming.creditPacks.length > 0
        ? incoming.creditPacks.map((pack, idx) => {
            const defPack =
              DEFAULT_GEO_CONFIG.creditPacks[Math.min(idx, DEFAULT_GEO_CONFIG.creditPacks.length - 1)];
            const priceUsd =
              typeof pack.priceUsd === 'number' && Number.isFinite(pack.priceUsd)
                ? pack.priceUsd
                : typeof pack.price === 'number' && Number.isFinite(pack.price)
                ? pack.price
                : defPack.priceUsd;
            const priceCny =
              typeof pack.priceCny === 'number' && Number.isFinite(pack.priceCny)
                ? pack.priceCny
                : defPack.priceCny;
            return {
              ...defPack,
              ...pack,
              price: priceUsd,
              priceUsd,
              priceCny,
            };
          })
        : structuredClone(DEFAULT_GEO_CONFIG.creditPacks),
    probeLimits: {
      ...DEFAULT_GEO_CONFIG.probeLimits,
      ...(incoming.probeLimits || {}),
    },
  };
}
