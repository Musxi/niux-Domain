# NIUX 开源情报、新闻与 GEO 方案

> 状态：方案稿，供评审；尚未排期、尚未实施。  
> 目标：复用 Band Feed 的资讯采集、整理、投递和 AI 能力，由 NIUX 建设面向开发者的开源新闻产品，并将经过筛选的公共情报用于 GEO。

## 1. 方案结论

Band Feed 作为 NIUX 的上游资讯与 AI 服务；NIUX 不再建设第二套 RSS 抓取、通用新闻去重和摘要流水线。NIUX 负责开源产品体验、内容编辑发布、GitHub/Hugging Face 项目档案、项目指标快照、新闻与项目关联，以及 GEO 产品内的情报应用。

一份 Feed 投递可以进入 NIUX 的新闻编辑流程，也可以被标记为 GEO 相关情报，或同时服务两者。它们共享来源和事实材料，但分别记录新闻发布状态与 GEO 使用状态，避免“收到 Feed 投递”被误认为“已发布新闻”或“已经被 AI 引用”。

```mermaid
flowchart LR
  S[官方博客 / RSS / 搜索 / 公开信源] --> F[Band Feed<br/>采集、归并、摘要、引用、投递]
  F -->|签名 Webhook：通知有更新| N[NIUX 同步服务]
  N -->|租户 API：拉取完整投递与变更| I[NIUX Feed 收件箱 / 原始投递库]
  I --> E[编辑审核与发布]
  E --> P[开源新闻 / 快讯]
  E --> G[GEO 公共情报索引]
  GH[GitHub API] --> C[NIUX 项目与模型目录、指标快照]
  HF[Hugging Face API] --> C
  C <--> E
  C --> P
  C --> G
  G --> GEO[站点 GEO 分析与选题建议]
  GEO -->|按任务调用| F
```

## 2. 能力边界

| 能力 | Band Feed | NIUX |
|---|---|---|
| 通用资讯源抓取 | 负责 RSS、Atom、搜索、Google News、Sitemap、JSON Wire、HTML Extract 等现有适配器 | 不复制抓取器；负责提供信源选题要求 |
| 通用资讯处理 | 负责事件归并、去重、摘要/内容生成、来源引用、冲突和生命周期信息、租户投递 | 校验并保存 Feed 的原始投递和修订版本 |
| 新闻编辑 | 不负责 NIUX 首页编排和最终公开发布 | 负责事实复核、标题摘要编辑、项目关联、审核、发布时间、撤回与公开页面 |
| 开源项目与模型 | 可提供通用资讯和 AI 处理能力 | 直接采集 GitHub 仓库与 Hugging Face 模型结构化数据；维护唯一标识、许可、部署信息和历史指标快照 |
| GEO | 提供经过租户授权的模型推理能力；可投递公开行业情报 | 负责站点扫描、用户隔离、GEO 分析和公开引用证据判断 |
| 运营配置 | Feed 后台负责平台/租户信源、来源运行、AI 通道和投递状态 | NIUX 后台负责 Feed 同步健康、内容审核、项目关联、首页编排和 GEO 情报使用 |

**不做双份管理：**RSS/搜索等 Feed 信源的创建、抓取间隔、失败重置和模型通道仍在 Band Feed 后台维护。NIUX 只显示健康状态和必要的跳转入口，不复制同一组信源管理表单。

## 3. 现有实现与需要补齐的契约

### NIUX 已有

- `src/lib/server/bandFeed.ts`：租户 API 请求、Service Binding/HTTPS 传输、`/v1/selfcheck`、`/v1/chat/completions` 和响应限额。
- `src/pages/api/admin/band-integrations.ts` 与后台 Band Integrations 面板：Feed 配置、自检和 AI 测试。
- GEO 路径已调用 `bandFeedChatCompletion`，可复用现有 AI 调用封装。
- `src/pages/api/webhooks/feed.ts`：已验签 Feed Webhook，但当前主要保存轻量通知，未拉取完整 delivery。
- `band_feed_deliveries`：已有轻量接收表，可作为迁移起点；目前不足以表达完整正文、Feed 修订、新闻编辑状态及同步游标。

### Band Feed 已有

- 租户隔离的 `GET /v1/deliveries?since=<cursor>&limit=...&lifecycle=...`，返回完整投递 `items` 和 `nextCursor`。
- Delivery 包含 `id`、`kind`、`content`、`citations`、`clocks`、`lifecycle`、`conflict`、`extensions`、`revision`。
- `POST /v1/deliveries/:id/ack` 支持 `adopted`、`rejected`、`merged`、`edited` 等消费回执。
- Standard Webhooks 当前投递的是轻量通知，包含 delivery ID、tenant ID、kind 和发布时间；适合唤醒消费方，不适合作为新闻正文来源。

### 联调前必须明确的 Feed 变更

当前 Feed `since` 游标按 `published_at + id` 翻页；`lifecycle=all` 排除 `withdrawn`，投递后发生的归档/撤回也不一定会再次出现在旧游标之后。仅靠该接口无法可靠同步所有后续修订和撤回。

建议 Feed 增加**向后兼容的投递变更流**，例如 `GET /v1/delivery-changes?since=<opaque change cursor>&limit=...`。每条变更至少返回：

- `changeId` 或可续传的变更游标；
- `deliveryId`、`revision`、`changedAt`；
- `operation`：`upsert` 或 `lifecycle_changed`；
- 当前完整 delivery，或能按 ID 拉取当前完整 delivery 的引用；
- 当前 `lifecycle`，包括 `withdrawn`。

现有 `/v1/deliveries` 保持兼容，可继续用于首次历史回填；NIUX 增量同步改用变更流。Feed Webhook 继续采用签名轻量通知，并携带事件类型和变更游标。Webhook 丢失时，定时变更流仍能补齐；重复 Webhook 和重复变更由 NIUX 幂等消化。

Feed 的投递 `kind` 目前以 `news.article` 为主。为了同一租户向新闻和 GEO 分流，优先在 delivery `extensions` 增加稳定的分类字段，例如 `productAreas: ["news", "geo"]`、`topics`、`entities` 和 `importance`；Feed 不需要为 GEO 另造一套内容格式。NIUX 入库时保留完整原始 `extensions`，未知字段不应导致同步失败。上述字段属于建议扩展，需与 Feed 仓库共同确定并做契约测试。

## 4. 目标数据流

1. **来源配置**：在 Band Feed 后台建立 NIUX 可用的开源资讯来源，按 AI、开源发布、开发者工具、安全与 GEO 相关主题分类。先用少量官方来源和可核验线索，观察实际重复率和可用率，再扩充。
2. **Feed 整理**：Feed 产出带稳定 delivery ID、revision、原始来源、引用、摘要、关键事实和生命周期的完整投递。
3. **通知与同步**：Feed 向 `POST /api/webhooks/feed` 发送签名通知；NIUX 验签后持久化通知并触发同步。独立定时同步器持续读取变更游标，补齐 Webhook 丢失或处理失败的变更。
4. **幂等落库**：NIUX 以 `(feed_tenant_id, delivery_id)` 唯一定位 Feed 交付，以 revision 只接受新版本；保存原始 JSON、来源引用、更新时间和同步状态。重复版本不重复生成文章。
5. **新闻编辑**：运营人员把投递新建为新闻草稿、合并进已有报道或标为不采用；可人工核验、编辑摘要和标题，关联一个或多个项目/模型，再预览发布。
6. **GEO 分流**：编辑或规则将公共投递标为 GEO 候选；通过审核后，进入公共主题情报索引，供相关 GEO 分析提供背景或形成选题建议。情报显示来源与时间，不作为站点被 AI 引用的证据。
7. **回执**：NIUX 对 Feed ACK 表达真实消费结果：投递进入产品使用流程后记录 `adopted`；合并记录 `merged`；明确不采用记录 `rejected`；编辑后的各 revision 可记录 `edited`。回执成功与否单独记录并可重试，不能阻断已保存的 NIUX 内容。
8. **修订与撤回**：收到 Feed 新 revision 时保留原始版本并提示审核；收到撤回时停止新增公开展示并生成运营任务，保留审计记录。是否立即下架已发布文章按明确的撤回策略执行，不能静默覆盖编辑稿。

Webhook 返回成功的前提是签名和结构校验完成、通知已持久化；不要在收到请求后立即返回成功、再用不可恢复的内存任务处理。同步任务与回执需要持久状态、重试次数、最后错误和管理员可见的重试入口。

## 5. 建议的数据模型

先新增表，不直接把新闻正文塞入 GEO 项目表或社区帖子表。现有 `band_feed_deliveries` 采用增量迁移扩展或迁移为等价结构，实施前按实际 D1 状态核对。

| 表 | 职责 | 关键字段建议 |
|---|---|---|
| `feed_sync_state` | 每个 Feed 租户的变更游标和运行状态 | `tenant_id`、`cursor`、`last_success_at`、`last_error`、`lease_until` |
| `band_feed_deliveries` | Feed 原始投递与修订账本 | `delivery_id`、`revision`、`lifecycle`、`kind`、`extensions_json`、`delivery_json`、`received_at`、`sync_status`、`ack_status` |
| `open_news_articles` | NIUX 编辑后的公开故事 | `id`、`slug`、`status`、`title_zh/en`、`summary_zh/en`、`body_zh/en`、`published_at`、`updated_at`、`editor_id` |
| `news_article_deliveries` | 一个故事合并多个 Feed delivery；一个 delivery 最多进入一个主故事 | `article_id`、`delivery_id`、`revision`、`relation` |
| `intelligence_entities` | GitHub 仓库和 Hugging Face 模型的公共档案 | `provider`、`external_id`、`slug`、`name`、`license`、`homepage_url`、`metadata_json` |
| `news_article_entities` | 新闻与项目/模型的多对多关系 | `article_id`、`entity_id`、`relation`、`verified_by` |
| `entity_metrics_daily` | 项目与模型每日可比快照 | `entity_id`、`metric`、`value`、`captured_at`、`source` |
| `geo_intelligence_links` | 已审核公共情报与 GEO 主题/实体的映射 | `delivery_id` 或 `article_id`、`topic`、`relevance`、`status`、`reviewed_by` |
| `intelligence_audit_log` | 编辑、发布、撤回、关联和 Feed 回执操作 | `actor_id`、`action`、`object_type`、`object_id`、`details_json`、`created_at` |

所有 Feed 原始投递都与公开新闻稿分离。删除或撤回原始 Feed 投递不应破坏审计信息；新闻编辑内容变更必须记录操作者与时间。

## 6. 后台管理信息架构

后台新增一级入口 **「开源情报」**。桌面端以列表加详情侧栏为主，常用状态和操作在首屏可见；移动端改为单列列表与独立详情页。总览数字需能点击进入对应筛选结果，不展示没有数据来源的“热度分”。

| 页面 | 首屏回答的问题 | 核心内容与操作 |
|---|---|---|
| **情报总览** `/admin/intelligence` | Feed 与编辑流现在是否正常，哪里需要处理？ | 最近成功同步时间、游标滞后、待审核数量、失败投递、待重试 ACK、Feed 自检状态；问题项旁提供重试或查看入口 |
| **Feed 收件箱** `/admin/intelligence/inbox` | 新收到哪些可用材料？ | 按主题、语言、时间、来源、Feed 生命周期、同步状态和 GEO/新闻用途筛选；列表显示标题、摘要、来源数、重复/冲突提示和 revision |
| **投递详情** | 这条材料是否可信、如何处理？ | 原文与 Feed 摘要分栏；逐条引用可打开；显示关键事实、捕获/发布时间、冲突、修订历史和原始 Feed ID；操作为建草稿、合并、忽略、GEO 候选、重试同步 |
| **新闻稿件** `/admin/news` | 哪些内容在草稿、审核、已发布或已撤回？ | 草稿/待审/定时/已发布/已撤回视图；标题、摘要、正文、SEO 元信息、双语预览、关联项目、发布时间、作者；支持预览、发布、定时、下架 |
| **项目与模型** `/admin/projects` | 关联对象的资料和数据是否可信、是否过期？ | GitHub/HF ID、主页、描述、许可证、语言/任务、运行方式、环境要求、数据时间；关联新闻；指标快照历史；标出未核实字段 |
| **GEO 情报** `/admin/geo-intelligence` | 哪些公开动态适合用于 GEO 背景或选题？ | 按主题和实体查看候选；显示 Feed 来源、审核状态、关联文章；批准进入公共情报索引、忽略、设过期时间 |
| **Feed 接入状态**（设置页子页） | NIUX 是否可靠连上 Feed，故障如何恢复？ | 保留现有 `/v1/selfcheck` 和 AI 测试；展示 Feed tenant/site、所需 scope、变更游标、最后成功时间、Webhook 验签/最近事件、队列积压、ACK 失败、同步/回执重试按钮；密钥仍掩码且不回显 |

### 新闻编辑状态

`inbox → draft → review → scheduled/published → withdrawn`；不采用的投递在 Feed 收件箱标记为 `rejected`，不创建公开稿件。状态转换记录编辑者、时间和理由。Feed 的 `active/archived/withdrawn` 是上游生命周期，不能与 NIUX 编辑状态共用一个字段。

### 总览指标口径

- **同步延迟**：当前时间减去 Feed 最近成功变更同步时间。
- **待审核**：NIUX 编辑状态为 inbox/draft/review 的数量。
- **失败投递**：最近同步失败且超过重试窗口的唯一 delivery 数。
- **关联率**：在有项目/模型关联空间的已发布故事中，至少关联一个经核实实体的比例；只标注时间窗口和分母。
- **Star/下载增量**：使用实际相隔窗口的有效快照计算；缺样本显示“暂无”，不把首次采集值当增量。

## 7. 用户端和首页

V6 评审稿继续作为布局起点：桌面左侧是有来源的头条和精选项目，右侧保留常驻查域名；手机优先给查域名和市场/管理入口，再呈现头条。新闻内容不可用时，域名查询、原有业务入口和 GEO 入口仍可独立使用。

建议公开路径：

- `/news`：按 AI、开源发布、开发工具、安全与社区动态筛选的头条/快讯列表。
- `/news/[slug]`：编辑稿、更新时间、原始来源和引用、关联仓库/模型、讨论与纠错入口。
- `/projects`：项目与模型目录，按场景和运行方式筛选；明确区分 GitHub Star、HF 下载量、部署实测与编辑推荐。
- `/projects/[provider]/[slug]`：项目/模型档案、许可证、官方入口、相关新闻、数据快照和最后核验时间。
- 首页精选：最多一条主头条、少量分类快讯和精选项目；首发数量由两周采集/编辑数据决定，不先写死“每日 30 条”或 AI 占比。

新闻卡片至少展示发布时间、原始来源、内容类型和是否关联项目。打开原始来源永远可达。项目部署按钮分为“官方文档/官方模板/NIUX 实测”，只有留有环境、日期和访问证据的项目才能标为实测。

## 8. GEO 如何复用 Feed

Feed 服务 GEO 有两种入口，必须分别计量和展示：

1. **按需 AI 推理**：继续通过现有 `bandFeedChatCompletion` 封装调用 Feed 模型，用于允许的分析/整理任务；记录模型组、延迟、错误码和用量/额度，不把模型回复当作外部平台的引用证据。
2. **公共情报上下文**：从已审核的 Feed 投递或 NIUX 新闻/项目库中，按主题、实体和时间检索少量相关材料，为 GEO 报告添加带链接和日期的背景信息。上下文条目应可追溯来源，也可被管理员撤销或过期。

客户专属数据与公共新闻情报分层：租户私有 URL、未公开页面正文、登录信息、DNS 凭证和其他客户数据不得进入共享新闻/公共情报索引。向 AI 发出 GEO 请求时，发送最少且必要的内容；不得发送密钥或会话数据。基于公共情报的“趋势/选题建议”应标为建议。只有固定的无品牌问题、同一联网模型返回可核验目标站来源，才可记录为 GEO 引用命中；Feed 摘要、品牌提及、技术分数和模拟结果都不等同于引用命中。

## 9. 权限、隐私与可靠性

- 使用专属 NIUX Feed tenant/site；运行时 Token 采用最小 scope：读取 delivery、写 ACK、执行允许的 AI 调用。信源和租户配置只由 Feed 管理后台管理。
- Webhook 按 Standard Webhooks 验签并限制时间窗口；以 webhook event ID 和 delivery ID 分别去重，D1 唯一约束为准，不能依赖内存 `Map` 做持久幂等。
- 游标只在一页变更全部持久化后推进；每页事务边界、重试和重复投递行为应有测试。失败不得静默降级成“同步正常”。
- Feed API、Webhook、AI 调用分别展示状态。Feed 健康接口 200 不等于 NIUX tenant token、自检、delivery 拉取和 AI scope 都正常。
- 摘要和引用按不可信外部内容处理；输出页面转义、限制长度、清理可执行标记并校验外链协议；拒绝 SSRF/内部地址回连。
- 对撤回、来源失效、版权投诉和事实纠错提供运营处置路径；保留编辑审计。

## 10. 分期实施

### 阶段 0：Feed 契约与样本验证

- 在 Band Feed 开发/测试租户接入有限信源，真实检查两周的重复率、有效引用、可用率和主题覆盖；只用样本数据做验收，不提前承诺日更量。
- 双仓确定 `productAreas/topics/entities` 元数据约束、Delivery revision 规则、变更游标接口、Webhook 通知内容、撤回传播和 ACK 语义。
- 用脱敏测试投递验证中文/英文、缺封面、多个引用、重复聚类、正文截断、修订和撤回。

**阶段验收：**NIUX 可以恢复游标后完整拉取一批投递；重复通知不会重复入库；Feed 修订和撤回有可恢复的变更记录。

### 阶段 1：NIUX 接收闭环与运营收件箱

- 新增 D1 迁移（迁移编号在当前 `005` 定稿后确定），建立 sync state、delivery revision 和审计数据。
- 完成 Webhook 持久接收、变更同步器、游标续传、Feed ACK outbox、失败重试与管理员自检。
- 新增 `/admin/intelligence`、`/admin/intelligence/inbox` 和投递详情，先支持审核、忽略、合并、GEO 标记。
- 定时执行由独立的受控 Cloudflare Worker/调度任务负责，绑定 NIUX D1 并调用 Feed API；若部署形态确定支持可靠定时事件，也可采用同一实现中的 Scheduler。不要把浏览器打开页面作为唯一同步触发器。

**阶段验收：**Feed 暂停后恢复能补齐；连续重复投递只生成一条记录；Webhook 丢失能由游标任务补齐；同步错误在后台可见且可重试；ACK 失败不丢内容。

### 阶段 2：新闻编辑与公开发布

- 新增新闻稿、delivery 关联、审核状态和发布审计表/API。
- 新增新闻编辑器、预览、发布/定时/撤回和中英文入口。
- 首批上线经过人工核实的精选内容，不开放未经审核的 Feed 自动发布。

**阶段验收：**从 Feed 投递到已发布故事全程可追溯到 delivery ID 和来源；撤回可及时隐藏；无引用、无标题或有明显冲突的投递不能直接发布。

### 阶段 3：项目/模型目录和首页接入

- NIUX 直接采集 GitHub 与 Hugging Face 的公开结构化档案和每日指标快照。
- 新闻编辑器可按 provider + external ID 关联项目/模型；同名项目不自动绑定。
- 上线 `/news`、`/projects` 与 V6 首页精选模块；验证桌面和手机上的新闻/域名两类主路径。

**阶段验收：**许可证和数据更新时间有明确显示；指标变化使用可比快照计算；项目链接、官方部署入口和来源数据可核对。

### 阶段 4：GEO 情报消费

- Feed delivery 与公共情报主题建立可审核映射。
- GEO 分析仅检索审核通过、未撤回、在有效期内的情报；保留引用、时间和数据用途提示。
- 继续把站点技术扫描、实时盲测和引用证据作为独立结果，不由新闻信号替代。

**阶段验收：**情报可追到 Feed 来源和原文；撤回/过期内容不会继续出现在新报告；租户之间无数据串读；AI 结果与真实引用命中有明确区分。

## 11. 关键测试清单

- Feed delivery 初次投递、同 revision 重发、新 revision、归档、撤回、未知扩展字段。
- Webhook 签名错误、超时/过期、重复 event ID、重复 delivery ID、有效签名但无效 JSON。
- 同步任务在分页中断、写库成功但 ACK 失败、Feed 短暂不可达、游标损坏时的恢复。
- 一条 delivery 创建草稿、多条 delivery 合并为故事、同一项目多篇相关新闻、错误关联撤销。
- 无许可信息、许可证变更、HF 下载快照缺样本、Star 回落、跨日/跨时区边界。
- 编辑权限与只读权限；发布、撤回、忽略和 ACK 操作留审计。
- 公共 GEO 情报过滤和租户隔离；私有站点信息不会混入公开索引。
- 首页桌面/手机布局、空状态、Feed 故障状态和域名服务独立可用。

## 12. 默认决策与待评审项

建议先按以下默认值推进契约评审：

1. **一个 NIUX Feed tenant，两个用途标签**（`news`、`geo`），不为新闻另建第二套抓取服务；若 Feed 的租户配额/授权必须隔离，再拆 tenant。
2. Feed 负责来源采集、通用整理、去重和 AI 能力；NIUX 保留最终编辑发布权。
3. Feed 投递默认进入人工收件箱，不自动公开；GEO 只读取单独批准的公共情报。
4. GitHub/Hugging Face 结构化采集与快照归 NIUX，新闻和项目以稳定唯一 ID 关联。
5. V6 继续作为首页布局基线；桌面新闻与查域名并列，手机查域名优先，不先锁定新闻日更数量和栏目比例。
6. 首期只需要确认一个技术前置：Feed 是否接受增加“delivery change feed + lifecycle 变更可续传”的契约。如果暂不增加该能力，NIUX 只能做到新投递近实时消费，不能承诺修订/撤回全量可靠同步。

## 13. 相关实现与设计资料

- NIUX Feed 客户端：`src/lib/server/bandFeed.ts`
- NIUX Feed 配置与租户凭证：`src/lib/server/bandConfig.ts`
- NIUX Feed 管理 API：`src/pages/api/admin/band-integrations.ts`
- NIUX Feed Webhook：`src/pages/api/webhooks/feed.ts`
- NIUX 当前投递表：`db/schema.sql` 中 `band_feed_deliveries`
- V6 首页需求与布局评审：`/Users/Musxi/.codex/visualizations/2026/12/12/01a26b33-bc32-73a0-9dd7-80875f9f0b9e/niux-morning/v6/requirements.md`
- Band Feed delivery API：`../feed-api-band/src/api/routes/v1-deliveries.ts`
- Band Feed delivery 契约：`../feed-api-band/src/contracts/delivery.ts`
- Band Feed Webhook 通知：`../feed-api-band/src/pipeline/webhook-sender.ts`
