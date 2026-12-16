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
  /** A verified discovery channel exposed by the product; not an indexing guarantee. */
  pushProtocol: 'indexnow' | 'baidu' | 'sitemap' | 'none';
  weight: number;
  descriptionZh: string;
  descriptionEn: string;
}

export interface GeoCrawlerPreset {
  bot: string;
  vendor: string;
  region: 'global' | 'domestic';
  purpose: 'retrieval' | 'user_triggered' | 'training';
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
    pushProtocol: 'sitemap',
    weight: 1.2,
    descriptionZh: '检查 Googlebot 可访问性、页面内容与 sitemap 发现信号；结构化数据不是抓取或展示保证',
    descriptionEn: 'Checks Googlebot access, page content and sitemap discovery; structured data does not guarantee crawling or display',
  },
  {
    id: 'bing_copilot',
    region: 'global',
    nameZh: 'Bing 与 ChatGPT Search',
    nameEn: 'Bing & ChatGPT Search',
    primaryBot: 'Bingbot',
    secondaryBots: ['OAI-SearchBot'],
    pushProtocol: 'indexnow',
    weight: 1.2,
    descriptionZh: '检查 Bingbot 与 OAI-SearchBot 可访问性；IndexNow 是更新通知渠道，不代表 ChatGPT 引用或收录',
    descriptionEn: 'Checks Bingbot and OAI-SearchBot access; IndexNow sends update notifications and does not establish ChatGPT citations or indexing',
  },
  {
    id: 'openai_search',
    region: 'global',
    nameZh: 'OpenAI 实时检索 (OAI-SearchBot)',
    nameEn: 'OpenAI Live Search (OAI-SearchBot)',
    primaryBot: 'OAI-SearchBot',
    pushProtocol: 'none',
    weight: 1.1,
    descriptionZh: '检查 OAI-SearchBot 可访问性与页面内容；不推断 ChatGPT Search 的实际引用结果',
    descriptionEn: 'Checks OAI-SearchBot access and page content; does not infer actual ChatGPT Search citations',
  },
  {
    id: 'perplexity',
    region: 'global',
    nameZh: 'Perplexity AI 答案引擎',
    nameEn: 'Perplexity Answer Engine',
    primaryBot: 'PerplexityBot',
    pushProtocol: 'none',
    weight: 1.0,
    descriptionZh: '检查 PerplexityBot 可访问性与可抽取页面内容；技术探测不代表答案引用',
    descriptionEn: 'Checks PerplexityBot access and extractable page content; a technical probe does not establish answer citations',
  },
  {
    id: 'claude',
    region: 'global',
    nameZh: 'Claude Web Search',
    nameEn: 'Claude Web Search',
    primaryBot: 'Claude-SearchBot',
    pushProtocol: 'none',
    weight: 0.9,
    descriptionZh: '检查 Claude 搜索爬虫可达性与页面可抽取正文',
    descriptionEn: 'Checks Claude search crawler access and extractable page content',
  },

  // Domestic Engines (5)
  {
    id: 'baidu_ernie',
    region: 'domestic',
    nameZh: '百度搜索与文心一言',
    nameEn: 'Baidu Search & ERNIE',
    primaryBot: 'Baiduspider',
    pushProtocol: 'baidu',
    weight: 1.2,
    descriptionZh: '检查 Baiduspider 可访问性；百度站长提交需要站点验证，回执不等于收录',
    descriptionEn: 'Checks Baiduspider access; Baidu Webmaster submission requires site verification and a receipt does not mean indexing',
  },
  {
    id: 'doubao_bytedance',
    region: 'domestic',
    nameZh: '字节豆包与头条搜索',
    nameEn: 'ByteDance Doubao & Toutiao',
    primaryBot: 'Bytespider',
    pushProtocol: 'none',
    weight: 1.1,
    descriptionZh: '检查 Bytespider 可访问性与中文页面内容；不把站点地图视为豆包引用保证',
    descriptionEn: 'Checks Bytespider access and Chinese page content; a sitemap is not treated as a Doubao citation guarantee',
  },
  {
    id: 'deepseek',
    region: 'domestic',
    nameZh: 'DeepSeek 联网搜索',
    nameEn: 'DeepSeek Web Search',
    primaryBot: 'DeepSeekBot',
    pushProtocol: 'none',
    weight: 1.1,
    descriptionZh: '检查 DeepSeekBot 可访问性与公开内容；不推断 DeepSeek 的实际索引或引用结果',
    descriptionEn: 'Checks DeepSeekBot access and public content; does not infer actual DeepSeek indexing or citations',
  },
  {
    id: 'kimi_moonshot',
    region: 'domestic',
    nameZh: 'Kimi 智能助手搜索',
    nameEn: 'Kimi AI Search',
    primaryBot: 'MoonshotBot',
    pushProtocol: 'none',
    weight: 0.9,
    descriptionZh: '检查 Moonshot 搜索爬虫可达性与页面可抽取正文',
    descriptionEn: 'Checks Moonshot search crawler access and extractable page content',
  },
  {
    id: 'qwen_yuanbao',
    region: 'domestic',
    nameZh: '通义千问 / 腾讯元宝',
    nameEn: 'Alibaba Qwen / Tencent Yuanbao',
    primaryBot: 'YisouSpider',
    secondaryBots: ['Sogou web spider'],
    pushProtocol: 'none',
    weight: 0.9,
    descriptionZh: '以 YisouSpider 与搜狗 UA 规则作有限技术检查；不据此确认通义或元宝已收录或引用',
    descriptionEn: 'Uses YisouSpider and Sogou user-agent rules as limited technical checks; does not confirm Qwen or Yuanbao indexing or citations',
  },
];

/**
 * Crawler policy presets for retrieval, user requests and model training.
 */
export const GEO_CRAWLER_PRESETS: GeoCrawlerPreset[] = [
  // 1. Retrieval bots (default Allow in the generated robots.txt)
  {
    bot: 'OAI-SearchBot',
    vendor: 'OpenAI',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'ChatGPT 实时搜索爬虫',
    labelEn: 'ChatGPT Live Search Bot',
    noteZh: '允许搜索抓取，是否引用由 ChatGPT 决定',
    noteEn: 'Allow search crawling. ChatGPT decides what to cite.',
  },
  {
    bot: 'PerplexityBot',
    vendor: 'Perplexity',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Perplexity 答案引擎爬虫',
    labelEn: 'Perplexity Answer Bot',
    noteZh: '允许搜索抓取，来源由 Perplexity 选择',
    noteEn: 'Allow search crawling. Perplexity selects its sources.',
  },
  {
    bot: 'Claude-SearchBot',
    vendor: 'Anthropic',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Claude 联网检索爬虫',
    labelEn: 'Claude Search Bot',
    noteZh: '允许 Claude 搜索抓取，是否引用由平台决定',
    noteEn: 'Allow search crawling. Claude decides what to cite.',
  },
  {
    bot: 'Googlebot',
    vendor: 'Google',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Google 搜索主爬虫',
    labelEn: 'Google Search Core Bot',
    noteZh: '设置 Googlebot 抓取规则，收录和展示由 Google 决定',
    noteEn: 'Set Googlebot rules. Google decides what to index and display.',
  },
  {
    bot: 'Bingbot',
    vendor: 'Microsoft',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Bing 搜索主爬虫',
    labelEn: 'Bing Search Core Bot',
    noteZh: '设置 Bingbot 抓取规则，IndexNow 更新通知需另行提交',
    noteEn: 'Set Bingbot rules. Submit IndexNow notifications separately.',
  },
  {
    bot: 'Applebot',
    vendor: 'Apple',
    region: 'global',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Apple 搜索与 Siri 爬虫',
    labelEn: 'Apple Search & Siri Bot',
    noteZh: '设置 Applebot 抓取规则，搜索展示由 Apple 决定',
    noteEn: 'Set Applebot rules. Apple decides what to show in search.',
  },
  {
    bot: 'Baiduspider',
    vendor: 'Baidu',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '百度与文心检索爬虫',
    labelEn: 'Baidu & ERNIE Spider',
    noteZh: '设置百度搜索抓取规则，是否收录由百度决定',
    noteEn: 'Set Baidu crawl rules. Baidu decides what to index.',
  },
  {
    bot: 'Bytespider',
    vendor: 'ByteDance',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '字节豆包 / 头条爬虫',
    labelEn: 'ByteDance Doubao Spider',
    noteZh: '设置 Bytespider 抓取规则，不能据此确认豆包引用',
    noteEn: 'Set Bytespider rules. These do not confirm Doubao citations.',
  },
  {
    bot: 'DeepSeekBot',
    vendor: 'DeepSeek',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'DeepSeek 联网检索爬虫',
    labelEn: 'DeepSeek Retrieval Bot',
    noteZh: '设置 DeepSeekBot 抓取规则，是否引用由平台决定',
    noteEn: 'Set DeepSeekBot rules. DeepSeek decides what to cite.',
  },
  {
    bot: 'MoonshotBot',
    vendor: 'Moonshot / Kimi',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: 'Kimi (Moonshot) 检索爬虫',
    labelEn: 'Kimi (Moonshot) Bot',
    noteZh: '设置 MoonshotBot 抓取规则，来源由 Kimi 选择',
    noteEn: 'Set MoonshotBot rules. Kimi selects its sources.',
  },
  {
    bot: 'YisouSpider',
    vendor: 'Alibaba / Quark',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '神马 / 夸克与通义爬虫',
    labelEn: 'Alibaba Yisou / Quark Spider',
    noteZh: '设置 YisouSpider 抓取规则，不能据此确认通义收录',
    noteEn: 'Set YisouSpider rules. These do not confirm Qwen indexing.',
  },
  {
    bot: 'Sogou web spider',
    vendor: 'Tencent / Sogou',
    region: 'domestic',
    purpose: 'retrieval',
    recommendedAllow: true,
    labelZh: '搜狗与腾讯元宝爬虫',
    labelEn: 'Sogou & Tencent Yuanbao Spider',
    noteZh: '设置搜狗爬虫规则，不能据此确认腾讯元宝引用',
    noteEn: 'Set Sogou crawl rules. These do not confirm Yuanbao citations.',
  },

  // 2. User-Triggered Real-Time Fetchers (Default Allow; note partial robots.txt semantics)
  {
    bot: 'ChatGPT-User',
    vendor: 'OpenAI',
    region: 'global',
    purpose: 'user_triggered',
    recommendedAllow: true,
    labelZh: 'ChatGPT 用户实时打开抓取',
    labelEn: 'ChatGPT User-Triggered Fetcher',
    noteZh: '用于 ChatGPT 用户请求的网页访问，规则适用方式由平台决定',
    noteEn: 'For pages requested by ChatGPT users. The platform decides how to apply crawl rules.',
  },
  {
    bot: 'Claude-User',
    vendor: 'Anthropic',
    region: 'global',
    purpose: 'user_triggered',
    recommendedAllow: true,
    labelZh: 'Claude 用户实时会话抓取',
    labelEn: 'Claude User-Triggered Fetcher',
    noteZh: '用于 Claude 用户请求的网页访问，规则适用方式由平台决定',
    noteEn: 'For pages requested by Claude users. The platform decides how to apply crawl rules.',
  },
  {
    bot: 'Perplexity-User',
    vendor: 'Perplexity',
    region: 'global',
    purpose: 'user_triggered',
    recommendedAllow: true,
    labelZh: 'Perplexity 用户实时会话抓取',
    labelEn: 'Perplexity User-Triggered Fetcher',
    noteZh: '用于 Perplexity 用户请求的网页访问，规则适用方式由平台决定',
    noteEn: 'For pages requested by Perplexity users. The platform decides how to apply crawl rules.',
  },

  // 3. Training crawlers and tokens (default Disallow, configured separately from retrieval)
  {
    bot: 'GPTBot',
    vendor: 'OpenAI',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'OpenAI 模型训练爬虫',
    labelEn: 'OpenAI Model Training Bot',
    noteZh: '声明训练抓取偏好，搜索规则可在 OAI-SearchBot 单独设置',
    noteEn: 'Set training preferences separately from OAI-SearchBot rules.',
  },
  {
    bot: 'ClaudeBot',
    vendor: 'Anthropic',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'Anthropic 模型训练爬虫',
    labelEn: 'Anthropic Model Training Bot',
    noteZh: '声明训练抓取偏好，搜索规则可在 Claude-SearchBot 单独设置',
    noteEn: 'Set training preferences separately from Claude-SearchBot rules.',
  },
  {
    bot: 'Google-Extended',
    vendor: 'Google',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'Google AI 训练授权标识',
    labelEn: 'Google AI Training Token',
    noteZh: '声明 AI 训练偏好，与 Googlebot 抓取规则分开设置',
    noteEn: 'Set AI training preferences separately from Googlebot rules.',
  },
  {
    bot: 'Applebot-Extended',
    vendor: 'Apple',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'Apple AI 训练授权标识',
    labelEn: 'Apple AI Training Token',
    noteZh: '声明 AI 训练偏好，与 Applebot 抓取规则分开设置',
    noteEn: 'Set AI training preferences separately from Applebot rules.',
  },
  {
    bot: 'CCBot',
    vendor: 'Common Crawl',
    region: 'global',
    purpose: 'training',
    recommendedAllow: false,
    labelZh: 'Common Crawl 公共训练集爬虫',
    labelEn: 'Common Crawl Training Bot',
    noteZh: '声明是否允许 Common Crawl 抓取公开内容',
    noteEn: 'Specify whether Common Crawl may crawl public content.',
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
    descriptionZh: 'HTTP 状态、页面标题与描述、Canonical 一致性、noindex 指令、Open Graph 与 H1/H2 结构',
    descriptionEn: 'HTTP status, title and description, canonical URL, noindex directives, Open Graph and H1/H2 structure',
  },
  {
    key: 'aiCorpus',
    weight: 25,
    category: 'geo',
    labelZh: '正文可提取性与内容结构',
    labelEn: 'Text Extraction & Content Structure',
    shortZh: '正文结构',
    shortEn: 'Content',
    descriptionZh: '检查初始 HTML 中可提取的正文、问答结构、事实数据、署名和日期',
    descriptionEn: 'Checks the initial HTML for extractable text, direct answers, facts, authorship and dates',
  },
  {
    key: 'entitySchema',
    weight: 20,
    category: 'geo',
    labelZh: '实体与结构化数据',
    labelEn: 'Entity & Schema',
    shortZh: '实体结构',
    shortEn: 'Schema',
    descriptionZh: '已检测到的 Schema.org JSON-LD 完整度；属于辅助结构化信号，不是平台抓取、排名或引用门槛',
    descriptionEn: 'Completeness of detected Schema.org JSON-LD; a supporting signal, not a platform crawling, ranking, or citation requirement',
  },
  {
    key: 'crawlerAccess',
    weight: 15,
    category: 'geo',
    labelZh: '国内外 AI 爬虫治理',
    labelEn: 'AI Crawler Governance',
    shortZh: '爬虫放行',
    shortEn: 'Crawlers',
    descriptionZh: '检查目标网址的 robots.txt 规则是否允许各检索爬虫抓取',
    descriptionEn: 'Checks whether robots.txt allows retrieval crawlers to fetch the target URL',
  },
  {
    key: 'indexPush',
    weight: 15,
    category: 'seo',
    labelZh: '索引与主动推送协议',
    labelEn: 'Indexing & Push Protocol',
    shortZh: '索引推送',
    shortEn: 'Indexing',
    descriptionZh: '检查 XML 站点地图标记、robots.txt 中的 Sitemap 声明和 IndexNow 密钥验证状态',
    descriptionEn: 'Checks for XML sitemap markers, Sitemap entries in robots.txt and IndexNow key verification',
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
    labelZh: '深度诊断与技术评分预估',
    labelEn: 'Deep Audit & Technical Score Estimate',
    descriptionZh: '抽查页面内容和抓取规则，按优先级列出问题，预估修复后的技术评分和就绪平台数',
    descriptionEn: 'Sample pages and crawl rules, prioritize issues and estimate technical scores and readiness after fixes',
    icon: 'analytics',
  },
  monitorRefresh: {
    key: 'monitorRefresh',
    labelZh: '技术复测与对比',
    labelEn: 'Technical Recheck & Comparison',
    descriptionZh: '复测目标网站，对比基准与本次的技术评分和各平台就绪状态，更新评分趋势',
    descriptionEn: 'Repeat the audit, compare technical scores and readiness with the baseline and update the score trend',
    icon: 'monitoring',
  },
  assetGenerate: {
    key: 'assetGenerate',
    labelZh: '全套优化资产生成',
    labelEn: 'Generate Optimization Bundle',
    descriptionZh: '生成可选导航文件 llms.txt、爬虫规则 robots.txt、Schema JSON-LD 与 sitemap.xml',
    descriptionEn: 'Generate optional llms.txt navigation, robots.txt rules, Schema JSON-LD and sitemap.xml',
    icon: 'auto_awesome',
  },
  edgePublish: {
    key: 'edgePublish',
    labelZh: '站内边缘一键托管',
    labelEn: '1-Click Edge Hosting',
    descriptionZh: '将配置文件发布到 NiuX 边缘节点，发布后请复测公网访问情况。是否抓取由各平台决定',
    descriptionEn: 'Publish files to NiuX Edge and recheck public access. Each platform decides whether to crawl them',
    icon: 'cloud_upload',
  },
  pushSubmit: {
    key: 'pushSubmit',
    labelZh: '双通道主动推送',
    labelEn: 'Dual-Channel Push',
    descriptionZh: '向对应提交服务发送 URL 更新通知；平台是否抓取、收录及其时间由平台决定',
    descriptionEn: 'Send URL update notifications to supported submission services; crawling, indexing and timing are platform-controlled',
    icon: 'send',
  },
  citationCheck: {
    key: 'citationCheck',
    labelZh: 'AI 问答可见度实测',
    labelEn: 'AI Answer Visibility Check',
    descriptionZh: '联网抽测 1–3 个问题，区分盲测与品牌对照。查看本次回答是否提及品牌、搜索来源是否包含官网',
    descriptionEn: 'Test 1–3 questions online. Check brand mentions and official site links in search sources, with blind and branded samples shown separately',
    icon: 'fact_check',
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
    citationCheck: 4,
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
      descriptionZh: '无限二级域名与站内边缘托管、每月 2,500 积分、全通道推送与专属优先技术支持',
      descriptionEn: 'Unlimited subdomains & edge hosting, 2,500 pts/mo, full push channels & dedicated priority SLA',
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
      liteAudit:
        typeof incoming.actionCosts?.liteAudit === 'number' && Number.isFinite(incoming.actionCosts.liteAudit)
          ? Math.max(0, Math.round(incoming.actionCosts.liteAudit))
          : DEFAULT_GEO_CONFIG.actionCosts.liteAudit,
      deepAudit:
        typeof incoming.actionCosts?.deepAudit === 'number' && Number.isFinite(incoming.actionCosts.deepAudit)
          ? Math.max(0, Math.round(incoming.actionCosts.deepAudit))
          : DEFAULT_GEO_CONFIG.actionCosts.deepAudit,
      monitorRefresh:
        typeof incoming.actionCosts?.monitorRefresh === 'number' && Number.isFinite(incoming.actionCosts.monitorRefresh)
          ? Math.max(0, Math.round(incoming.actionCosts.monitorRefresh))
          : DEFAULT_GEO_CONFIG.actionCosts.monitorRefresh,
      assetGenerate:
        typeof incoming.actionCosts?.assetGenerate === 'number' && Number.isFinite(incoming.actionCosts.assetGenerate)
          ? Math.max(0, Math.round(incoming.actionCosts.assetGenerate))
          : DEFAULT_GEO_CONFIG.actionCosts.assetGenerate,
      edgePublish:
        typeof incoming.actionCosts?.edgePublish === 'number' && Number.isFinite(incoming.actionCosts.edgePublish)
          ? Math.max(0, Math.round(incoming.actionCosts.edgePublish))
          : DEFAULT_GEO_CONFIG.actionCosts.edgePublish,
      pushSubmit:
        typeof incoming.actionCosts?.pushSubmit === 'number' && Number.isFinite(incoming.actionCosts.pushSubmit)
          ? Math.max(0, Math.round(incoming.actionCosts.pushSubmit))
          : DEFAULT_GEO_CONFIG.actionCosts.pushSubmit,
      citationCheck:
        typeof incoming.actionCosts?.citationCheck === 'number' && Number.isFinite(incoming.actionCosts.citationCheck)
          ? Math.max(0, Math.round(incoming.actionCosts.citationCheck))
          : DEFAULT_GEO_CONFIG.actionCosts.citationCheck,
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
