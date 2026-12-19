/**
 * V16 首页项目库种子数据。
 *
 * 来源：v16 设计稿 app.js 的 projects{}/intros{}/news[] 与 gh-data.js 的真实快照字段。
 * 用途：D1 尚未初始化（本地 dev / 首次部署）时提供真实、可展示的内容基线；
 * 一旦 D1 有数据（oss_projects / oss_snapshots 或 band_feed_inbox），一律优先读 D1。
 * 这是"先有真实内容、再被采集覆盖"的有序降级，不是伪造运行时数据。
 */

export interface OssLangShare {
  name: string;
  pct: number;
}

export interface OssRelease {
  prerelease?: boolean;
  tag: string;
  date: string;
}

export interface OssSnapshot {
  stars: number;
  forks: number;
  issues: number;
  license: string;
  language: string;
  langs: OssLangShare[];
  weeks: number[];
  commits: number;
  activeWeeks: number;
  peak: number;
  release: OssRelease | null;
  updated: string;
}

export type OssCategory = 'cloud' | 'selfhost' | 'ai' | 'dev' | 'other';

export interface OssProject {
  slug: string;
  category?: OssCategory;
  name: string;
  desc: string;
  headline: string;
  lead: string;
  view: string;
  tags: string[];
  env: string[];
  repo: string;
  repoUrl: string;
  docsUrl?: string;
  action: string;
  needs: string;
  cloud?: boolean;
  tryUrl?: string;
  modelUrl?: string;
  art?: string;
  gallery?: string[];
  order: number;
  snapshot: OssSnapshot;
}

export type OssNewsLocale = 'zh' | 'en';

export interface OssNewsCitation {
  label: string;
  url: string;
}

export interface OssNewsItem {
  kind?: 'feed' | 'release';
  translatedFrom?: OssNewsLocale;
  id: string;
  locale: OssNewsLocale;
  topic: 'feature' | 'updates' | 'ai' | 'community';
  date: string;
  source: string;
  title: string;
  url: string;
  relatedSlug?: string;
  tags: string[];
  brief: string;
  body?: string;
  note: string;
  opinion: string;
  citations?: OssNewsCitation[];
  editorial?: boolean;
  headline?: boolean;
  badge?: string;
}

const langs = (...pairs: [string, number][]): OssLangShare[] =>
  pairs.map(([name, pct]) => ({ name, pct }));

/** 快照日期：设计稿标注 2026.12.14，作为种子基线。 */
export const OSS_SEED_SNAPSHOT_DATE = '2026-12-14';

export const OSS_PROJECT_SEED: OssProject[] = [
  {
    slug: 'chat', category: 'cloud', name: 'LLM Chat', desc: '用 Cloudflare Workers 搭一个 AI 聊天页',
    headline: 'LLM Chat：用一个官方模板搭出 AI 聊天页',
    lead: 'Cloudflare 的 LLM Chat 模板把对话界面、聊天接口和 Workers AI 串在一起。适合想先给站点加一个对话框、再慢慢改提示词和界面的开发者。',
    view: '别从零搭聊天框。先用模板跑通“提问—模型—回复”的链路，再决定要不要换成自己的界面或模型。',
    tags: ['Cloudflare Workers', 'Workers AI', '官方模板'], env: ['Cloudflare'],
    repo: 'cloudflare/templates', repoUrl: 'https://github.com/cloudflare/templates/tree/main/llm-chat-app-template',
    action: '部署方式', needs: '先在自己的 Cloudflare 账号开通 Workers AI。模型调用计入该账号的用量，本地调试也可能产生费用。',
    cloud: true, order: 1,
    snapshot: {
      stars: 2192, forks: 1085, issues: 125, license: 'MIT', language: 'TypeScript',
      langs: langs(['TypeScript', 66], ['JavaScript', 21], ['CSS', 6], ['其他', 7]),
      weeks: [0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0],
      commits: 55, activeWeeks: 18, peak: 9, release: { tag: '13.0.0', date: '2026-11-04' }, updated: '2026-12-11',
    },
  },
  {
    slug: 'immich', category: 'selfhost', name: 'Immich', desc: '把手机相册自动备份到自己的 NAS',
    headline: 'Immich：把手机相册备份回自己的 NAS',
    lead: 'Immich 把手机自动备份、相册浏览、人脸与地点检索放在同一个自托管服务里。已有照片目录可以保留，家人也能通过网页或 App 一起整理。',
    view: '先用外部图库接住旧照片，再迁移手机备份。相册之外，仍然需要一份独立的冷备份。',
    tags: ['Docker Compose', 'NAS / Linux'], env: ['VPS', '本地部署'],
    repo: 'immich-app/immich', repoUrl: 'https://github.com/immich-app/immich', docsUrl: 'https://docs.immich.app/install/',
    action: '部署方式', needs: '需要持久化存储，提前规划好照片、数据库与独立备份的位置。先阅读当前稳定版的安装要求。',
    art: '/images/project-story/folder-view-1.webp',
    gallery: [
      '/images/project-story/folder-view-1.webp',
      '/images/project-story/immich-screenshots.webp',
      '/images/project-story/backup-album-selection.webp',
      '/images/project-story/facial-recognition-1.webp',
      '/images/project-story/public-shared-link-form.webp',
      '/images/project-story/shared-album-mobile.webp',
    ],
    order: 2,
    snapshot: {
      stars: 121526, forks: 7878, issues: 668, license: 'AGPL-3.0', language: 'TypeScript',
      langs: langs(['TypeScript', 56], ['Dart', 26], ['Svelte', 11], ['其他', 7]),
      weeks: [24,8,90,56,85,579,109,136,106,78,87,64,138,79,103,78,115,42,39,60,66,28,49,82,230,102,95,53,190,67,100,147,46,54,75,145,37,35,54,45,157,94,52,79,120,89,81,114,88,117,51,5],
      commits: 4823, activeWeeks: 52, peak: 579, release: { tag: 'v3.4.2', date: '2026-11-18' }, updated: '2026-12-15',
    },
  },
  {
    slug: 'portfolio', category: 'dev', name: 'Portfolio Starter', desc: '把作品和博客放进同一个站点',
    headline: 'Portfolio Starter Kit：把作品与博客收进同一个站点',
    lead: 'Vercel 的 Portfolio Starter Kit 基于 Next.js 和 MDX：项目案例、文章与个人介绍都在一个仓库里维护，部署到自己的 Vercel 账号即可。',
    view: '作品集的重点是内容结构，不是换皮。先写清三个项目案例，再考虑改样式。',
    tags: ['Vercel'], env: ['Vercel'],
    repo: 'vercel/examples', repoUrl: 'https://github.com/vercel/examples/tree/main/solutions/blog', docsUrl: 'https://vercel.com/templates/next.js/portfolio-starter-kit',
    action: '查看模板', needs: '在自己的 Vercel 账号导入官方模板。发布前替换作者、文章与网站地址，核对账号中的部署用量。',
    order: 3,
    snapshot: {
      stars: 5176, forks: 1862, issues: 333, license: 'MIT', language: 'TypeScript',
      langs: langs(['TypeScript', 66], ['JavaScript', 12], ['HTML', 6], ['其他', 16]),
      weeks: [1,0,1,4,8,2,2,0,2,4,6,11,0,1,14,2,2,3,1,1,0,0,0,0,0,14,6,5,2,2,1,3,6,2,2,0,0,0,5,5,0,2,1,0,0,1,0,0,1,0,0,0],
      commits: 123, activeWeeks: 33, peak: 14, release: { tag: '@vercel/examples-ui@2.0.4', date: '2025-12-12' }, updated: '2026-12-14',
    },
  },
  {
    slug: 'phonon', category: 'ai', name: 'Phonon / ptts', desc: '先在浏览器试听语音合成，再下载模型离线用',
    headline: 'Phonon / ptts：先在浏览器试听，再决定是否本地合成',
    lead: 'Phonon 提供可试听的语音合成模型，ptts 让模型在本机 CPU 上运行。按语言下载对应权重即可离线生成语音。',
    view: '做产品配音前，先用自己的文案试听，并分别核对引擎代码与模型权重的许可。',
    tags: ['本机 CPU', '浏览器', 'Docker'], env: ['本地部署'],
    repo: 'gradium-ai/xn-ptts', repoUrl: 'https://github.com/gradium-ai/xn-ptts',
    action: '试听与安装', needs: '先选语言并下载对应权重。本机 CPU 即可运行，无需专用 GPU。ptts 代码提供 MIT / Apache 2.0 许可；此处 40M 模型为 CC BY-NC 4.0，限非商用。',
    tryUrl: 'https://huggingface.co/spaces/gradium/phonon', modelUrl: 'https://huggingface.co/gradium/phonon-40m-ja', order: 4,
    snapshot: {
      stars: 604, forks: 76, issues: 20, license: 'Apache-2.0', language: 'Rust',
      langs: langs(['Rust', 73], ['JavaScript', 12], ['Kotlin', 4], ['其他', 11]),
      weeks: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,17,0,11,11,0,15,1,1,1,3,3,1,0,0,0,0,1,5,17,14,66,90,108,71,64,35,18,13,30,11,46,28,20],
      commits: 701, activeWeeks: 27, peak: 108, release: { tag: 'v0.8.5', date: '2026-12-11' }, updated: '2026-12-15',
    },
  },
  {
    slug: 'kuma', category: 'selfhost', name: 'Uptime Kuma', desc: '监控网站是否在线，发布服务状态页',
    headline: 'Uptime Kuma：给博客和自建服务做状态监控',
    lead: '用 Docker 或 Node 部署后，Uptime Kuma 按设定间隔检查网站、API 和端口；出现故障时发送通知，并把历史记录展示在公开状态页。',
    view: '自建服务上线后最缺的是一个能持续盯着的探针。它不替你做托管，但能把“什么时候挂了”讲清楚。',
    tags: ['Docker', '服务器'], env: ['VPS', '本地部署'],
    repo: 'louislam/uptime-kuma', repoUrl: 'https://github.com/louislam/uptime-kuma',
    action: '部署方式', needs: '需要持续运行的主机和持久化数据目录。状态页可以公开，管理面板应保持私有。',
    order: 5,
    snapshot: {
      stars: 95579, forks: 8956, issues: 887, license: 'MIT', language: 'JavaScript',
      langs: langs(['JavaScript', 51], ['Vue', 35], ['TypeScript', 13], ['其他', 1]),
      weeks: [38,130,151,50,19,58,19,25,32,33,25,18,5,23,1,2,24,2,33,8,7,5,24,5,8,18,6,2,2,12,2,26,7,17,23,15,16,16,14,2,1,35,7,9,50,10,27,29,26,18,2,15],
      commits: 1152, activeWeeks: 52, peak: 151, release: { tag: '2.5.13', date: '2026-12-01' }, updated: '2026-12-15',
    },
  },
  {
    slug: 'ollama', category: 'ai', name: 'Ollama', desc: '在自己的电脑上下载和运行大模型',
    headline: 'Ollama：在自己的电脑上运行大模型',
    lead: '一条命令下载模型并在本机运行，也能通过本地接口被自己的应用调用。不同模型的体积、内存与许可证需要分别核对。',
    view: '本地模型适合隐私敏感或离线试验；真要长期提供服务，再把算力、模型许可和运维成本一起算。',
    tags: ['本机', 'Docker'], env: ['本地部署'],
    repo: 'ollama/ollama', repoUrl: 'https://github.com/ollama/ollama', docsUrl: 'https://ollama.com/download',
    action: '本地安装', needs: '先看目标模型的体积、内存和显存需求。下载的模型可能采用不同许可证。',
    order: 6,
    snapshot: {
      stars: 190231, forks: 19627, issues: 5181, license: 'MIT', language: 'Go',
      langs: langs(['Go', 78], ['C', 15], ['TypeScript', 4], ['其他', 3]),
      weeks: [2,4,18,36,33,16,34,28,23,23,30,33,25,31,19,28,38,17,14,10,16,8,9,47,14,11,20,15,14,19,31,23,16,30,24,29,26,24,33,15,20,32,46,29,16,22,11,16,8,38,51,8],
      commits: 1183, activeWeeks: 52, peak: 51, release: { tag: 'v0.40.22', date: '2026-12-05' }, updated: '2026-12-15',
    },
  },
  {
    slug: 'kitesurf', category: 'cloud', name: 'Kitesurf', desc: '让 AI 智能体用浏览器引擎读取网页',
    headline: 'Kitesurf：让智能体借浏览器引擎读网页',
    lead: 'Cloudflare 开源的浏览器引擎面向 AI 智能体：读取需要执行脚本才能显示的页面，把内容交给应用处理。可以本地运行，也能部署到自己的 Workers 账号。',
    view: '先在本地用自己的目标网页试效果；要长期部署到 Workers，记得核对套餐和账号用量。',
    tags: ['本机开发', 'Cloudflare Workers', '需付费计划'], env: ['Cloudflare', '本地部署'],
    repo: 'cloudflare/kitesurf', repoUrl: 'https://github.com/cloudflare/kitesurf',
    action: '部署方式', needs: '项目采用 Apache 2.0 许可。可以本地运行；部署到自己账号时需要 Workers 付费计划，按项目文档操作。',
    order: 7,
    snapshot: {
      stars: 2876, forks: 182, issues: 30, license: 'Apache-2.0', language: 'TypeScript',
      langs: langs(['TypeScript', 64], ['Rust', 26], ['JavaScript', 6], ['其他', 4]),
      weeks: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,1,0,0,0,0,0,0,10,1,23,82,53,267,116,222,56,37,13],
      commits: 884, activeWeeks: 13, peak: 267, release: null, updated: '2026-12-15',
    },
  },
  {
    slug: 'd1', category: 'cloud', name: 'Worker + D1', desc: '用一个 Worker 查询 D1 数据库',
    headline: 'Worker + D1：从一次数据库查询开始',
    lead: 'Cloudflare 的官方模板展示如何让 Worker 绑定 D1 数据库、执行查询并把结果作为接口返回。',
    view: '想了解 Cloudflare 上的应用与数据怎样放一起，这个模板比文档更直观。',
    tags: ['Cloudflare Workers', 'D1', '官方模板'], env: ['Cloudflare'],
    repo: 'cloudflare/templates', repoUrl: 'https://github.com/cloudflare/templates/tree/main/d1-template',
    action: '部署方式', needs: '需要 Cloudflare 账号和 D1 数据库。按官方说明核对绑定和数据初始化，读写与存储用量记在你的账号。',
    cloud: true, order: 8,
    snapshot: {
      stars: 2192, forks: 1085, issues: 125, license: 'MIT', language: 'TypeScript',
      langs: langs(['TypeScript', 66], ['JavaScript', 21], ['CSS', 6], ['其他', 7]),
      weeks: [0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0],
      commits: 55, activeWeeks: 18, peak: 9, release: { tag: '13.0.0', date: '2026-11-04' }, updated: '2026-12-11',
    },
  },
  {
    slug: 'coolify', category: 'selfhost', name: 'Coolify', desc: '在自己的服务器上部署应用和数据库',
    headline: 'Coolify：把应用和数据库部署在自己的服务器',
    lead: 'Coolify 连接你管理的服务器与 Git 仓库，用网页管理应用、环境变量、数据库和发布记录，接近 Heroku 式体验的自托管方案。',
    view: '需要一台你真正负责的服务器。先把备份与升级节奏定好，再往上放生产服务。',
    tags: ['Docker', 'Linux / VPS'], env: ['VPS'],
    repo: 'coollabsio/coolify', repoUrl: 'https://github.com/coollabsio/coolify', docsUrl: 'https://coolify.io/docs/installation',
    action: '部署方式', needs: '准备由你管理的服务器，确认主机资源与系统要求，按官方指南安装。',
    order: 9,
    snapshot: {
      stars: 68325, forks: 6293, issues: 39, license: 'Apache-2.0', language: 'PHP',
      langs: langs(['PHP', 84], ['Blade', 12], ['JavaScript', 2], ['其他', 2]),
      weeks: [48,84,123,63,16,20,36,32,57,118,70,125,60,150,121,63,51,96,93,39,70,79,79,172,27,58,28,81,80,45,55,7,81,208,222,74,80,118,81,183,270,222,187,411,363,357,100,198,89,88,30,26],
      commits: 5634, activeWeeks: 52, peak: 411, release: { tag: 'v4.7.11', date: '2026-12-14' }, updated: '2026-12-15',
    },
  },
  {
    slug: 'infire', category: 'ai', name: 'Infire', desc: '研究 Rust 推理引擎如何让多张 GPU 分工',
    headline: 'Infire：读懂多张 GPU 怎样分担长提示词',
    lead: 'Cloudflare 开源的 Rust 推理引擎研究实现，展示长提示词如何切分到多张 GPU，以及推理过程中的任务调度。它不是开箱即用的产品，而是一份可以读的工程实现。',
    view: '关心推理性能的人值得看代码和说明；只想给网站加对话框，可以从 LLM Chat 模板开始。',
    tags: ['GPU', '研究参考'], env: ['算力'],
    repo: 'cloudflareresearch/infire', repoUrl: 'https://github.com/cloudflareresearch/infire',
    action: '查看源码', needs: '研究用参考实现，需准备兼容的 GPU 环境与模型权重。没有适配的 Workers 部署模板。',
    order: 10,
    snapshot: {
      stars: 132, forks: 13, issues: 0, license: 'Apache-2.0', language: 'Rust',
      langs: langs(['Rust', 78], ['Python', 12], ['其他', 10]),
      weeks: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,1,0,0,0,0,0,0,3,2,0,1,0,0,0,0,0,0,0],
      commits: 9, activeWeeks: 4, peak: 3, release: null, updated: '2026-12-15',
    },
  },
];

export const OSS_NEWS_SEED: OssNewsItem[] = [
  {
    id: 'zh-immich-library-guide',
    locale: 'zh',
    topic: 'feature', date: '12.14', headline: true, badge: '编辑精选', source: 'NiuX 编辑部', title: '用 Immich 管理旧照片，要重新整理文件夹吗？',
    url: '/projects/immich', relatedSlug: 'immich', editorial: true,
    tags: ['图库', '自建', '备份'],
    brief: '保留 NAS 里的原有目录，也能让家人按人脸、地点和日期找照片。我们从接入已有图库讲到手机备份和相册共享。',
    body: '很多人想自建相册，但第一步就卡住了：多年来按年份、旅行和家庭相册整理好的文件夹，接入 Immich 之后是否需要全部推倒重来？答案是不需要。Immich 支持把已有的外部图库原样挂载进来，原有目录结构保持不变，索引与缩略图由它单独维护，你仍然可以在文件系统里按原来的方式找到每一张照片。\n\n接入之后，真正的变化来自检索方式。家庭成员不必记住照片存在哪个文件夹，只要按人脸、地点或日期就能找到想看的画面。手机端可以自动备份新拍的照片和视频，多个成员共享同一个相册时，也能各自浏览和补充内容。\n\n落地前需要明确两件事：一是外部图库里的文件仍需要你自己做好独立备份，相册服务不能替代备份策略；二是先在一小部分照片上试用，确认索引、识别与浏览体验符合预期，再逐步扩大范围。原文给出了外部图库的配置步骤和常见注意事项。',
    note: '从保留已有文件夹开始，一步步了解 Immich 怎样组织手机与 NAS 上的照片。',
    opinion: '试用时，挑一组跨年份的家庭照片，让家人找出某次旅行的合照。能否自己找到，比导入了多少张更能说明相册是否好用。',
    citations: [
      { label: 'Immich 官方文档：外部图库', url: 'https://immich.app/docs/features/libraries/' },
      { label: 'Immich 项目仓库', url: 'https://github.com/immich-app/immich' },
    ],
  },
  {
    id: 'zh-infire-open-source',
    locale: 'zh',
    topic: 'ai', date: '12.11', headline: true, badge: '新项目', source: 'Cloudflare', title: 'Cloudflare 开源推理引擎 Infire',
    url: 'https://blog.cloudflare.com/open-sourcing-infire/', relatedSlug: 'infire',
    tags: ['推理', '开源', 'GPU'],
    brief: 'Cloudflare 公开了推理引擎的研究实现，展示如何把一段很长的提示词分给多张 GPU 处理。',
    body: 'Cloudflare 开源了用 Rust 编写的推理引擎 Infire，并公开了对应的研究说明。Infire 关注的是长提示词推理时的资源分配问题：当上下文很长、单张 GPU 显存吃紧时，如何把计算切分到多张 GPU 上协同完成，而不是简单丢弃历史内容。\n\n这次公开的代码属于研究参考实现，适合想了解推理引擎内部调度方式的开发者阅读和复现实验。它并不是一个开箱即用的托管服务，也没有面向普通网站的 Workers 部署模板；尝试运行需要自行准备兼容的 GPU 环境与模型权重。\n\n如果目标只是给网站增加一个 AI 对话框，直接使用现成的 LLM Chat 模板会省事得多。Infire 更值得关心推理性能、显存利用率和长上下文实现的人关注。',
    note: 'Cloudflare 开源了用 Rust 编写的推理引擎 Infire，展示长提示词如何切分到多张 GPU。',
    opinion: '评估 Infire 时，可以固定模型和硬件，分别用短问答、长文档测试首字等待时间。两种场景的差异更能说明它是否适合你的业务。',
    citations: [
      { label: 'Cloudflare 官方博客：开源 Infire', url: 'https://blog.cloudflare.com/open-sourcing-infire/' },
      { label: 'Infire 项目仓库', url: 'https://github.com/cloudflareresearch/infire' },
    ],
  },
  {
    id: 'zh-phonon-languages',
    locale: 'zh',
    topic: 'ai', date: '12.10', headline: true, badge: '大更新', source: 'Gradium', title: 'Phonon 新增 10 种语言，可在本机合成语音',
    url: 'https://huggingface.co/blog/phonon-15-languages', relatedSlug: 'phonon',
    tags: ['语音', '本地运行', '多语言'],
    brief: '新增日语、韩语等 10 种语言。下载需要的语种后，就能在自己的电脑上把文字转成语音。',
    body: 'Phonon 发布更新，新增日语、韩语等 10 种语言，现在支持 15 种语言的本地语音合成。它的特点是不依赖专用 GPU，在普通电脑的 CPU 上就能把文字转成语音，适合离线配音、语音提示和隐私敏感的本地场景。\n\n使用方式是按需下载对应语种的模型权重，再在本地运行合成。模型越大、语种越多，占用的磁盘和内存也会相应增加，建议只下载实际会用到的语言。\n\n在把生成的语音用于正式产品之前，建议先试听自己的文案，确认多音字、专有名词和语气是否符合预期。另外，语音引擎代码和模型权重的许可可能不同，能运行代码不代表生成的音频可以直接用于商业项目，需要分别核对许可条款。',
    note: 'Phonon 新增 10 种语言，可在本机 CPU 上合成语音，无需专用 GPU。',
    opinion: '建议拿一段包含品牌名、日期和金额的真实文案做试听，记下需要人工改读音的地方。批量配音时，这些返工最花时间。',
    citations: [
      { label: 'Hugging Face 博客：Phonon 支持 15 种语言', url: 'https://huggingface.co/blog/phonon-15-languages' },
    ],
  },
  {
    id: 'zh-ollama-mlx-resume',
    locale: 'zh',
    topic: 'updates', date: '12.05', headline: true, badge: '大更新', source: 'Ollama', title: 'Ollama 更新 MLX 运行时，长对话可以断点续接',
    url: 'https://github.com/ollama/ollama/releases/tag/v0.40.22', relatedSlug: 'ollama',
    tags: ['模型', '更新', '长上下文'],
    brief: 'MLX 运行时可以把闲置对话保存到磁盘。重启或切换模型后，长提示词不必每次都从头处理。',
    body: 'Ollama 新版本更新了 Apple Silicon 上的 MLX 运行时，为长对话加入了断点续接能力。此前如果重启应用或切换模型，之前处理过的长提示词往往需要重新计算；现在闲置对话的状态可以保存到磁盘，恢复后直接从上次的进度继续。\n\n这项改进对两类人最有用：经常围绕同一份长文档反复提问的人，以及在多个模型之间来回切换、做对比测试的人。它能减少重复的预填充计算，也能降低等待时间。\n\n如果只是偶尔问一两个短问题，这次更新带来的体感变化不大，可以按自己的节奏升级。升级前仍建议查看版本说明，确认本机环境和已拉取的模型是否兼容。',
    note: 'Ollama 的 MLX 运行时可在重启后接续长对话，减少长提示词重复处理。',
    opinion: '可以拿同一份长文档做两次测试，分别记录首次提问和中断后续问的等待时间。后者更能反映这次更新对日常使用的帮助。',
    citations: [
      { label: 'Ollama v0.40.22 发布说明', url: 'https://github.com/ollama/ollama/releases/tag/v0.40.22' },
    ],
  },
  {
    id: 'zh-osi-governance',
    locale: 'zh',
    topic: 'community', date: '12.02', headline: true, badge: '生态看点', source: 'OSI', title: '开源促进会董事会工作组公布治理改革进展',
    url: 'https://opensource.org/blog/evolving-how-osi-is-supervised-an-update-from-the-board-governance-wg',
    tags: ['开源治理', '生态'],
    brief: '治理工作组介绍了开源促进会的监督机制，以及改革工作目前推进到了哪一步。',
    body: '开源促进会（OSI）的董事会治理工作组发布阶段性说明，介绍组织监督机制的改革进度。文中回顾了当前董事会的监督方式，并梳理了工作组正在推进的调整方向。\n\n对于关心开源组织如何决策的读者，这份说明提供了一个观察样本：一个以推广开源定义和社区协作著称的组织，如何审视自身的治理结构、职责边界和更新机制。\n\n阅读时可以把工作组提出的建议与已经生效的规则分开看，避免把尚在讨论中的方案当作既定政策。原文附有完整说明。',
    note: '开源促进会（OSI）的董事会治理工作组发布阶段性说明，介绍组织监督机制的改革进度。',
    opinion: '如果你在维护项目，建议先找两项信息：谁有最终表决权，社区成员可以在哪个阶段提出异议。',
    citations: [
      { label: 'OSI 博客：治理工作组进展说明', url: 'https://opensource.org/blog/evolving-how-osi-is-supervised-an-update-from-the-board-governance-wg' },
    ],
  },
  {
    id: 'zh-kuma-snmpv3-fix',
    locale: 'zh',
    topic: 'updates', date: '12.01', headline: false, badge: '', source: 'Uptime Kuma', title: 'Uptime Kuma 修复网络设备监控配置的保存问题',
    url: 'https://github.com/louislam/uptime-kuma/releases/tag/2.5.13', relatedSlug: 'kuma',
    tags: ['监控', '版本更新', '自建'],
    brief: '使用 SNMPv3 监控网络设备的用户，现在可以正常保存会话和用户名配置。',
    body: 'Uptime Kuma 2.5.13 修复了一个影响网络设备监控的问题：使用 SNMPv3 时，监控项里的会话和用户名配置无法正常保存。更新后可以重新填写并保存这些参数。\n\nSNMPv3 常用于监控交换机、路由器等网络设备。如果你刚好在用这类监控，升级前建议先查看版本说明，并核对已有的监控项配置是否需要重新补全。\n\n如果只用 HTTP 检查网站是否在线，这次修复和你关系不大，可以按常规节奏更新。',
    note: '2.5.13 修复了 SNMPv3 会话与用户名的保存问题。使用这类监控的站点可以在更新前核对版本说明。',
    opinion: '建议先选一台设备做验证。保存 SNMPv3 配置后重新打开监控项，检查用户名和会话参数，再确认下一轮采集能否拿到数据。',
    citations: [
      { label: 'Uptime Kuma 2.5.13 发布说明', url: 'https://github.com/louislam/uptime-kuma/releases/tag/2.5.13' },
    ],
  },
  {
    id: 'zh-coolify-pihole-dns',
    locale: 'zh',
    topic: 'updates', date: '11.29', headline: false, badge: '', source: 'Coolify', title: 'Coolify 调整 Pi-hole 服务模板的默认 DNS',
    url: 'https://github.com/coollabsio/coolify/releases/tag/v4.7.10', relatedSlug: 'coolify',
    tags: ['部署', '模板', '自建'],
    brief: '在自己的服务器上新建 Pi-hole 服务时，记得核对新版模板中的默认 DNS 配置。',
    body: 'Coolify v4.7.10 调整了 Pi-hole 服务模板的默认 DNS 配置。使用该模板在自有服务器上新建 Pi-hole 服务时，默认上游 DNS 会与之前不同。\n\nPi-hole 本身承担局域网 DNS 过滤，上游 DNS 填什么会直接影响域名解析和过滤效果。如果你所在网络有自建 DNS 或特殊解析需求，创建服务前应先核对模板默认值，避免新建完成后才发现解析不符合预期。\n\n已经运行的 Pi-hole 实例是否受影响，取决于它实际使用的配置，升级 Coolify 不会自动改动旧实例的网络设置。',
    note: 'Coolify 更新了 Pi-hole 服务模板的默认 DNS 配置。准备新建服务时，可先核对模板默认值和自己的网络需求。',
    opinion: '对已有实例，先记录正在使用的上游 DNS。新建服务时再逐项对照，避免把模板里的默认值当成自己的网络配置。',
    citations: [
      { label: 'Coolify v4.7.10 发布说明', url: 'https://github.com/coollabsio/coolify/releases/tag/v4.7.10' },
    ],
  },
  {
    id: 'zh-immich-album-fix',
    locale: 'zh',
    topic: 'updates', date: '11.19', headline: false, badge: '', source: 'Immich', title: 'Immich 修复相册浏览和监控导出问题',
    url: 'https://github.com/immich-app/immich/releases/tag/v3.4.2', relatedSlug: 'immich',
    tags: ['图库', '版本更新', '备份'],
    brief: '更新涉及幻灯片播放控件、相机信息显示和监控数据导出。',
    body: 'Immich v3.4.2 是一次以修复为主的更新，涉及相册幻灯片的播放控件、照片相机信息显示，以及监控数据导出等细节问题。\n\n对家庭照片库来说，这类修复通常不会改变使用方式，但会改善日常浏览时的稳定性。升级前仍建议查看官方变更记录，确认是否有需要注意的兼容性说明。\n\n无论使用哪种相册方案，升级前都应分别保存数据库和照片原件。相册服务负责整理和浏览，不能替代独立备份。',
    note: '这次版本修复涉及相册幻灯片的播放控件、相机信息显示等细节。更新前请核对官方变更记录，分别保存数据库和照片原件。',
    opinion: '使用幻灯片展示照片或接入监控导出的用户，可以重点核对播放控件和导出结果。',
    citations: [
      { label: 'Immich v3.4.2 发布说明', url: 'https://github.com/immich-app/immich/releases/tag/v3.4.2' },
    ],
  },
  {
    id: 'zh-vite-ecosystem-fund',
    locale: 'zh',
    topic: 'community', date: '11.09', headline: true, badge: '生态看点', source: 'Cloudflare', title: 'Vite 生态基金启动，首批资金面向开源项目与维护者',
    url: 'https://blog.cloudflare.com/launching-vite-ecosystem-fund/',
    tags: ['开源基金', '生态', '前端'],
    brief: 'Cloudflare 公布首批资助对象和资金用途，涉及 Vite 生态中的开源项目及其维护者。',
    body: 'Cloudflare 宣布启动 Vite 生态基金，并公布首批资助对象与资金用途。资助面向 Vite 生态中的开源项目及其维护者，用于支持日常维护、工具建设和社区相关工作。\n\n前端工具链看起来成熟稳定，背后仍依赖大量持续维护：问题分诊、版本兼容、文档更新和安全响应都需要投入时间。基金把资源直接投向这些基础工作，也让维护者的贡献更容易被看见。\n\n关注这类公告时，除了资助金额，更值得留意的是哪些维护工作获得了长期支持，以及项目后续如何申请和汇报进展。',
    note: 'Cloudflare 公布 Vite 生态基金首笔资助计划，涉及开源项目及其维护者。原文列出了资助对象和用途。',
    opinion: '我们会继续跟踪受资助项目能否缩短问题响应时间、恢复版本发布。这比单看首批资助金额更能说明维护者的处境有没有改善。',
    citations: [
      { label: 'Cloudflare 博客：启动 Vite 生态基金', url: 'https://blog.cloudflare.com/launching-vite-ecosystem-fund/' },
    ],
  },
  {
    id: 'en-immich-library-guide',
    locale: 'en',
    topic: 'feature', date: '12.14', headline: true, badge: "Editors' pick", source: 'NiuX Editorial', title: 'Moving old photos to Immich: do you need to reorganize folders?',
    url: '/en/projects/immich', relatedSlug: 'immich', editorial: true,
    tags: ['Library', 'Self-hosting', 'Backup'],
    brief: 'Keep the folders you already have on your NAS and still let family search by face, place and date. We cover external libraries, phone backup and shared albums.',
    body: 'The first worry for many people setting up a photo library is years of folders organized by year, trip and family event. Immich does not require you to start over. It can mount an existing external library in place, leaving the directory structure untouched while maintaining its own index and thumbnails. Your files remain where you expect them on disk.\n\nWhat changes is how people find photos. Family members no longer need to remember which folder a picture lives in: they can search by face, place or date. Phones can back up new photos and videos automatically, and shared albums let several people browse and contribute.\n\nTwo things are worth settling before you migrate. An external library still needs its own backup plan, because the photo service is not a backup. And it is safer to test with a small subset first, verify indexing and recognition, then expand gradually.',
    note: 'Start with an external library that keeps existing folders, then explore phone backup and shared albums.',
    opinion: 'Try an external library first: your folders stay intact and family can search by person.',
    citations: [
      { label: 'Immich docs: External libraries', url: 'https://immich.app/docs/features/libraries/' },
      { label: 'Immich repository', url: 'https://github.com/immich-app/immich' },
    ],
  },
  {
    id: 'en-infire-open-source',
    locale: 'en',
    topic: 'ai', date: '12.11', headline: true, badge: 'New project', source: 'Cloudflare', title: 'Cloudflare open-sources the Infire inference engine',
    url: 'https://blog.cloudflare.com/open-sourcing-infire/', relatedSlug: 'infire',
    tags: ['Inference', 'Open source', 'GPU'],
    brief: 'Cloudflare published a research implementation of an inference engine that splits a very long prompt across multiple GPUs.',
    body: 'Cloudflare has open-sourced Infire, a Rust inference engine, together with research notes explaining the work. Infire focuses on how long-prompt inference allocates work: when context grows and a single GPU runs short of memory, it splits computation across multiple GPUs instead of simply dropping earlier content.\n\nThe released code is a research reference. It is useful for developers who want to understand scheduling inside an inference engine or reproduce the experiments. It is not a hosted turnkey service and has no Workers deployment template; running it requires a compatible GPU environment and model weights.\n\nIf you only want to add an AI chat box to a site, an existing chat template is much simpler. Infire is mainly relevant to people tracking inference performance, memory use and long-context implementations.',
    note: 'Cloudflare open-sourced Infire, a Rust inference engine that splits long prompts across multiple GPUs.',
    opinion: 'Read the Infire implementation if you care how long prompts are split across GPUs. For a simple chat box, start from a chat template.',
    citations: [
      { label: 'Cloudflare blog: Open-sourcing Infire', url: 'https://blog.cloudflare.com/open-sourcing-infire/' },
      { label: 'Infire repository', url: 'https://github.com/cloudflareresearch/infire' },
    ],
  },
  {
    id: 'en-phonon-languages',
    locale: 'en',
    topic: 'ai', date: '12.10', headline: true, badge: 'Major update', source: 'Gradium', title: 'Phonon adds 10 languages for on-device speech synthesis',
    url: 'https://huggingface.co/blog/phonon-15-languages', relatedSlug: 'phonon',
    tags: ['Speech', 'On-device', 'Multilingual'],
    brief: 'Japanese, Korean and eight more languages arrive. Download the voices you need and turn text into speech on your own computer.',
    body: 'Phonon has added 10 languages, including Japanese and Korean, bringing local speech synthesis to 15 languages. It does not require a dedicated GPU: a regular CPU can turn text into speech locally, which fits offline voiceovers, spoken prompts and privacy-sensitive workflows.\n\nYou download model weights for the languages you need and run synthesis on your machine. More languages and larger models mean more disk and memory use, so it is best to fetch only what you actually plan to use.\n\nBefore shipping generated audio in a product, listen to your own scripts and check names, numbers and tone. Also check licenses separately for the engine code and the model weights: being able to run the code does not automatically make the generated audio usable in commercial work.',
    note: 'Phonon adds 10 languages and can synthesize speech on a local CPU without a dedicated GPU.',
    opinion: 'Test your own scripts before shipping voiceovers, and check code and model-weight licenses separately.',
    citations: [
      { label: 'Hugging Face blog: Phonon adds 15 languages', url: 'https://huggingface.co/blog/phonon-15-languages' },
    ],
  },
  {
    id: 'en-ollama-mlx-resume',
    locale: 'en',
    topic: 'updates', date: '12.05', headline: true, badge: 'Major update', source: 'Ollama', title: 'Ollama updates MLX runtime to resume long conversations',
    url: 'https://github.com/ollama/ollama/releases/tag/v0.40.22', relatedSlug: 'ollama',
    tags: ['Models', 'Update', 'Long context'],
    brief: 'The MLX runtime can save an idle conversation to disk. After a restart or model switch, long prompts no longer have to be processed from scratch.',
    body: 'The latest Ollama release updates the MLX runtime on Apple Silicon with resumable long conversations. Previously, restarting the app or switching models could force a long prompt to be processed again; idle conversation state can now be saved to disk and resumed from where it stopped.\n\nThis matters most if you keep asking questions about the same long document or compare models back and forth. It cuts repeated prefill work and waiting time.\n\nFor occasional short questions the difference is small, so upgrade at your own pace. As always, check the release notes and confirm your local environment and pulled models are compatible.',
    note: 'Ollama\'s MLX runtime can resume long conversations after a restart and reduce repeated prompt processing.',
    opinion: 'People who switch models or revisit the same long document will feel this most. Short one-off chats can wait.',
    citations: [
      { label: 'Ollama v0.40.22 release notes', url: 'https://github.com/ollama/ollama/releases/tag/v0.40.22' },
    ],
  },
  {
    id: 'en-kuma-snmpv3-fix',
    locale: 'en',
    topic: 'updates', date: '12.01', headline: false, badge: '', source: 'Uptime Kuma', title: 'Uptime Kuma fixes saving SNMPv3 monitoring settings',
    url: 'https://github.com/louislam/uptime-kuma/releases/tag/2.5.13', relatedSlug: 'kuma',
    tags: ['Monitoring', 'Release', 'Self-hosting'],
    brief: 'If you monitor network devices with SNMPv3, session and username settings can now be saved normally.',
    body: 'Uptime Kuma 2.5.13 fixes a bug affecting network device monitors: with SNMPv3, session and username fields could fail to save. After updating, you can enter and save those values again.\n\nSNMPv3 is common for switches and routers. If you rely on it, check the release notes before upgrading and confirm whether existing monitor settings need to be completed again.\n\nIf you only use HTTP checks to see whether a site is online, this fix is unlikely to affect you and you can upgrade on your usual schedule.',
    note: 'Version 2.5.13 fixes saving SNMPv3 sessions and usernames. Sites using it should check release notes before upgrading.',
    opinion: 'HTTP-only checks are unaffected. Teams monitoring devices with SNMPv3 should review their configuration.',
    citations: [
      { label: 'Uptime Kuma 2.5.13 release notes', url: 'https://github.com/louislam/uptime-kuma/releases/tag/2.5.13' },
    ],
  },
  {
    id: 'en-vite-ecosystem-fund',
    locale: 'en',
    topic: 'community', date: '11.09', headline: true, badge: 'Ecosystem', source: 'Cloudflare', title: 'Vite Ecosystem Fund launches for open source projects and maintainers',
    url: 'https://blog.cloudflare.com/launching-vite-ecosystem-fund/',
    tags: ['Funding', 'Ecosystem', 'Frontend'],
    brief: 'Cloudflare named the first recipients and how the money will be used across Vite ecosystem projects and their maintainers.',
    body: 'Cloudflare has launched the Vite Ecosystem Fund and announced its first recipients and how the funding will be used. Grants go to open source projects and maintainers in the Vite ecosystem for day-to-day maintenance, tooling and community work.\n\nFront-end tooling can look settled, yet it depends on constant upkeep: triage, compatibility, documentation and security response all take time. Putting money directly into that work also makes maintenance more visible.\n\nWhen reading announcements like this, look beyond the total amount: which maintenance work receives long-term support, and how projects can apply and report progress.',
    note: 'Cloudflare announced the first Vite Ecosystem Fund grants, listing recipients and intended uses.',
    opinion: 'Open source tools need ongoing maintenance. We care most about which maintenance work gets supported.',
    citations: [
      { label: 'Cloudflare blog: Launching the Vite Ecosystem Fund', url: 'https://blog.cloudflare.com/launching-vite-ecosystem-fund/' },
    ],
  },
];
