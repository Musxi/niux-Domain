import type { Language } from '../types';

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
      a: 'NIUX 采用三档融合会员制：免费基础版（¥0/月）含 1 个永久二级域名、边缘 302 跳转、GEO 免费基础体检及每月免费领取积分；专业版（¥39/月）升级至 20 个二级域名、全套 A/CNAME/MX/TXT/NS 解析、400 GEO 积分/月、5 个域名站内边缘托管及 IndexNow + 百度双通道推送；企业旗舰版（¥199/月）提供不限域名与托管配额、2,500 GEO 积分/月及专属优先支持。',
    },
    {
      q: '什么是 GEO（生成式引擎优化），它和传统 SEO 有什么区别？',
      a: '传统 SEO 聚焦网页关键词与外链在搜索列表中的点击排名；GEO（Generative Engine Optimization）则优化网站对 ChatGPT、Perplexity、Google AI Overviews、DeepSeek、豆包、Kimi 等国内外 AI 引擎的可抓取性、实体结构（JSON-LD）与权威语料（/llms.txt），直接提升品牌在 AI 回答中的引用率与推荐顺位。',
    },
    {
      q: 'GEO 积分的双池扣减机制是如何计算的？永久加油包会过期吗？',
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
      a: '在「GEO 优化工作台」生成标准化的 /llms.txt、/llms-full.txt、AI 友好型 /robots.txt 与 IndexNow 密钥文件后，对于平台内的子域名可一键发布至边缘托管节点，AI 爬虫访问对应路径时即由边缘节点毫秒级直出，无需改动源站代码。',
    },
  ],
  en: [
    {
      q: 'What is included in the unified Starter Free, Pro, and Enterprise plans?',
      a: 'NIUX combines Domain DNS and GEO optimization into 3 plans: Starter Free ($0/mo) includes 1 free subdomain, Edge 302 Redirect, free baseline GEO checks, and monthly free credits; Pro ($9/mo) unlocks 20 subdomains, full A/CNAME/MX/TXT/NS DNS, 400 GEO pts/mo, 5 edge-hosted GEO domains, and IndexNow + Baidu push; Enterprise ($39/mo) provides unlimited domains and hosting, 2,500 GEO pts/mo, and priority SLA.',
    },
    {
      q: 'What is GEO (Generative Engine Optimization) vs traditional SEO?',
      a: 'Traditional SEO optimizes ranked blue links; GEO optimizes machine readability, entity markup (JSON-LD), crawler accessibility, and clean corpora (/llms.txt) so global and China AI engines—including ChatGPT, Perplexity, Google AI Overviews, DeepSeek, Doubao, and Kimi—accurately cite and recommend your site.',
    },
    {
      q: 'How do dual-pool GEO points work, and do credit packs expire?',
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
      a: 'After generating /llms.txt, /llms-full.txt, AI crawler robots.txt, and IndexNow verification keys in the GEO Workbench, click Publish to Edge to serve them directly from edge nodes on your platform subdomain without modifying origin code.',
    },
  ],
};

export const GUIDES_DATA: Record<Language, GuideArticle[]> = {
  zh: [
    {
      slug: 'geo-fundamentals',
      categoryKey: 'geo',
      category: 'GEO 核心概念',
      readMinutes: 5,
      updatedAt: '2026-11-27',
      title: '什么是 GEO？国内外 10 大 AI 引擎收录原理与提排逻辑',
      summary: '系统拆解生成式引擎优化（GEO）与传统 SEO 的底层差异，解析 ChatGPT、Perplexity、DeepSeek、豆包、Kimi、元宝等 10 大引擎的抓取与引用偏好。',
      targetAudience: 'SaaS 创始人、内容增长团队、独立开发者与技术博主',
      steps: [
        {
          title: '一、从“搜索点击”到“AI 直接引用”的流量迁移',
          body: '传统搜索引擎返回 10 条蓝链，依赖标题党与外链权重争抢点击；而生成式引擎（AI Search / RAG）会先通过检索爬虫实时抓取网页，再由大模型抽取结构化事实、实体属性与权威数据拼装答案。如果你的站点只写了营销口号或被 robots 误拦截，就彻底失去被 AI 推荐的机会。',
        },
        {
          title: '二、NIUX 10 大 AI 引擎联合覆盖矩阵',
          body: '平台 GEO 诊断引擎按海外与国内两大生态分别建模：海外覆盖 ChatGPT Search（OAI-SearchBot）、Perplexity（PerplexityBot）、Google AI Overviews（Googlebot）、Claude（Claude-SearchBot）、Bing Copilot（Bingbot）；国内覆盖 DeepSeek、豆包（Bytespider）、Kimi（Moonshot）、腾讯元宝（搜狗/微信生态）与百度文心/千帆（Baiduspider）。',
          code: '# GEO 五维体检权重模型（满分 100）\n1. AI 爬虫可达性 (Crawlability)   : 25%\n2. 结构化实体 Schema (JSON-LD)    : 20%\n3. 权威语料规范 (/llms.txt)       : 20%\n4. 答案友好内容结构 (FAQ/数据引用) : 20%\n5. 技术速度与主动推送 (IndexNow)  : 15%',
        },
        {
          title: '三、三步工程化提排闭环',
          body: '第一步：在 GEO 营销页免费体验基础检测，或登录「GEO 优化工作台」执行深度实时诊断，定位缺失信号；第二步：一键生成标准 /llms.txt、JSON-LD 与分级放行 robots.txt，并边缘托管生效；第三步：通过 IndexNow 与百度站长主动推送新页面，并定期复测追踪 AI 引擎引用分走势。',
        },
      ],
      faqs: [
        {
          q: '做好传统 SEO 之后，还需要专门做 GEO 吗？',
          a: '需要。传统 SEO 的页面常包含大量导航噪声、营销修辞和客户端 JS 渲染内容，大模型解析成本高且容易产生幻觉；补充 /llms.txt 索引、精准 FAQPage/SoftwareApplication Schema 与面向 AI 检索爬虫的精细放行，能显著提升 AI 回答的引用准确度。',
        },
        {
          q: '未登录访客在公开 GEO 页可以检测什么？',
          a: '未登录访客可零门槛体验基础静态信号检测（HTTPS、标题/描述规范、基础可达性与 10 大引擎全景结构预览）；深度实时抓取、资产包一键生成、边缘托管与主动推送需登录后在用户工作台执行。',
        },
      ],
    },
    {
      slug: 'llms-txt-and-schema',
      categoryKey: 'geo',
      category: 'GEO 语料规范',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: 'llms.txt 语料规范、JSON-LD 实体与站内边缘托管实战',
      summary: '掌握 llmstxt.org 官方标准格式、Organization / FAQPage JSON-LD 结构化标记写法，以及如何借助 NIUX 边缘托管零代码上线。',
      targetAudience: '全栈开发者、文档站维护者、品牌官网运营',
      steps: [
        {
          title: '第一步：编写符合 llmstxt.org 规范的 /llms.txt',
          body: '/llms.txt 是放置在网站根目录的纯 Markdown 摘要索引文件，帮助大模型用最少 Token 理解你的站点定位、核心页面、定价体系与文档入口。首行必须使用一级标题（# 品牌名），紧跟引用块（> 一句话事实定位），再按二级标题分组列出权威链接。',
          code: '# NIUX — Multi-Suffix Subdomain & GEO Platform\n\n> Edge-native free subdomain registry, global DNS presets, and 10-engine GEO optimization studio.\n\n## Core Pages\n- [Pricing Plans](https://niux.com/pricing): Unified Free, Pro, and Enterprise memberships.\n- [GEO Studio](https://niux.com/geo-studio): AI citation audit and /llms.txt generator.\n- [Help Center](https://niux.com/help): DNS presets and GEO engineering documentation.',
        },
        {
          title: '第二步：补充结构化 JSON-LD 实体与 FAQPage 标记',
          body: '在页面 <head> 中声明 SoftwareApplication、Organization 与 FAQPage JSON-LD，可以让 Google AI Overviews、Bing Copilot 与百度文心直接抽取品牌名称、价格区间、币种与标准问答，降低大模型错引率。',
        },
        {
          title: '第三步：在 GEO 工作台一键生成并发布至边缘托管',
          body: '登录控制台进入「GEO 优化工作台 → 资产生成与托管」，填写站点简介与核心链接即可自动合成 /llms.txt、/llms-full.txt、/robots.txt、Schema JSON-LD 与 /sitemap.xml。对于平台内注册的子域名，点击「一键发布至边缘托管」即可无需改代码毫秒级生效。',
        },
      ],
      faqs: [
        {
          q: '/llms.txt 和 /llms-full.txt 有什么区别？',
          a: '/llms.txt 是精简目录索引（通常 1–4 KB），适合 AI 爬虫快速路由；/llms-full.txt 则汇总了核心套餐参数、FAQ 全文与完整文档摘要，适合支持长上下文的 AI 引擎一次性吞吐权威语料。',
        },
        {
          q: '非平台托管的外部域名如何使用生成的资产包？',
          a: '你可以直接一键复制或下载整套资产文件，将其部署到你的源站 public/ 根目录（如 Next.js/Astro/Vercel 的 public/ 目录），随后回到工作台点击「复测验收」即可确认上线。',
        },
      ],
    },
    {
      slug: 'ai-crawler-robots-policy',
      categoryKey: 'geo',
      category: '爬虫策略',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: '国内外 AI 爬虫 robots.txt 精细放行策略：区分检索与训练',
      summary: '学会区分“实时搜索引用爬虫”与“底层模型训练爬虫”，在获得 ChatGPT、Perplexity、百度、豆包引流的同时保护核心原创语料。',
      targetAudience: '技术负责人、安全运维、内容型网站站长',
      steps: [
        {
          title: '第一步：理解检索爬虫（Search）与训练爬虫（Training）的差异',
          body: '现代 AI 厂商通常拆分两类 User-Agent：例如 OpenAI 使用 OAI-SearchBot 做实时联网检索并带回外链流量，而 GPTBot 主要用于基础模型预训练。全盘 Disallow: / 会导致站点在 AI 搜索中完全隐身；合理做法是放行搜索爬虫，再按版权策略决定是否限制纯训练爬虫。',
        },
        {
          title: '第二步：配置国内外主流 AI 爬虫分级规则',
          body: '在 NIUX GEO 工作台的「AI 爬虫策略面板」中，你可以逐一勾选放行或拦截国内外主流 Bot，系统会自动生成语法合规的 robots.txt 并附带 Sitemap 声明。',
          code: '# 放行实时搜索与 AI 引用爬虫\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /\n\nUser-agent: Baiduspider\nAllow: /\n\nUser-agent: Bytespider\nAllow: /\n\n# 按需限制纯预训练抓取（可选）\nUser-agent: GPTBot\nDisallow: /private/\n\nSitemap: https://your-domain.niux.com/sitemap.xml',
        },
        {
          title: '第三步：避免 WAF 与安全盾误伤合法 AI 爬虫',
          body: '部分站点虽然在 robots.txt 中写了 Allow: /，但边缘防火墙对无 Cookie 或高频 Headless 抓取返回 403/JS 挑战。建议在发布后使用 NIUX GEO 深度诊断验证目标路径对爬虫的真实 HTTP 200 返回状态。',
        },
      ],
      faqs: [
        {
          q: '放行 Bytespider 和 Baiduspider 会拖慢源站吗？',
          a: '平台边缘节点会自动缓存静态页面、/llms.txt 与 /sitemap.xml，绝大部分爬虫请求直接在边缘命中返回，几乎不会增加源站带宽压力。',
        },
      ],
    },
    {
      slug: 'indexnow-baidu-push',
      categoryKey: 'geo',
      category: '主动推送',
      readMinutes: 3,
      updatedAt: '2026-11-27',
      title: 'IndexNow 与百度站长双通道主动推送加速收录指南',
      summary: '新站上线或文章更新不再被动苦等爬虫发现：打通 Bing / Yandex / ChatGPT 搜索底层的 IndexNow 协议与国内百度站长 API。',
      targetAudience: '独立站站长、内容团队、高频更新产品官网',
      steps: [
        {
          title: '第一步：配置 IndexNow 密钥并推送海外检索生态',
          body: 'Bing、Yandex 与多个海外搜索引擎共享 IndexNow 协议，而 ChatGPT Search 与 Copilot 深度依赖 Bing 索引库。在工作台开启边缘托管后，系统自动生成并托管 /{indexNowKey}.txt 校验文件，你只需填入更新 URL 即可一键通知多引擎秒级抓取。',
          code: 'POST https://api.indexnow.org/indexnow\n{\n  "host": "app.dev.niux.com",\n  "key": "your-32-char-indexnow-key",\n  "urlList": [\n    "https://app.dev.niux.com/",\n    "https://app.dev.niux.com/llms.txt"\n  ]\n}',
        },
        {
          title: '第二步：配置百度搜索资源平台 Token 推送国内生态',
          body: '在百度搜索资源平台完成站点验证并获取普通收录推送 Token 后，在 GEO 工作台的「主动推送」面板填入 Token 与待收录 URL 列表，系统将通过服务端代理安全调用百度推送接口并记录每日配额与回执。',
        },
        {
          title: '第三步：核对推送回执与历史日志',
          body: '每次推送均会记录通道类型、URL 数量、HTTP 状态码与响应明细，便于定位 Token 失效或域名未验证等常见问题。专业版及以上会员全面开放双通道推送能力。',
        },
      ],
      faqs: [
        {
          q: '免费版可以使用主动推送功能吗？',
          a: '免费基础版开放单域名的基础体检与资产生成体验；IndexNow 与百度站长双通道主动推送属于专业版（Pro）及企业旗舰版（Enterprise）会员专属效率能力。',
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
      summary: '一文读懂 NIUX 融合域名配额、DNS 记录权限、GEO 月度积分、按需永久加油包及中英文双币种定价（¥ CNY / $ USD）机制。',
      targetAudience: '评估套餐升级方案的个人开发者、成长团队与企业采购',
      steps: [
        {
          title: '一、三档融合会员定位（一套会员同时覆盖域名与 GEO）',
          body: '免费基础版（¥0 / $0）：提供 1 个永久二级域名、边缘 302 跳转、GEO 基础体检与每月免费领取积分，适合轻量体验；专业版（¥39/月 / $9/月）：提供 20 个二级域名、全套 A/CNAME/MX/TXT/NS 解析、400 GEO 积分/月、5 个域名站内托管及双通道主动推送；企业旗舰版（¥199/月 / $39/月）：不限域名与托管数量、2,500 GEO 积分/月与专属 SLA 保障。',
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
          q: '升级套餐后，域名配额和 GEO 积分多久生效？',
          a: '立即生效。升级为专业版或企业旗舰版后，您的域名数量上限、全类型 DNS 记录权限、托管域名配额以及当月 GEO 积分会同步入账，可在「积分与订阅」账本中实时核验。',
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
          body: '在 NIUX 的 DNS 管理工作台点击「Vercel」或「Cloudflare Pages」预设。Vercel 请保持 DNS Only 避免 SSL 重定向循环；Cloudflare Pages 可直接开启边缘代理。',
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
        { q: '为什么免费版就可以用边缘跳转？', a: '边缘跳转直接由 NIUX 全球边缘节点就近响应，无需配置复杂后端服务器，是零成本拥有个人专属域名入口的最佳方式。' },
      ],
    },
    {
      slug: 'faq-plan-comparison',
      categoryKey: 'billing',
      category: '平台规范',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: '平台常见问题 FAQ 与三档融合会员能力全维度对比',
      summary: '全面了解 NIUX 多后缀审核政策、免费/专业/企业三档融合权限差异、GEO 积分体系、安全风控规则与违规解封恢复机制。',
      targetAudience: '所有评估平台能力的开发者与团队管理者',
      steps: [
        {
          title: '1. 免费基础版 / 专业版 / 企业旗舰版定位差异',
          body: '免费基础版（¥0/月）永久免费，提供 1 个子域名、边缘 302 跳转与每月免费 GEO 体检积分；专业版（¥39/月）升级至 20 个域名、全套 A/CNAME/MX/TXT/NS 解析、400 GEO 积分/月与 5 个域名边缘托管；企业旗舰版（¥199/月）提供不限域名与托管数量及 2,500 GEO 积分/月。',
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
      updatedAt: '2026-11-27',
      title: 'What Is GEO? How 10 Global & China AI Engines Cite Websites',
      summary: 'Understand how Generative Engine Optimization (GEO) differs from traditional SEO across ChatGPT, Perplexity, Google AI Overviews, DeepSeek, Doubao, and Kimi.',
      targetAudience: 'SaaS founders, growth engineers, indie builders & technical writers',
      steps: [
        {
          title: '1. The shift from blue-link clicks to AI citations',
          body: 'Traditional SEO optimizes ranked web links. Generative engines use retrieval bots (RAG) to fetch clean pages, extract structured facts and entities, and synthesize direct answers. Sites that block AI search bots or lack structured metadata become invisible in AI recommendations.',
        },
        {
          title: '2. NIUX 10-Engine Global + China Coverage',
          body: 'Our GEO audit scores readiness across two ecosystems: Global (ChatGPT Search / OAI-SearchBot, Perplexity, Google AI Overviews, Claude Search, Bing Copilot) and China (DeepSeek, Doubao / Bytespider, Kimi / Moonshot, Tencent Yuanbao, and Baidu ERNIE).',
          code: '# 5-Dimension GEO Readiness Rubric (100 pts)\n1. AI Crawler Accessibility      : 25%\n2. Structured Schema (JSON-LD)   : 20%\n3. Machine Corpus (/llms.txt)    : 20%\n4. Answer-First Content & FAQs   : 20%\n5. Speed & Indexing Push         : 15%',
        },
        {
          title: '3. The 3-step GEO engineering workflow',
          body: 'Start with a free baseline check on the GEO page or run a deep live audit inside the GEO Workbench. Next, generate and edge-host standardized /llms.txt, JSON-LD, and AI robots.txt files. Finally, push fresh URLs via IndexNow and Baidu Webmaster and monitor score trends over time.',
        },
      ],
      faqs: [
        {
          q: 'If my site already ranks well on Google, do I still need GEO?',
          a: 'Yes. Standard SEO pages often ship noisy navigation and client-rendered marketing copy. Adding a concise /llms.txt index, explicit FAQPage/SoftwareApplication Schema, and clean AI search bot rules directly improves citation accuracy.',
        },
        {
          q: 'What does the free guest check include before signing in?',
          a: 'Unauthenticated visitors get a zero-cost baseline inspection (HTTPS, metadata structure, and full 10-engine report preview). Deep live crawls, asset generation, edge hosting, and active push are unlocked after signing in.',
        },
      ],
    },
    {
      slug: 'llms-txt-and-schema',
      categoryKey: 'geo',
      category: 'GEO Corpus',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: 'llms.txt Specification, JSON-LD Schema & Edge Hosting Guide',
      summary: 'Learn the llmstxt.org Markdown standard, high-signal JSON-LD entities, and zero-code one-click edge publishing inside NIUX.',
      targetAudience: 'Full-stack developers, documentation teams, product marketers',
      steps: [
        {
          title: 'Step 1: Structure a compliant /llms.txt root index',
          body: '/llms.txt gives LLMs a token-efficient Markdown map of your product positioning, pricing, and documentation. Begin with an H1 site title, a single blockquote factual summary, and grouped H2 link sections.',
          code: '# NIUX — Multi-Suffix Subdomain & GEO Platform\n\n> Edge-native free subdomain registry, global DNS presets, and 10-engine GEO optimization studio.\n\n## Core Pages\n- [Pricing Plans](https://niux.com/en/pricing): Unified Free, Pro, and Enterprise memberships.\n- [GEO Studio](https://niux.com/en/geo-studio): AI citation audit and /llms.txt generator.\n- [Help Center](https://niux.com/en/help): DNS presets and GEO engineering documentation.',
        },
        {
          title: 'Step 2: Embed Organization, SoftwareApplication & FAQPage JSON-LD',
          body: 'Machine-readable JSON-LD lets Google AI Overviews, Bing Copilot, and Baidu extract canonical pricing, currency, and verified Q&A without hallucination.',
        },
        {
          title: 'Step 3: Generate & publish to the edge with one click',
          body: 'Inside GEO Workbench → Assets & Hosting, generate /llms.txt, /llms-full.txt, /robots.txt, Schema JSON-LD, and /sitemap.xml together. For platform subdomains, click Publish to Edge to serve them instantly without touching your origin repository.',
        },
      ],
      faqs: [
        {
          q: 'How does /llms-full.txt differ from /llms.txt?',
          a: '/llms.txt is a compact routing index (1–4 KB), whereas /llms-full.txt provides an expanded factual corpus containing tier details, FAQs, and documentation summaries for long-context AI retrieval.',
        },
        {
          q: 'Can I use generated GEO assets on an external custom domain?',
          a: 'Yes. Copy or download the entire bundle and drop it into your origin public/ directory, then run a Verification Refresh in the workbench.',
        },
      ],
    },
    {
      slug: 'ai-crawler-robots-policy',
      categoryKey: 'geo',
      category: 'Crawler Policy',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: 'Granular robots.txt Policy for Global & China AI Crawlers',
      summary: 'Separate real-time AI search retrieval bots from foundation-model training crawlers so you win AI referral traffic while keeping control over your content.',
      targetAudience: 'DevOps engineers, security leads, content publishers',
      steps: [
        {
          title: 'Step 1: Distinguish Search Retrieval vs Model Training bots',
          body: 'Major AI providers maintain distinct user-agents: OAI-SearchBot powers real-time ChatGPT citations with outbound links, while GPTBot focuses on pre-training. Blocking all bots blindly removes your site from AI answers.',
        },
        {
          title: 'Step 2: Generate a balanced multi-engine robots.txt',
          body: 'Use the AI Crawler Policy toggles in the GEO Workbench to allow search-citation crawlers while selectively restricting private paths or training-only agents.',
          code: '# Allow real-time AI search & citation bots\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /\n\nUser-agent: Baiduspider\nAllow: /\n\nUser-agent: Bytespider\nAllow: /\n\n# Optional restriction for training-only bots\nUser-agent: GPTBot\nDisallow: /private/\n\nSitemap: https://your-domain.niux.com/sitemap.xml',
        },
        {
          title: 'Step 3: Verify WAF & edge firewall status codes',
          body: 'Even with a permissive robots.txt, strict bot-challenge rules can return HTTP 403 to legitimate crawlers. Run a live GEO Deep Audit to confirm clean HTTP 200 responses.',
        },
      ],
      faqs: [
        {
          q: 'Will allowing AI crawlers overload my origin server?',
          a: 'Edge-hosted /llms.txt, /robots.txt, and static assets are served directly from edge cache with minimal origin hit rate.',
        },
      ],
    },
    {
      slug: 'indexnow-baidu-push',
      categoryKey: 'geo',
      category: 'Indexing Push',
      readMinutes: 3,
      updatedAt: '2026-11-27',
      title: 'Dual-Channel Indexing Push: IndexNow & Baidu Webmaster Setup',
      summary: 'Stop waiting weeks for organic discovery—notify Bing, Yandex, ChatGPT Search (via IndexNow), and Baidu Webmaster immediately after publishing updates.',
      targetAudience: 'Indie founders, documentation teams, frequent publishers',
      steps: [
        {
          title: 'Step 1: Activate IndexNow for global search & AI indexes',
          body: 'IndexNow notifies Bing, Yandex, and partner ecosystems immediately upon content updates. When Edge Hosting is enabled on NIUX, your /{indexNowKey}.txt verification file is served automatically so submissions succeed on the first try.',
          code: 'POST https://api.indexnow.org/indexnow\n{\n  "host": "app.dev.niux.com",\n  "key": "your-32-char-indexnow-key",\n  "urlList": [\n    "https://app.dev.niux.com/",\n    "https://app.dev.niux.com/llms.txt"\n  ]\n}',
        },
        {
          title: 'Step 2: Connect your Baidu Webmaster API Token',
          body: 'Retrieve your submission token from Baidu Search Resource Platform and paste it into the Active Push tab inside the GEO Workbench. Requests are proxied securely from the server with full receipt logging.',
        },
        {
          title: 'Step 3: Audit push receipts and quota usage',
          body: 'Every submission logs channel type, submitted URL count, HTTP status, and response payload so you can confirm rapid indexing. Dual-channel push is unlocked on Pro and Enterprise plans.',
        },
      ],
      faqs: [
        {
          q: 'Which plans include IndexNow and Baidu push?',
          a: 'Both IndexNow and Baidu Webmaster dual-channel push are included in Pro ($9/mo) and Enterprise ($39/mo) plans.',
        },
      ],
    },
    {
      slug: 'geo-plans-and-points',
      categoryKey: 'billing',
      category: 'Plans & Billing',
      readMinutes: 4,
      updatedAt: '2026-11-27',
      title: 'Unified 3-Tier Membership & Dual-Pool GEO Points Billing Guide',
      summary: 'Everything about NIUX unified Domain + GEO plans (Free / Pro / Enterprise), dual-pool points deduction, permanent credit packs, and locale CNY / USD pricing.',
      targetAudience: 'Developers and teams comparing memberships and credit usage',
      steps: [
        {
          title: '1. Three unified tiers combining Domains & GEO',
          body: 'Starter Free ($0/mo) includes 1 subdomain, Edge 302 Redirect, and monthly free GEO credits. Pro ($9/mo) expands to 20 subdomains, full A/CNAME/MX/TXT/NS DNS, 400 GEO pts/mo, 5 edge-hosted GEO domains, and dual-channel push. Enterprise ($39/mo) unlocks unlimited subdomains and hosting plus 2,500 GEO pts/mo.',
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
          q: 'When do upgraded quotas and monthly GEO points take effect?',
          a: 'Immediately. Domain limits, DNS record permissions, edge-hosting slots, and monthly GEO points activate as soon as your upgrade completes.',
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
      summary: 'Deploy Astro, Next.js, or Vite apps on your custom NIUX subdomain with verified CNAME templates and zero redirect loops.',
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
          body: 'In NIUX DNS Settings, click the Vercel or Cloudflare Pages preset and save. Keep DNS Only for Vercel to avoid SSL redirect loops.',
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
      summary: 'No server required—forward your free subdomain to GitHub, Notion, LinkedIn, or any HTTPS URL in 12ms via NIUX Edge Routing.',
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
      updatedAt: '2026-11-27',
      title: 'Platform FAQ & Unified Free / Pro / Enterprise Comparison',
      summary: 'Complete reference covering suffix approval policies, unified 3-tier Domain + GEO quotas, DNS security controls, and suspension recovery.',
      targetAudience: 'Developers and teams evaluating NIUX',
      steps: [
        {
          title: '1. Starter Free vs. Pro vs. Enterprise tiers',
          body: 'Starter Free ($0/mo) provides 1 subdomain with Edge 302 Redirects and monthly free GEO credits. Pro ($9/mo) unlocks 20 subdomains, full A/CNAME/MX/TXT/NS records, 400 GEO pts/mo, and 5 edge-hosted GEO domains. Enterprise ($39/mo) offers unlimited subdomains & hosting plus 2,500 GEO pts/mo.',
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
