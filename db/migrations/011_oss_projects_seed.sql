-- 011: 种子项目与初始 GitHub 快照入库（幂等）。
-- 人工维护的字段以代码种子为准写入一次；后续采集只更新 oss_snapshots，不覆盖编辑文案。

INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('chat', 'LLM Chat', '用 Cloudflare Workers 搭一个 AI 聊天页', 'LLM Chat：用一个官方模板搭出 AI 聊天页', 'cloudflare/templates', 'https://github.com/cloudflare/templates/tree/main/llm-chat-app-template', NULL, '部署方式', '先在自己的 Cloudflare 账号开通 Workers AI。模型调用计入该账号的用量，本地调试也可能产生费用。', 'Cloudflare 的 LLM Chat 模板把对话界面、聊天接口和 Workers AI 串在一起。适合想先给站点加一个对话框、再慢慢改提示词和界面的开发者。', '别从零搭聊天框。先用模板跑通“提问—模型—回复”的链路，再决定要不要换成自己的界面或模型。', NULL, '["Cloudflare Workers","Workers AI","官方模板"]', '["Cloudflare"]', 1, NULL, NULL, 'active', 1);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('immich', 'Immich', '把手机相册自动备份到自己的 NAS', 'Immich：把手机相册备份回自己的 NAS', 'immich-app/immich', 'https://github.com/immich-app/immich', 'https://docs.immich.app/install/', '部署方式', '需要持久化存储，提前规划好照片、数据库与独立备份的位置。先阅读当前稳定版的安装要求。', 'Immich 把手机自动备份、相册浏览、人脸与地点检索放在同一个自托管服务里。已有照片目录可以保留，家人也能通过网页或 App 一起整理。', '先用外部图库接住旧照片，再迁移手机备份。相册之外，仍然需要一份独立的冷备份。', '/images/project-story/folder-view-1.webp', '["Docker Compose","NAS / Linux"]', '["VPS","本地部署"]', 0, NULL, NULL, 'active', 2);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('portfolio', 'Portfolio Starter', '把作品和博客放进同一个站点', 'Portfolio Starter Kit：把作品与博客收进同一个站点', 'vercel/examples', 'https://github.com/vercel/examples/tree/main/solutions/blog', 'https://vercel.com/templates/next.js/portfolio-starter-kit', '查看模板', '在自己的 Vercel 账号导入官方模板。发布前替换作者、文章与网站地址，核对账号中的部署用量。', 'Vercel 的 Portfolio Starter Kit 基于 Next.js 和 MDX：项目案例、文章与个人介绍都在一个仓库里维护，部署到自己的 Vercel 账号即可。', '作品集的重点是内容结构，不是换皮。先写清三个项目案例，再考虑改样式。', NULL, '["Vercel"]', '["Vercel"]', 0, NULL, NULL, 'active', 3);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('phonon', 'Phonon / ptts', '先在浏览器试听语音合成，再下载模型离线用', 'Phonon / ptts：先在浏览器试听，再决定是否本地合成', 'gradium-ai/xn-ptts', 'https://github.com/gradium-ai/xn-ptts', NULL, '试听与安装', '先选语言并下载对应权重。本机 CPU 即可运行，无需专用 GPU。ptts 代码提供 MIT / Apache 2.0 许可；此处 40M 模型为 CC BY-NC 4.0，限非商用。', 'Phonon 提供可试听的语音合成模型，ptts 让模型在本机 CPU 上运行。按语言下载对应权重即可离线生成语音。', '做产品配音前，先用自己的文案试听，并分别核对引擎代码与模型权重的许可。', NULL, '["本机 CPU","浏览器","Docker"]', '["本地部署"]', 0, 'https://huggingface.co/spaces/gradium/phonon', 'https://huggingface.co/gradium/phonon-40m-ja', 'active', 4);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('kuma', 'Uptime Kuma', '监控网站是否在线，发布服务状态页', 'Uptime Kuma：给博客和自建服务做状态监控', 'louislam/uptime-kuma', 'https://github.com/louislam/uptime-kuma', NULL, '部署方式', '需要持续运行的主机和持久化数据目录。状态页可以公开，管理面板应保持私有。', '用 Docker 或 Node 部署后，Uptime Kuma 按设定间隔检查网站、API 和端口；出现故障时发送通知，并把历史记录展示在公开状态页。', '自建服务上线后最缺的是一个能持续盯着的探针。它不替你做托管，但能把“什么时候挂了”讲清楚。', NULL, '["Docker","服务器"]', '["VPS","本地部署"]', 0, NULL, NULL, 'active', 5);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('ollama', 'Ollama', '在自己的电脑上下载和运行大模型', 'Ollama：在自己的电脑上运行大模型', 'ollama/ollama', 'https://github.com/ollama/ollama', 'https://ollama.com/download', '本地安装', '先看目标模型的体积、内存和显存需求。下载的模型可能采用不同许可证。', '一条命令下载模型并在本机运行，也能通过本地接口被自己的应用调用。不同模型的体积、内存与许可证需要分别核对。', '本地模型适合隐私敏感或离线试验；真要长期提供服务，再把算力、模型许可和运维成本一起算。', NULL, '["本机","Docker"]', '["本地部署"]', 0, NULL, NULL, 'active', 6);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('kitesurf', 'Kitesurf', '让 AI 智能体用浏览器引擎读取网页', 'Kitesurf：让智能体借浏览器引擎读网页', 'cloudflare/kitesurf', 'https://github.com/cloudflare/kitesurf', NULL, '部署方式', '项目采用 Apache 2.0 许可。可以本地运行；部署到自己账号时需要 Workers 付费计划，按项目文档操作。', 'Cloudflare 开源的浏览器引擎面向 AI 智能体：读取需要执行脚本才能显示的页面，把内容交给应用处理。可以本地运行，也能部署到自己的 Workers 账号。', '先在本地用自己的目标网页试效果；要长期部署到 Workers，记得核对套餐和账号用量。', NULL, '["本机开发","Cloudflare Workers","需付费计划"]', '["Cloudflare","本地部署"]', 0, NULL, NULL, 'active', 7);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('d1', 'Worker + D1', '用一个 Worker 查询 D1 数据库', 'Worker + D1：从一次数据库查询开始', 'cloudflare/templates', 'https://github.com/cloudflare/templates/tree/main/d1-template', NULL, '部署方式', '需要 Cloudflare 账号和 D1 数据库。按官方说明核对绑定和数据初始化，读写与存储用量记在你的账号。', 'Cloudflare 的官方模板展示如何让 Worker 绑定 D1 数据库、执行查询并把结果作为接口返回。', '想了解 Cloudflare 上的应用与数据怎样放一起，这个模板比文档更直观。', NULL, '["Cloudflare Workers","D1","官方模板"]', '["Cloudflare"]', 1, NULL, NULL, 'active', 8);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('coolify', 'Coolify', '在自己的服务器上部署应用和数据库', 'Coolify：把应用和数据库部署在自己的服务器', 'coollabsio/coolify', 'https://github.com/coollabsio/coolify', 'https://coolify.io/docs/installation', '部署方式', '准备由你管理的服务器，确认主机资源与系统要求，按官方指南安装。', 'Coolify 连接你管理的服务器与 Git 仓库，用网页管理应用、环境变量、数据库和发布记录，接近 Heroku 式体验的自托管方案。', '需要一台你真正负责的服务器。先把备份与升级节奏定好，再往上放生产服务。', NULL, '["Docker","Linux / VPS"]', '["VPS"]', 0, NULL, NULL, 'active', 9);
INSERT OR IGNORE INTO oss_projects
  (slug, name, desc, headline, repo, repo_url, docs_url, action_label, needs, intro, view, art, tags_json, env_json, cloud, try_url, model_url, status, display_order)
VALUES
  ('infire', 'Infire', '研究 Rust 推理引擎如何让多张 GPU 分工', 'Infire：读懂多张 GPU 怎样分担长提示词', 'cloudflareresearch/infire', 'https://github.com/cloudflareresearch/infire', NULL, '查看源码', '研究用参考实现，需准备兼容的 GPU 环境与模型权重。没有适配的 Workers 部署模板。', 'Cloudflare 开源的 Rust 推理引擎研究实现，展示长提示词如何切分到多张 GPU，以及推理过程中的任务调度。它不是开箱即用的产品，而是一份可以读的工程实现。', '关心推理性能的人值得看代码和说明；只想给网站加对话框，可以从 LLM Chat 模板开始。', NULL, '["GPU","研究参考"]', '["算力"]', 0, NULL, NULL, 'active', 10);

INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('chat', '2026-12-14', 2192, 1085, 125, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":21},{"name":"CSS","pct":6},{"name":"其他","pct":7}]', '[0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0]', 55, 18, 9, '{"tag":"13.0.0","date":"2026-11-04"}', '2026-12-11');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('immich', '2026-12-14', 121526, 7878, 668, 'AGPL-3.0', 'TypeScript', '[{"name":"TypeScript","pct":56},{"name":"Dart","pct":26},{"name":"Svelte","pct":11},{"name":"其他","pct":7}]', '[24,8,90,56,85,579,109,136,106,78,87,64,138,79,103,78,115,42,39,60,66,28,49,82,230,102,95,53,190,67,100,147,46,54,75,145,37,35,54,45,157,94,52,79,120,89,81,114,88,117,51,5]', 4823, 52, 579, '{"tag":"v3.4.2","date":"2026-11-18"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('portfolio', '2026-12-14', 5176, 1862, 333, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":12},{"name":"HTML","pct":6},{"name":"其他","pct":16}]', '[1,0,1,4,8,2,2,0,2,4,6,11,0,1,14,2,2,3,1,1,0,0,0,0,0,14,6,5,2,2,1,3,6,2,2,0,0,0,5,5,0,2,1,0,0,1,0,0,1,0,0,0]', 123, 33, 14, '{"tag":"@vercel/examples-ui@2.0.4","date":"2025-12-12"}', '2026-12-14');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('phonon', '2026-12-14', 604, 76, 20, 'Apache-2.0', 'Rust', '[{"name":"Rust","pct":73},{"name":"JavaScript","pct":12},{"name":"Kotlin","pct":4},{"name":"其他","pct":11}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,17,0,11,11,0,15,1,1,1,3,3,1,0,0,0,0,1,5,17,14,66,90,108,71,64,35,18,13,30,11,46,28,20]', 701, 27, 108, '{"tag":"v0.8.5","date":"2026-12-11"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('kuma', '2026-12-14', 95579, 8956, 887, 'MIT', 'JavaScript', '[{"name":"JavaScript","pct":51},{"name":"Vue","pct":35},{"name":"TypeScript","pct":13},{"name":"其他","pct":1}]', '[38,130,151,50,19,58,19,25,32,33,25,18,5,23,1,2,24,2,33,8,7,5,24,5,8,18,6,2,2,12,2,26,7,17,23,15,16,16,14,2,1,35,7,9,50,10,27,29,26,18,2,15]', 1152, 52, 151, '{"tag":"2.5.13","date":"2026-12-01"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('ollama', '2026-12-14', 190231, 19627, 5181, 'MIT', 'Go', '[{"name":"Go","pct":78},{"name":"C","pct":15},{"name":"TypeScript","pct":4},{"name":"其他","pct":3}]', '[2,4,18,36,33,16,34,28,23,23,30,33,25,31,19,28,38,17,14,10,16,8,9,47,14,11,20,15,14,19,31,23,16,30,24,29,26,24,33,15,20,32,46,29,16,22,11,16,8,38,51,8]', 1183, 52, 51, '{"tag":"v0.40.22","date":"2026-12-05"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('kitesurf', '2026-12-14', 2876, 182, 30, 'Apache-2.0', 'TypeScript', '[{"name":"TypeScript","pct":64},{"name":"Rust","pct":26},{"name":"JavaScript","pct":6},{"name":"其他","pct":4}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,1,0,0,0,0,0,0,10,1,23,82,53,267,116,222,56,37,13]', 884, 13, 267, NULL, '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('d1', '2026-12-14', 2192, 1085, 125, 'MIT', 'TypeScript', '[{"name":"TypeScript","pct":66},{"name":"JavaScript","pct":21},{"name":"CSS","pct":6},{"name":"其他","pct":7}]', '[0,0,8,1,1,0,1,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,1,8,0,0,0,0,0,0,0,1,1,8,0,0,1,9,0,3,1,1,0,1,0,6,0,2,0,0,0,0]', 55, 18, 9, '{"tag":"13.0.0","date":"2026-11-04"}', '2026-12-11');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('coolify', '2026-12-14', 68325, 6293, 39, 'Apache-2.0', 'PHP', '[{"name":"PHP","pct":84},{"name":"Blade","pct":12},{"name":"JavaScript","pct":2},{"name":"其他","pct":2}]', '[48,84,123,63,16,20,36,32,57,118,70,125,60,150,121,63,51,96,93,39,70,79,79,172,27,58,28,81,80,45,55,7,81,208,222,74,80,118,81,183,270,222,187,411,363,357,100,198,89,88,30,26]', 5634, 52, 411, '{"tag":"v4.7.11","date":"2026-12-14"}', '2026-12-15');
INSERT OR IGNORE INTO oss_snapshots
  (slug, snapshot_date, stars, forks, issues, license, language, langs_json, weeks_json, commits, active_weeks, peak, release_json, updated)
VALUES
  ('infire', '2026-12-14', 132, 13, 0, 'Apache-2.0', 'Rust', '[{"name":"Rust","pct":78},{"name":"Python","pct":12},{"name":"其他","pct":10}]', '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,1,0,0,0,0,0,0,3,2,0,1,0,0,0,0,0,0,0]', 9, 4, 3, NULL, '2026-12-15');
