import type { Language } from '../types';
import { GEO_DIMENSION_REGISTRY } from './geo/registry';

export type GuideCategoryKey = 'geo' | 'dns' | 'billing';

export interface GuideStep {
  title: string;
  body: string;
  code?: string;
}

export interface GuideFaq {
  q: string;
  a: string;
}

export interface GuideArticle {
  slug: string;
  categoryKey: GuideCategoryKey;
  category: string;
  readMinutes: number;
  updatedAt: string;
  title: string;
  summary: string;
  targetAudience: string;
  dnsTemplate?: Array<{ type: string; host: string; value: string; proxied: string; ttl: string }>;
  steps: GuideStep[];
  faqs: GuideFaq[];
}

export const HELP_CATEGORIES: Record<Language, Array<{ key: 'all' | GuideCategoryKey; label: string }>> = {
  zh: [
    { key: 'all', label: '全部文档' },
    { key: 'geo', label: 'GEO 与 AI 优化' },
    { key: 'dns', label: '域名与 DNS 接入' },
    { key: 'billing', label: '套餐与积分规则' },
  ],
  en: [
    { key: 'all', label: 'All Articles' },
    { key: 'geo', label: 'GEO & AI Search' },
    { key: 'dns', label: 'Domains & DNS' },
    { key: 'billing', label: 'Plans & Billing' },
  ],
};

export const PLATFORM_FAQS: Record<Language, GuideFaq[]> = {
  zh: [
    {
      q: '免费基础版、专业版与企业旗舰版包含哪些融合权益？',
      a: 'NiuX 采用三档融合会员制：免费基础版（¥0/月）含 1 个永久二级域名、边缘 302 跳转、GEO 免费基础体检及每月免费领取积分；专业版（¥39/月）升级至 20 个二级域名、全套 A/CNAME/MX/TXT/NS 解析、400 积分/月、5 个域名站内边缘托管及 IndexNow + 百度双通道推送；企业旗舰版（¥199/月）提供不限域名与托管配额、2,500 积分/月及专属优先支持。',
    },
    {
      q: '什么是 GEO（生成式引擎优化），它和传统 SEO 有什么区别？',
      a: 'SEO 关注网页在搜索结果中的表现。GEO 还关注 AI 回答是否提到品牌、是否引用官网。NiuX 的技术体检查的是页面能否访问、正文是否可读、信息是否清晰。实际引用要看具体回答列出的来源，不能从体检分数推算。',
    },
    {
      q: '平台积分的双池扣减机制是如何计算的？永久加油包会过期吗？',
      a: '账户采用「优先消耗月度免费/订阅积分池，不足时自动从永久积分池补扣」的双池机制。未登录访客免费体验仅做基础静态检测（零消耗）；登录用户可在控制台查看每笔积分消耗明细。按需购入的永久积分加油包永不过期，跨月累计保留。',
    },
    {
      q: '免费子域名可以直接绑定 GitHub Pages、Vercel 或 Cloudflare Pages 吗？',
      a: '完全支持。在专业版或企业旗舰版权限下，进入域名 DNS 管理工作台点击「一键预设模板」，即可自动填充 GitHub Pages、Vercel（cname.vercel-dns.com）或 Cloudflare Pages 的标准 CNAME 记录，秒级同步至全球边缘 DNS。',
    },
    {
      q: '不同后缀的审核策略有什么区别？违规挂起会丢失解析吗？',
      a: '平台支持全局策略与按后缀独立覆盖：例如 .dev.niux.com 默认即时自动开通并同步 DNS；.vip.niux.com 启用人工审核机制，审核通过后自动推送初始解析快照。若域名被挂起，系统会撤销线上路由但完整保留数据库快照，解封后可一键恢复。',
    },
    {
      q: '边缘托管的 /llms.txt 与 /robots.txt 如何生效？',
      a: '在支持边缘托管的平台子域名上发布后，打开对应网址核对文件内容。/robots.txt 声明爬虫访问规则，/llms.txt 是供支持它的工具使用的可选导航。文件可以访问，只说明发布成功，不能证明爬虫已读取或 AI 已引用。',
    },
  ],
  en: [
    {
      q: 'What is included in the unified Starter Free, Pro, and Enterprise plans?',
      a: 'NiuX combines Domain DNS and GEO optimization into 3 plans: Starter Free ($0/mo) includes 1 free subdomain, Edge 302 Redirect, free baseline GEO checks, and monthly free credits; Pro ($9/mo) unlocks 20 subdomains, full A/CNAME/MX/TXT/NS DNS, 400 pts/mo, 5 edge-hosted GEO domains, and IndexNow + Baidu push; Enterprise ($39/mo) provides unlimited domains and hosting, 2,500 pts/mo, and priority SLA.',
    },
    {
      q: 'What is GEO (Generative Engine Optimization) vs traditional SEO?',
      a: 'SEO focuses on how pages perform in search results. GEO also looks at whether AI answers mention your brand or cite your site. The NiuX audit checks page access, readability and structure. To verify a citation, inspect the sources in the answer itself.',
    },
    {
      q: 'How do dual-pool platform points work, and do credit packs expire?',
      a: 'Monthly free or subscription points are always consumed first, falling back to your permanent pool only when needed. Unauthenticated guest checks run zero-cost baseline inspection; logged-in users see full ledger records. Pay-as-you-go permanent credit packs never expire.',
    },
    {
      q: 'Can I connect a subdomain to GitHub Pages, Vercel, or Cloudflare Pages?',
      a: 'Yes. Inside the Domain DNS Settings console, click any One-Click DNS Preset to populate standard CNAME records for GitHub Pages, Vercel (cname.vercel-dns.com), or Cloudflare Pages, synced globally in seconds.',
    },
    {
      q: 'How do suffix approval rules and reversible domain suspension work?',
      a: 'Admins set a global default (Auto or Manual) with per-suffix overrides (e.g. .dev.niux.com instant auto vs .vip.niux.com manual review). If suspended, live routes are revoked immediately while database snapshots are preserved for one-click recovery.',
    },
    {
      q: 'How does one-click edge hosting for /llms.txt and /robots.txt work?',
      a: 'After publishing to a supported platform subdomain, open each URL to check the contents. /robots.txt declares crawler rules. /llms.txt is an optional navigation file for tools that support it. A working URL confirms publication, not that a crawler read the file or an AI answer cited your site.',
    },
  ],
};

function readinessExample(lang: Language): string {
  const title = lang === 'zh' ? 'NiuX 综合技术准备度（满分 100 分）' : 'NiuX overall technical readiness (out of 100)';
  const rows = GEO_DIMENSION_REGISTRY.map((dim, i) =>
    `${i + 1}. ${lang === 'zh' ? dim.labelZh : dim.labelEn}: ${dim.weight}%`
  );
  return [`# ${title}`, ...rows].join('\n');
}

export const GUIDES_DATA: Record<Language, GuideArticle[]> = {
  zh: [
    {
      slug: 'geo-fundamentals',
      categoryKey: 'geo',
      category: 'GEO 核心概念',
      readMinutes: 5,
      updatedAt: '2026-12-13',
      title: '什么是 GEO？如何区分技术准备度、品牌提及和官网引用',
      summary: '生成式引擎优化（GEO）关注用户提问时 AI 如何呈现和引用网站内容。了解 NiuX 五维体检能检查什么，以及如何用同一组问题核对实际引用。',
      targetAudience: 'SaaS 创始人、内容增长团队、独立开发者与技术博主',
      steps: [
        {
          title: '一、先看回答里有什么证据',
          body: '例如，问“有哪些支持自定义域名的建站工具？”时，回答可能列出你的品牌，却只链接到第三方评测。这算品牌提及。要确认官网引用，还要检查回答的来源链接是否指向你的官网，以及对应页面能否支持回答中的说法。',
        },
        {
          title: '二、用技术体检定位页面问题',
          body: 'NiuX 按下列权重计算综合技术准备度。页面无法访问或带有 noindex 等情况会限制总分。“AI 可引用性与语料”检查可读正文、直接回答、事实、署名和日期等信号，/llms.txt 不计分。总分 80 分不代表有 80% 的引用概率。',
          code: readinessExample('zh'),
        },
        {
          title: '三、分开复测页面和回答',
          body: '先记录一组不含品牌名的品类问题和联网回答。更新产品页或帮助文档后，重跑技术体检确认问题是否修复。再用相同模型、联网设置和原问题复测，分别记录品牌提及、是否返回来源和官网链接。没有返回来源时，无法核实引用。',
        },
      ],
      faqs: [
        {
          q: '做好传统 SEO 之后，还需要专门做 GEO 吗？',
          a: '可以先复用现有页面。挑选用户常问的问题，检查正文能否直接回答，价格、功能限制和更新日期是否可核实。/llms.txt 只是可选的机器导航，不能保证 AI 引用官网或准确转述内容。',
        },
        {
          q: '未登录访客在公开 GEO 页可以检测什么？',
          a: '访客可以体验基础技术检查，查看 HTTPS、标题和描述等信号。预览展示的是技术检查结果，不能用来判断某个 AI 引擎是否引用了官网。',
        },
      ],
    },
    {
      slug: 'llms-txt-and-schema',
      categoryKey: 'geo',
      category: 'GEO 内容与导航',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: '如何维护产品页、JSON-LD 和可选的 /llms.txt 导航',
      summary: '先在官网写清可核实的事实，再让结构化数据与正文一致。需要为工具提供页面目录时，可以选用 /llms.txt。',
      targetAudience: '全栈开发者、文档站维护者、品牌官网运营',
      steps: [
        {
          title: '第一步：核对产品页和帮助文档',
          body: '优先维护用户能直接打开的页面。例如，在产品页写明各套餐的价格、币种和适用条件，在帮助文档中说明操作步骤和限制。标明来源和更新日期，区分品牌自述与第三方验证。',
        },
        {
          title: '第二步：让 JSON-LD 与可见正文一致',
          body: '按页面内容选择 Organization、SoftwareApplication 等类型。若使用 FAQPage，标记中的问答也应在页面上可见。JSON-LD 只是对页面信息的结构化描述，不能替代独立验证，也不保证 AI 回答准确。',
        },
        {
          title: '第三步：按需添加 /llms.txt 导航',
          body: '/llms.txt 是可选的 Markdown 目录，供支持它的工具查找页面。可以用一级标题写站点名称，接一行简介，再分组列出核心链接。它不计入 NiuX 技术评分，也不保证增加引用。',
          code: '# NiuX\n\n> 提供子域名管理与网站技术体检。\n\n## 常用页面\n- [套餐与价格](https://niux.com/pricing): 对比套餐权益。\n- [帮助中心](https://niux.com/help): 查询域名接入与 GEO 指南。',
        },
      ],
      faqs: [
        {
          q: '/llms.txt 和 /llms-full.txt 有什么区别？',
          a: '前者列出页面链接与简短说明，后者可以汇总较长的文档内容。两者都可选。如果维护副本容易造成信息过期，可以只维护原页面。',
        },
        {
          q: '如何发布并检查这些内容？',
          a: '把 JSON-LD 嵌入对应网页。若使用导航文件，可在支持边缘托管的子域名上发布，或在外部站点的根路径提供 /llms.txt。发布后打开文件，逐一核对链接与目标页内容。',
        },
      ],
    },
    {
      slug: 'ai-crawler-robots-policy',
      categoryKey: 'geo',
      category: '爬虫策略',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: '如何用 robots.txt 分别管理搜索与训练爬虫',
      summary: '按用途设置爬虫规则，核对公开页面是否可访问。允许访问不代表爬虫一定会来访，也不保证引用或引流。',
      targetAudience: '技术负责人、安全运维、内容型网站站长',
      steps: [
        {
          title: '第一步：区分请求用途',
          body: '搜索检索、用户主动请求和模型训练可能使用不同的标识和访问规则。例如，OAI-SearchBot 用于搜索，GPTBot 用于模型训练相关抓取。根据各服务的说明和站点政策分别决定允许范围。',
        },
        {
          title: '第二步：按用途设置规则',
          body: '下面的示例允许 OAI-SearchBot 访问，禁止 GPTBot 抓取，并声明站点地图地址。请根据站点政策把规则合并到现有文件中。私有内容仍需通过登录和权限控制来保护。',
          code: 'User-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://your-domain.niux.com/sitemap.xml',
        },
        {
          title: '第三步：检查页面响应和访问日志',
          body: '即使规则允许访问，防火墙也可能返回 403 或验证页面。用技术体检检查目标网址的状态码和正文，再查访问日志确认实际请求。一次检测成功只能说明当次请求的结果。',
        },
      ],
      faqs: [
        {
          q: '放行爬虫会拖慢源站吗？',
          a: '取决于请求频率、页面大小和缓存命中率。可以比较调整前后的源站请求量、带宽和响应时间，再决定是否调整缓存策略。',
        },
      ],
    },
    {
      slug: 'indexnow-baidu-push',
      categoryKey: 'geo',
      category: '网址提交与检查',
      readMinutes: 3,
      updatedAt: '2026-12-13',
      title: 'IndexNow 通知、百度网址提交与 Sitemap 检查',
      summary: '页面更新后，可以通知参与 IndexNow 的搜索引擎、向百度提交网址，并检查站点地图。是否抓取、是否收录以及具体时间由搜索引擎决定。',
      targetAudience: '独立站站长、内容团队、高频更新产品官网',
      steps: [
        {
          title: '第一步：通过 IndexNow 通知网址变更',
          body: '确认目标域名下的密钥文件可访问，内容与提交的密钥一致。选择该域名下有变更的网址，向参与 IndexNow 的搜索引擎发送通知。下面是两个示例网址，请替换为实际更新的页面。',
          code: 'https://example.com/products\nhttps://example.com/help/getting-started',
        },
        {
          title: '第二步：按需向百度提交网址',
          body: '在百度搜索资源平台验证站点，获取普通收录的 API 提交 Token。在工作台选择百度通道，填写对应站点的 Token 和网址。查看百度返回的处理结果，按提示核对网址归属、Token 和配额。',
        },
        {
          title: '第三步：检查 Sitemap 和声明',
          body: '工作台检查 /sitemap.xml 的基本结构和 /robots.txt 中的 Sitemap 声明。检查通过不等于已向搜索引擎提交站点地图。若只核验了托管副本，还需确认公网能否访问。',
        },
      ],
      faqs: [
        {
          q: '提交成功就代表页面已收录或被 AI 引用吗？',
          a: '不能。回执只反映本次提交的处理状态。可查站点日志确认抓取，查搜索引擎的站长工具了解收录情况。回执不提供任何 AI 服务的同步状态。要确认官网引用，请核对具体回答中的来源链接。',
        },
        {
          q: '哪些账户可以使用 IndexNow 和百度提交？',
          a: '默认情况下，专业版、企业旗舰版或有永久积分余额的账户可以使用这两个通道。具体权限以工作台显示为准。',
        },
      ],
    },
    {
      slug: 'geo-plans-and-points',
      categoryKey: 'billing',
      category: '套餐与计费',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: '免费 / 专业 / 企业三档融合会员与双池积分计费规则详解',
      summary: '一文读懂 NiuX 融合域名配额、DNS 记录权限、月度账户积分、按需永久加油包及中英文双币种定价（¥ CNY / $ USD）机制。',
      targetAudience: '评估套餐升级方案的个人开发者、成长团队与企业采购',
      steps: [
        {
          title: '一、三档融合会员定位（一套会员同时覆盖域名与 GEO）',
          body: '免费基础版（¥0 / $0）：提供 1 个永久二级域名、边缘 302 跳转、GEO 基础体检与每月免费领取积分，适合轻量体验；专业版（¥39/月 / $9/月）：提供 20 个二级域名、全套 A/CNAME/MX/TXT/NS 解析、400 积分/月、5 个域名站内托管及双通道主动推送；企业旗舰版（¥199/月 / $39/月）：不限域名与托管数量、2,500 积分/月与专属 SLA 保障。',
        },
        {
          title: '二、透明的按次积分消耗与双池抵扣顺序',
          body: '基础的访客体检与历史报告查阅完全免费（0 积分）。执行需要实时网络抓取或外部推送的动作时，系统严格按统一价目表扣减积分：轻量实时评测 1 积分、深度诊断推演 3 积分、监控复测验收 1 积分、资产包生成 2 积分、边缘托管发布 5 积分、双通道主动推送 1 积分。扣减时系统永远优先消耗当月免费/订阅积分，不足部分再自动从永不过期的永久积分池补足。',
        },
        {
          title: '三、中英文独立双币种与按需加油包',
          body: '中文站统一采用人民币（¥ CNY）展示与结算，英文站统一采用美元（$ USD）展示与结算，价格由平台后台独立配置。如果某个月度项目上线密集导致月度积分用尽，无需强行升级高档套餐，随时可在「价格方案」或「控制台 → 积分与订阅」选购永久加油包（200 / 700 / 2,200 积分），长期有效永不清零。',
        },
      ],
      faqs: [
        {
          q: '当月未用完的免费积分或订阅积分会累计到下个月吗？',
          a: '免费每月领取积分设有结余上限，订阅月度积分按账单周期重置发放；通过「永久积分加油包」购入的积分则进入独立永久池，永不过期、不随周期清零。',
        },
        {
          q: '升级套餐后，域名配额和月度积分多久生效？',
          a: '立即生效。升级为专业版或企业旗舰版后，您的域名数量上限、全类型 DNS 记录权限、托管域名配额以及当月积分会同步入账，可在「积分与账本」中实时核验。',
        },
      ],
    },
    {
      slug: 'github-pages',
      categoryKey: 'dns',
      category: '静态托管',
      readMinutes: 3,
      updatedAt: '2026-11-23',
      title: '免费二级域名绑定 GitHub Pages 完整指南',
      summary: '3 分钟将你的 .dev.niux.com 或 .niux.com 子域名绑定至 GitHub Pages 个人主页与开源项目文档，并开启强制 HTTPS。',
      targetAudience: '开源作者、个人博客、技术文档站开发者',
      dnsTemplate: [
        { type: 'CNAME', host: '@', value: '<username>.github.io', proxied: 'DNS Only (首次签发)', ttl: '300s' },
        { type: 'TXT', host: '_github-pages-challenge-<user>', value: '<github-token>', proxied: '不支持', ttl: '300s' },
      ],
      steps: [
        {
          title: '第一步：注册并开通目标二级域名',
          body: '在首页或 .dev.niux.com 后缀专区输入你心仪的前缀（例如 docs.dev.niux.com），选择初始解析类型并完成免费注册。.dev.niux.com 支持秒级自动开通。',
        },
        {
          title: '第二步：在 DNS 工作台一键套用 GitHub Pages 预设',
          body: '进入「我的域名 → 管理 DNS 解析」，点击顶部「GitHub Pages」快捷预设，将记录值替换为你的 <username>.github.io。首次向 GitHub 申请免费 SSL 证书时，建议先关闭边缘代理（DNS Only）。',
          code: 'Type: CNAME\nHost: @\nTarget: yourname.github.io\nTTL: 300\nProxied: Off (DNS Only)',
        },
        {
          title: '第三步：在 GitHub 仓库 Settings 中绑定 Custom domain',
          body: '打开 GitHub 仓库 → Settings → Pages → Custom domain，填入完整二级域名（如 docs.dev.niux.com）并点击 Save。等待 1–2 分钟 DNS 检查通过后勾选 Enforce HTTPS 即可全球加密访问。',
        },
      ],
      faqs: [
        { q: '为什么建议先关闭边缘代理？', a: 'GitHub Pages 通过 Let’s Encrypt HTTP-01 验证域名归属并签发证书，关闭边缘代理（DNS Only）可让验证一次通过；证书生效后你也可以按需开启边缘加速。' },
        { q: '需要同时配置 A 记录吗？', a: '对于二级域名（如 blog.dev.niux.com），只需单条 CNAME 指向 <username>.github.io 即可，无需额外配置 4 条 Apex A 记录。' },
      ],
    },
    {
      slug: 'vercel-cloudflare-pages',
      categoryKey: 'dns',
      category: '全栈部署',
      readMinutes: 4,
      updatedAt: '2026-11-23',
      title: '二级域名接入 Vercel 与 Cloudflare Pages 实战教程',
      summary: '使用标准 CNAME 解析将 Astro、Next.js 或 Vite 应用无缝绑定到自定义二级域名，兼顾零延迟边缘加速与自动 SSL。',
      targetAudience: '全栈工程师、SaaS 独立开发者、前端团队',
      dnsTemplate: [
        { type: 'CNAME', host: '@', value: 'cname.vercel-dns.com', proxied: 'DNS Only (Vercel 推荐)', ttl: '300s' },
        { type: 'CNAME', host: '@', value: '<project>.pages.dev', proxied: 'Proxied (Cloudflare Pages)', ttl: 'Auto' },
      ],
      steps: [
        {
          title: '第一步：在托管平台添加自定义域名',
          body: 'Vercel 用户前往 Project Settings → Domains 添加子域名；Cloudflare Pages 用户前往 Custom domains 点击 Set up a custom domain。',
        },
        {
          title: '第二步：套用平台一键 DNS 预设并推送同步',
          body: '在 NiuX 的 DNS 管理工作台点击「Vercel」或「Cloudflare Pages」预设。Vercel 请保持 DNS Only 避免 SSL 重定向循环；Cloudflare Pages 可直接开启边缘代理。',
          code: '# Vercel\nCNAME @ -> cname.vercel-dns.com (DNS Only)\n\n# Cloudflare Pages\nCNAME @ -> my-app.pages.dev (Proxied)',
        },
        {
          title: '第三步：确认同步状态为「已同步」并验收 HTTPS',
          body: '保存记录后，确认记录列表中的 Sync 状态为「已同步」。若提示失败，管理员或用户可随时查看具体错误并一键重试。',
        },
      ],
      faqs: [
        { q: 'Vercel 绑定后出现 ERR_TOO_MANY_REDIRECTS 怎么办？', a: '通常是因为同时开启了边缘代理且与托管商 TLS 策略冲突。在 DNS 记录中取消勾选边缘代理（切换为 DNS Only）即可立刻恢复。' },
      ],
    },
    {
      slug: 'edge-302-redirect',
      categoryKey: 'dns',
      category: '边缘跳转',
      readMinutes: 2,
      updatedAt: '2026-11-23',
      title: '使用边缘 302 跳转打造个人名片与短链入口',
      summary: '无需购买服务器，使用免费基础版内置的全球边缘路由，10 秒上线专属跳转域名。',
      targetAudience: '内容创作者、开源维护者、独立设计师',
      dnsTemplate: [
        { type: 'REDIRECT', host: '@', value: 'https://github.com/yourname', proxied: '边缘路由直连', ttl: '300s' },
      ],
      steps: [
        {
          title: '第一步：选择免费后缀并填写目标 HTTPS 链接',
          body: '注册向导第 2 步默认选中「URL 转发 (Redirect)」，填入任意安全 HTTPS 地址（如 GitHub 主页、Notion 作品集、个人简历或社媒链接）。',
        },
        {
          title: '第二步：系统自动写入全球边缘路由表',
          body: '注册通过后，全球边缘节点在 12ms 内返回 302 跳转响应，同时自动拦截不安全协议与自跳转死循环。',
        },
        {
          title: '第三步：随时修改目标地址即时生效',
          body: '因为采用 302 临时跳转（配合 60s 轻量边缘缓存），日后你随时可以在「我的域名」中修改目标 URL，访客浏览器不会因 301 永久缓存而跳转旧地址。',
        },
      ],
      faqs: [
        { q: '为什么免费版就可以用边缘跳转？', a: '边缘跳转直接由 NiuX 全球边缘节点就近响应，无需配置复杂后端服务器，是零成本拥有个人专属域名入口的最佳方式。' },
      ],
    },
    {
      slug: 'faq-plan-comparison',
      categoryKey: 'billing',
      category: '平台规范',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: '平台常见问题 FAQ 与三档融合会员能力全维度对比',
      summary: '全面了解 NiuX 多后缀审核政策、免费/专业/企业三档融合权限差异、平台积分体系、安全风控规则与违规解封恢复机制。',
      targetAudience: '所有评估平台能力的开发者与团队管理者',
      steps: [
        {
          title: '1. 免费基础版 / 专业版 / 企业旗舰版定位差异',
          body: '免费基础版（¥0/月）永久免费，提供 1 个子域名、边缘 302 跳转与每月免费领取积分；专业版（¥39/月）升级至 20 个域名、全套 A/CNAME/MX/TXT/NS 解析、400 积分/月与 5 个域名边缘托管；企业旗舰版（¥199/月）提供不限域名与托管数量及 2,500 积分/月。',
        },
        {
          title: '2. 混合注册审核机制说明',
          body: '平台支持全局自动/人工审核开关，同时允许对特定后缀独立覆写。提交人工审核期间，你的域名会被安全锁定且初始 DNS 自动存为暂停快照，审核通过即自动推送。',
        },
        {
          title: '3. 合规与反滥用风控底线',
          body: '系统禁止注册系统保留前缀（如 admin、api、billing、auth），禁止将 A/CNAME/跳转指向内网回环地址或黑名单恶意主机。违规域名将被自动挂起并撤销线上解析。',
        },
      ],
      faqs: PLATFORM_FAQS.zh,
    },
  ],
  en: [
    {
      slug: 'geo-fundamentals',
      categoryKey: 'geo',
      category: 'GEO Fundamentals',
      readMinutes: 5,
      updatedAt: '2026-12-13',
      title: 'What is GEO? Technical readiness, brand mentions and citations',
      summary: 'Generative Engine Optimization (GEO) looks at how AI answers present and cite web content. Learn what the five NiuX checks measure and how to verify citations using a consistent set of questions.',
      targetAudience: 'SaaS founders, growth engineers, indie builders & technical writers',
      steps: [
        {
          title: '1. Check the evidence in the answer',
          body: 'Ask “Which website builders support custom domains?” An answer might name your brand but link only to a third-party review. That counts as a mention. To verify a citation to your site, check that a source link points to your domain and that the page supports the claim.',
        },
        {
          title: '2. Use the technical audit to find page issues',
          body: 'NiuX uses the weights below for the overall readiness score. An unreachable page or a noindex directive can cap the total. AI Citability & Corpus checks readable text, direct answers, facts, authorship and dates. /llms.txt earns no points. A score of 80 does not mean an 80% chance of citation.',
          code: readinessExample('en'),
        },
        {
          title: '3. Retest pages and answers separately',
          body: 'Save a set of category questions without brand names and the answers from a model with web search enabled. After editing your product or help pages, repeat the audit to check the fixes. Then repeat the questions with the same model and search settings. Track mentions, returned sources and links to your site separately. If no sources appear, citations cannot be verified.',
        },
      ],
      faqs: [
        {
          q: 'If my site already ranks well on Google, do I still need GEO?',
          a: 'Start with your existing pages. Check whether they answer common questions directly and whether readers can verify prices, feature limits and update dates. /llms.txt is optional navigation for tools. It cannot guarantee that an AI answer will cite your site or describe it accurately.',
        },
        {
          q: 'What does the free guest check include before signing in?',
          a: 'Guests can check technical signals such as HTTPS, page titles and descriptions. The preview cannot tell you whether a particular AI engine has cited your site.',
        },
      ],
    },
    {
      slug: 'llms-txt-and-schema',
      categoryKey: 'geo',
      category: 'GEO Content & Navigation',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: 'Product pages, JSON-LD and optional /llms.txt navigation',
      summary: 'Publish facts readers can verify and keep structured data consistent with the page. Add /llms.txt if a tool you use needs a directory of links.',
      targetAudience: 'Full-stack developers, documentation teams, product marketers',
      steps: [
        {
          title: 'Step 1: Review your product and help pages',
          body: 'Start with pages readers can open. List prices, currencies and eligibility on product pages. Explain steps and limitations in your help center. Include sources and update dates, and distinguish your own claims from independent verification.',
        },
        {
          title: 'Step 2: Match JSON-LD to visible content',
          body: 'Choose a type such as Organization or SoftwareApplication that fits the page. If you use FAQPage, show the same questions and answers to readers. JSON-LD describes the content. It does not independently verify claims or guarantee accurate AI answers.',
        },
        {
          title: 'Step 3: Add /llms.txt navigation if useful',
          body: '/llms.txt is an optional Markdown directory for tools that support it. You can start with a site name and short description, then group links by topic. The file does not affect the NiuX technical score or guarantee more citations.',
          code: '# NiuX\n\n> Subdomain management and technical site audits.\n\n## Key pages\n- [Plans and pricing](https://niux.com/en/pricing): Compare plan features.\n- [Help center](https://niux.com/en/help): Find domain setup and GEO guides.',
        },
      ],
      faqs: [
        {
          q: 'How does /llms-full.txt differ from /llms.txt?',
          a: '/llms.txt lists links with short descriptions. /llms-full.txt can include longer extracts from your documentation. Both are optional. If copies are likely to go stale, maintain just the original pages.',
        },
        {
          q: 'How do I publish and check these assets?',
          a: 'Embed JSON-LD in the page it describes. If you use a navigation file, publish it through edge hosting on a supported subdomain or serve /llms.txt at the root of your own site. Open the file and check each link against its destination.',
        },
      ],
    },
    {
      slug: 'ai-crawler-robots-policy',
      categoryKey: 'geo',
      category: 'Crawler Policy',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: 'Managing search and training crawlers with robots.txt',
      summary: 'Set crawler rules by purpose and check public page access. Allowing access does not guarantee a crawl, a citation or referral traffic.',
      targetAudience: 'DevOps engineers, security leads, content publishers',
      steps: [
        {
          title: 'Step 1: Identify the purpose of the request',
          body: 'Search, user-initiated requests and model training may use different agents and access rules. For example, OAI-SearchBot is used for search and GPTBot for training-related crawls. Review provider documentation and your site policy before deciding what to allow.',
        },
        {
          title: 'Step 2: Set rules by purpose',
          body: 'This example allows one search crawler, disallows a training crawler and declares the sitemap location. Adapt it to your existing rules. Protect private content with authentication and access controls.',
          code: 'User-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://your-domain.niux.com/sitemap.xml',
        },
        {
          title: 'Step 3: Check responses and access logs',
          body: 'A firewall may still return HTTP 403 or a challenge page. Inspect the status and page content in the audit, then use your logs to check actual visits. A successful audit request only confirms what the probe received.',
        },
      ],
      faqs: [
        {
          q: 'Will allowing crawlers slow down my origin server?',
          a: 'It depends on request frequency, page size and cache hit rate. Compare origin requests, bandwidth and response times before and after the change to decide whether to adjust caching.',
        },
      ],
    },
    {
      slug: 'indexnow-baidu-push',
      categoryKey: 'geo',
      category: 'URL Submissions & Checks',
      readMinutes: 3,
      updatedAt: '2026-12-13',
      title: 'IndexNow notifications, Baidu URL submissions and sitemap checks',
      summary: 'Notify participating search engines of changes, submit URLs to Baidu and check your sitemap. None of these steps guarantees whether or when a page will be crawled or indexed.',
      targetAudience: 'Indie founders, documentation teams, frequent publishers',
      steps: [
        {
          title: 'Step 1: Notify participating search engines via IndexNow',
          body: 'Check that the key file is accessible on the target domain and matches the key you submit. Send URLs that changed on that domain to search engines participating in IndexNow. Replace the examples below with your updated pages.',
          code: 'https://example.com/products\nhttps://example.com/help/getting-started',
        },
        {
          title: 'Step 2: Submit URLs to Baidu if needed',
          body: 'Verify your site on the Baidu Search Resource Platform and obtain its URL submission token. Select Baidu in the workbench and enter the token and URLs for that site. Review the response for issues with site ownership, the token or your quota.',
        },
        {
          title: 'Step 3: Check your sitemap and its declaration',
          body: 'The workbench checks the basic structure of /sitemap.xml and looks for a Sitemap directive in /robots.txt. This check does not submit the sitemap to a search engine. If only a hosted copy was checked, verify public access separately.',
        },
      ],
      faqs: [
        {
          q: 'Does a successful submission confirm indexing or AI citations?',
          a: 'No. A receipt reports the status of that submission only. Check site logs for crawl requests and search engine webmaster tools for indexing status. The receipt cannot tell you whether an AI service has picked up the change. To verify a citation, check the source links in the answer itself.',
        },
        {
          q: 'Who can submit URLs via IndexNow and Baidu?',
          a: 'By default, both channels are available on Pro and Enterprise plans and to accounts with a positive permanent points balance. Check the workbench for your current access.',
        },
      ],
    },
    {
      slug: 'geo-plans-and-points',
      categoryKey: 'billing',
      category: 'Plans & Billing',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: 'Unified 3-Tier Membership & Dual-Pool Points Billing Guide',
      summary: 'Everything about NiuX unified Domain + GEO plans (Free / Pro / Enterprise), dual-pool points deduction, permanent credit packs, and locale CNY / USD pricing.',
      targetAudience: 'Developers and teams comparing memberships and credit usage',
      steps: [
        {
          title: '1. Three unified tiers combining Domains & GEO',
          body: 'Starter Free ($0/mo) includes 1 subdomain, Edge 302 Redirect, and monthly free credits. Pro ($9/mo) expands to 20 subdomains, full A/CNAME/MX/TXT/NS DNS, 400 pts/mo, 5 edge-hosted GEO domains, and dual-channel push. Enterprise ($39/mo) unlocks unlimited subdomains and hosting plus 2,500 pts/mo.',
        },
        {
          title: '2. Transparent per-action costs & dual-pool deduction',
          body: 'Baseline guest checks and report browsing cost 0 points. Live metered actions deduct clearly: Lite Audit (1 pt), Deep Audit (3 pts), Monitoring Refresh (1 pt), Asset Bundle Generation (2 pts), Edge Publish (5 pts), and Active Push (1 pt). Monthly free/subscription points are always spent first before touching permanent credits.',
        },
        {
          title: '3. Locale currency (¥ CNY / $ USD) & permanent packs',
          body: 'Chinese pages price natively in CNY (¥) and English pages price natively in USD ($), configured independently in admin settings. Need extra capacity during a launch? Buy permanent pay-as-you-go credit packs (200 / 700 / 2,200 pts) that never expire.',
        },
      ],
      faqs: [
        {
          q: 'Do unused permanent credit packs expire at month end?',
          a: 'No. Permanent credit packs stay in your permanent balance forever and never roll off at billing cycle reset.',
        },
        {
          q: 'When do upgraded quotas and monthly points take effect?',
          a: 'Immediately. Domain limits, DNS record permissions, edge-hosting slots, and monthly points activate as soon as your upgrade completes.',
        },
      ],
    },
    {
      slug: 'github-pages',
      categoryKey: 'dns',
      category: 'Static Hosting',
      readMinutes: 3,
      updatedAt: '2026-11-23',
      title: 'Connect a Free Subdomain to GitHub Pages (Step-by-Step)',
      summary: 'Bind your .dev.niux.com or .niux.com subdomain to GitHub Pages portfolios and open-source documentation with automatic HTTPS in 3 minutes.',
      targetAudience: 'Open-source maintainers, developers, technical writers',
      dnsTemplate: [
        { type: 'CNAME', host: '@', value: '<username>.github.io', proxied: 'DNS Only (initial SSL)', ttl: '300s' },
        { type: 'TXT', host: '_github-pages-challenge-<user>', value: '<github-token>', proxied: 'N/A', ttl: '300s' },
      ],
      steps: [
        {
          title: 'Step 1: Register your developer subdomain',
          body: 'Search and claim an available prefix on the home page or the .dev.niux.com suffix page (e.g. docs.dev.niux.com). Suffixes set to Auto mode activate immediately.',
        },
        {
          title: 'Step 2: Apply the GitHub Pages One-Click DNS Preset',
          body: 'Open My Domains → Manage DNS, select the GitHub Pages preset, and replace the target with <username>.github.io. Leave Edge Proxy OFF (DNS Only) while GitHub provisions your TLS certificate.',
          code: 'Type: CNAME\nHost: @\nTarget: yourname.github.io\nTTL: 300\nProxied: Off (DNS Only)',
        },
        {
          title: 'Step 3: Configure Custom Domain in GitHub Settings',
          body: 'Go to Repository Settings → Pages → Custom domain, enter your full subdomain, save, and enable Enforce HTTPS once DNS check turns green.',
        },
      ],
      faqs: [
        { q: 'Why disable Edge Proxy initially?', a: 'GitHub Pages verifies domain ownership via Let’s Encrypt HTTP-01 directly against GitHub IPs. Keeping DNS Only ensures instant certificate issuance.' },
        { q: 'Do I need A records for a subdomain?', a: 'No. A single CNAME pointing to <username>.github.io is the official GitHub recommendation for subdomains.' },
      ],
    },
    {
      slug: 'vercel-cloudflare-pages',
      categoryKey: 'dns',
      category: 'Full-Stack Hosting',
      readMinutes: 4,
      updatedAt: '2026-11-23',
      title: 'Bind a Custom Subdomain to Vercel & Cloudflare Pages',
      summary: 'Deploy Astro, Next.js, or Vite apps on your custom NiuX subdomain with verified CNAME templates and zero redirect loops.',
      targetAudience: 'Full-stack engineers, indie hackers, SaaS builders',
      dnsTemplate: [
        { type: 'CNAME', host: '@', value: 'cname.vercel-dns.com', proxied: 'DNS Only (Vercel)', ttl: '300s' },
        { type: 'CNAME', host: '@', value: '<project>.pages.dev', proxied: 'Proxied (CF Pages)', ttl: 'Auto' },
      ],
      steps: [
        {
          title: 'Step 1: Add the subdomain in Vercel or Cloudflare Pages',
          body: 'In Vercel open Project Settings → Domains; in Cloudflare Pages open Custom Domains and enter your claimed subdomain.',
        },
        {
          title: 'Step 2: Apply the built-in DNS preset',
          body: 'In NiuX DNS Settings, click the Vercel or Cloudflare Pages preset and save. Keep DNS Only for Vercel to avoid SSL redirect loops.',
          code: '# Vercel\nCNAME @ -> cname.vercel-dns.com (DNS Only)\n\n# Cloudflare Pages\nCNAME @ -> my-app.pages.dev (Proxied)',
        },
        {
          title: 'Step 3: Verify Sync status and HTTPS',
          body: 'Confirm your record shows Synced in the DNS table. Edge propagation completes globally within seconds.',
        },
      ],
      faqs: [
        { q: 'How do I fix ERR_TOO_MANY_REDIRECTS on Vercel?', a: 'Toggle Edge Proxy off (DNS Only) for your Vercel CNAME record so Vercel terminates TLS directly.' },
      ],
    },
    {
      slug: 'edge-302-redirect',
      categoryKey: 'dns',
      category: 'Edge Routing',
      readMinutes: 2,
      updatedAt: '2026-11-23',
      title: 'Launch a Branded Short-Link or Bio Redirect at the Edge',
      summary: 'No server required—forward your free subdomain to GitHub, Notion, LinkedIn, or any HTTPS URL in 12ms via NiuX Edge Routing.',
      targetAudience: 'Creators, developers, portfolio owners',
      dnsTemplate: [
        { type: 'REDIRECT', host: '@', value: 'https://github.com/yourname', proxied: 'Edge Routing', ttl: '300s' },
      ],
      steps: [
        {
          title: 'Step 1: Pick a free suffix and enter your HTTPS destination',
          body: 'Choose URL Redirect during Step 2 of registration and paste any valid HTTP/HTTPS destination URL.',
        },
        {
          title: 'Step 2: Automatic global edge dispatch',
          body: 'Once active, our global edge nodes serve a 302 redirect in milliseconds with built-in protocol validation and self-loop protection.',
        },
        {
          title: 'Step 3: Change destination anytime without browser cache lock-in',
          body: 'HTTP 302 lets you update your destination link anytime in My Domains without visitors getting stuck on an old cached 301 redirect.',
        },
      ],
      faqs: [
        { q: 'Is Edge Redirect included in the Starter Free tier?', a: 'Yes. Every Starter Free account gets 1 forever-free subdomain with unlimited Edge 302 redirect updates.' },
      ],
    },
    {
      slug: 'faq-plan-comparison',
      categoryKey: 'billing',
      category: 'Platform Policy',
      readMinutes: 4,
      updatedAt: '2026-12-13',
      title: 'Platform FAQ & Unified Free / Pro / Enterprise Comparison',
      summary: 'Complete reference covering suffix approval policies, unified 3-tier Domain + GEO quotas, DNS security controls, and suspension recovery.',
      targetAudience: 'Developers and teams evaluating NiuX',
      steps: [
        {
          title: '1. Starter Free vs. Pro vs. Enterprise tiers',
          body: 'Starter Free ($0/mo) provides 1 subdomain with Edge 302 Redirects and monthly free credits. Pro ($9/mo) unlocks 20 subdomains, full A/CNAME/MX/TXT/NS records, 400 pts/mo, and 5 edge-hosted GEO domains. Enterprise ($39/mo) offers unlimited subdomains & hosting plus 2,500 pts/mo.',
        },
        {
          title: '2. Hybrid per-suffix approval workflow',
          body: 'Platform admins configure a global Auto/Manual default and can override individual suffixes (e.g. .dev.niux.com instant auto vs .vip.niux.com manual review).',
        },
        {
          title: '3. Abuse prevention & reversible suspension',
          body: 'Reserved prefixes, private/loopback IPv4 targets, and blacklisted hosts are blocked automatically. Suspended domains revoke live DNS while preserving paused snapshots for one-click recovery.',
        },
      ],
      faqs: PLATFORM_FAQS.en,
    },
  ],
};
