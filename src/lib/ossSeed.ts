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

export interface OssNewsItem {
  topic: 'feature' | 'updates' | 'ai' | 'community';
  date: string;
  source: string;
  title: string;
  url: string;
  relatedSlug?: string;
  brief: string;
  note: string;
  opinion: string;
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
    topic: 'feature', date: '12.14', headline: true, badge: '编辑精选', source: 'NiuX 编辑部', title: '用 Immich 管理旧照片，要重新整理文件夹吗？',
    url: '/projects/immich', relatedSlug: 'immich', editorial: true,
    brief: '保留 NAS 里的原有目录，也能让家人按人脸、地点和日期找照片。我们从接入已有图库讲到手机备份和相册共享。',
    note: '从保留已有文件夹开始，一步步了解 Immich 怎样组织手机与 NAS 上的照片。',
    opinion: '先试外部图库。你可以保留原有目录，家人也能直接按人找照片。',
  },
  {
    topic: 'ai', date: '12.11', headline: true, badge: '新项目', source: 'Cloudflare', title: 'Cloudflare 开源推理引擎 Infire',
    url: 'https://blog.cloudflare.com/open-sourcing-infire/', relatedSlug: 'infire',
    brief: 'Cloudflare 公开了推理引擎的研究实现，展示如何把一段很长的提示词分给多张 GPU 处理。',
    note: 'Cloudflare 开源了用 Rust 编写的推理引擎 Infire，展示长提示词如何切分到多张 GPU。',
    opinion: '如果你想看长提示词怎样分给多张 GPU，值得读 Infire 的实现。只想给网站加个对话框，可以直接从 LLM Chat 模板开始。',
  },
  {
    topic: 'ai', date: '12.10', headline: true, badge: '大更新', source: 'Gradium', title: 'Phonon 新增 10 种语言，可在本机合成语音',
    url: 'https://huggingface.co/blog/phonon-15-languages', relatedSlug: 'phonon',
    brief: '新增日语、韩语等 10 种语言。下载需要的语种后，就能在自己的电脑上把文字转成语音。',
    note: 'Phonon 新增 10 种语言，可在本机 CPU 上合成语音，无需专用 GPU。',
    opinion: '做产品配音前，先试听自己的文案。语音引擎和模型权重各有许可，能运行代码不一定能把生成的语音用于商业项目。',
  },
  {
    topic: 'updates', date: '12.05', headline: true, badge: '大更新', source: 'Ollama', title: 'Ollama 更新 MLX 运行时，长对话可以断点续接',
    url: 'https://github.com/ollama/ollama/releases/tag/v0.40.22', relatedSlug: 'ollama',
    brief: 'MLX 运行时可以把闲置对话保存到磁盘。重启或切换模型后，长提示词不必每次都从头处理。',
    note: 'Ollama 的 MLX 运行时可在重启后接续长对话，减少长提示词重复处理。',
    opinion: '经常切换模型、反复用同一份长文档提问的人，更容易感受到这个变化。一次性的短问答可以暂时不用管它。',
  },
  {
    topic: 'community', date: '12.02', headline: true, badge: '生态看点', source: 'OSI', title: '开源促进会董事会工作组公布治理改革进展',
    url: 'https://opensource.org/blog/evolving-how-osi-is-supervised-an-update-from-the-board-governance-wg',
    brief: '治理工作组介绍了开源促进会的监督机制，以及改革工作目前推进到了哪一步。',
    note: '开源促进会（OSI）的董事会治理工作组发布阶段性说明，介绍组织监督机制的改革进度。',
    opinion: '这份说明适合关心开源组织如何决策的读者。读的时候可以把工作组提出的建议和已生效的规则分开看。',
  },
  {
    topic: 'updates', date: '12.01', headline: false, badge: '', source: 'Uptime Kuma', title: 'Uptime Kuma 修复网络设备监控配置的保存问题',
    url: 'https://github.com/louislam/uptime-kuma/releases/tag/2.5.13', relatedSlug: 'kuma',
    brief: '使用 SNMPv3 监控网络设备的用户，现在可以正常保存会话和用户名配置。',
    note: '2.5.13 修复了 SNMPv3 会话与用户名的保存问题。使用这类监控的站点可以在更新前核对版本说明。',
    opinion: '如果只用 HTTP 检查网站是否在线，这次修复和你关系不大。用 SNMPv3 监控设备的团队可以优先核对配置。',
  },
  {
    topic: 'updates', date: '11.29', headline: false, badge: '', source: 'Coolify', title: 'Coolify 调整 Pi-hole 服务模板的默认 DNS',
    url: 'https://github.com/coollabsio/coolify/releases/tag/v4.7.10', relatedSlug: 'coolify',
    brief: '在自己的服务器上新建 Pi-hole 服务时，记得核对新版模板中的默认 DNS 配置。',
    note: 'Coolify 更新了 Pi-hole 服务模板的默认 DNS 配置。准备新建服务时，可先核对模板默认值和自己的网络需求。',
    opinion: '用模板新建服务前，先对照一下自己网络里的 DNS 配置。老实例是否受影响，要看它实际使用的配置。',
  },
  {
    topic: 'updates', date: '11.19', headline: false, badge: '', source: 'Immich', title: 'Immich 修复相册浏览和监控导出问题',
    url: 'https://github.com/immich-app/immich/releases/tag/v3.4.2', relatedSlug: 'immich',
    brief: '更新涉及幻灯片播放控件、相机信息显示和监控数据导出。',
    note: '这次版本修复涉及相册幻灯片的播放控件、相机信息显示等细节。更新前请核对官方变更记录，分别保存数据库和照片原件。',
    opinion: '有照片存档的家庭可以先试外部图库。保留原有文件夹，家人也能按人物找照片。相册之外仍需独立备份。',
  },
  {
    topic: 'community', date: '11.09', headline: true, badge: '生态看点', source: 'Cloudflare', title: 'Vite 生态基金启动，首批资金面向开源项目与维护者',
    url: 'https://blog.cloudflare.com/launching-vite-ecosystem-fund/',
    brief: 'Cloudflare 公布首批资助对象和资金用途，涉及 Vite 生态中的开源项目及其维护者。',
    note: 'Cloudflare 公布 Vite 生态基金首笔资助计划，涉及开源项目及其维护者。原文列出了资助对象和用途。',
    opinion: '开源工具背后还有日常维护。看这类资助公告时，我们更关注哪些维护工作获得了支持。',
  },
];
