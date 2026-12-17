# NIUX 前端组件与交互工程化规范

本规范定义 NIUX 平台全站（前台、用户控制台与管理后台）的标准化 UI 原语、表单按钮配对、未保存状态保护、反馈分级、弹窗兼容策略与三层自动化测试门禁。

---

## 1. 标准 UI 组件库 (`src/components/ui/`)

所有页面与业务弹窗必须复用标准组件原语，禁止各页面手写不同步的原生弹窗或按钮变体：

| 组件 | 文件路径 | 核心职责与约束 |
| :--- | :--- | :--- |
| **Button** | `src/components/ui/Button.astro` | 统一 4 种变体（`primary` / `secondary` / `danger` / `ghost`）与 3 档尺寸（`sm` / `md` / `lg`）；强制 `whitespace-nowrap shrink-0`、默认 `type="button"`、内置 `[data-btn-spinner]` 加载态与 `focus-visible` 键盘焦点环。 |
| **Alert** | `src/components/ui/Alert.astro` | 统一 4 种语义（`info` / `success` / `warning` / `error`）；使用 1px 细边框（禁止厚重的 `border-l-4`）、图标+标题+正文的语义配对、自动映射 `role="alert"` / `role="status"` 与 `aria-live`，支持可关闭按钮 `[data-dismiss-alert]`。 |
| **FormActionBar** | `src/components/ui/FormActionBar.astro` | 统一表单操作栏 `[data-form-action-bar]`：左侧展示未保存状态提示 `[data-dirty-indicator]`，右侧固定采用 **「左：取消/重置 (`secondary`) + 右：主操作/危险确认 (`primary`/`danger`)」**。 |
| **Modal** | `src/components/ui/Modal.astro` | 全站唯一业务弹窗原语 `[data-modal-backdrop][data-ui-modal]`；兼容 Safari 14 / macOS 11+，三段式结构（标题栏 + 可滚内容区 + 页脚操作区），内置 `role="dialog"`、`aria-modal="true"`、`aria-labelledby`、`Escape` 关闭、焦点恢复与 `dirtyGuard` 脏关闭拦截。 |
| **ConfirmModal** | `src/components/ui/ConfirmModal.astro` | 全局高危/二次确认弹窗 `#niux-confirm-dialog`（`role="alertdialog"`），通过 `confirmDialog(...)` 异步调用，固定配对取消与主确认按钮。 |
| **EmptyState** | `src/components/ui/EmptyState.astro` | 统一空列表与无结果占位 `[data-ui-empty-state]`，提供图标、标题、说明及可选操作插槽。 |

---

## 2. 弹窗与反馈分级决策矩阵

| 交互场景 | 标准实现 | 禁止做法 |
| :--- | :--- | :--- |
| **异步成功 / 轻量状态变更** | `showToast(msg, 'success' \| 'info', durationMs)`（右上角堆叠，最多 4 条，支持手动关闭与悬停暂停计时） | 阻塞式确认框、`window.alert` |
| **表单校验错误 / 接口提交失败 / 权限受限说明** | 表单内 `<Alert variant="error" />` + `showInlineAlert(...)`，按需辅以 `showToast` | 仅靠短暂消失的 Toast 提示表单错误 |
| **危险操作 / 删除 / 强删 / 放弃修改确认** | `await confirmDialog({ title, message, confirmLabel, cancelLabel, danger })` | `window.confirm`、`window.prompt` |
| **业务表单弹窗 / 搜索结果弹窗 / 登录弹窗** | `<Modal id="..." title="..." dirtyGuard={true}>` + `openModal()` / `closeModal()` | 原生 `<dialog>` 与 `.showModal()`（Safari 14 不兼容） |

---

## 3. 按钮配对与未保存变更保护规范

1. **右侧对齐双按钮原则**：
   - 所有保存、提交、配置类表单和弹窗底部**必须**使用 `<FormActionBar />`（或行内编辑场景下带 `data-form-action-bar` 的配对操作组）。
   - 按钮顺序统一为 **左：取消 / 重置 (`secondary`)**，**右：保存 / 确认 (`primary` 或 `danger`)**。
   - 同一表单操作栏内最多只允许 1 个主操作按钮。
2. **脏状态追踪 (`attachFormGuard`)**：
   - **页面级配置表单**（如 `/admin/settings`、`/settings/[id]`、`/register/[domain]`、`/admin/users` 行内编辑）：
     - 初始状态「重置 / 还原」按钮禁用；发生输入或选择变更后自动点亮并显示「有未保存的更改」提示。
     - 点击重置立即恢复至上次保存基线并清除内联错误提示。
     - 切换配置标签页（`/admin/settings`）、点击导航链接或关闭标签页（`beforeunload`）时自动触发 `confirmDiscardIfDirty()` 二次确认。
     - 接口保存成功后调用 `guard.commit()` 刷新基线。
   - **弹窗内表单**（设置 `pageScope: false` 与 `dirtyGuard={true}`）：
     - 打开或回填编辑数据后立即调用 `guard.commit()` 建立基线。
     - 用户修改表单内容后点击「取消」、关闭按钮、蒙层或按 `Escape`，`closeModal()` 自动拦截并弹出「放弃未保存的更改？」确认框。
     - 表单提交成功后调用 `closeModal(id, { force: true })` 直接关闭。
3. **异步防连点与加载反馈 (`setButtonLoading`)**：
   - 所有发起写请求的提交按钮必须在请求期间调用 `setButtonLoading(btn, true, '保存中...')`，在 `finally` 中恢复。
4. **预览环境刷新兼容**：
   - 严禁在业务脚本中直接调用 `window.location.reload()`（会导致无 Cookie 嵌入式预览丢失 Bearer 会话）；必须使用 `navigateWithPreviewSession(window.location.href, { forceReload: true })`。

---

## 3.1 标准化入口按钮与可点击卡片规范

1. **面板标题栏 / 工具栏跳转入口统一用图标按钮**：
   - 面板标题栏、区块标题右侧的二级跳转（进入完整项目库、查看全部头条、展开面板等）必须使用标准方形图标按钮：`28px × 28px`、`1px solid var(--line)` 边框、`var(--viz-bg)` 背景、`7px` 圆角、`15px` 线性图标（跳转用 `nx-next`，外链用 `nx-external`）、hover 使用 `var(--nav-active-bg)` + `var(--accent)` 描边与图标色（Demo 对应 `.panelIconLink`，生产落地同步为正式组件）。
   - 必须同时提供 `aria-label` 与 `title` 说明目标（如「完整项目库」），保证图标按钮可被读屏与悬停识别。
   - **禁止**在面板/标题栏出现「完整项目库 →」「全部头条 →」这类「长文案 + 箭头」的文字链接；此类场景没有足够空间时一律收敛为图标按钮，或用标准主按钮（`Button` 语义）明确展示操作。
2. **卡片整块可点击**：
   - 列表行与块状卡片整卡作为点击区域时，容器使用 `data-nx-detail` + `tabindex="0"` + `aria-label`，并支持 `Enter / Space` 触发同一动作；卡片 hover / `focus-visible` 必须有可辨认反馈。
   - 内部独立操作（灯箱缩略图、收藏、配域名、测 GEO、外链）必须先于整卡点击处理并阻止冒泡，避免误触发详情；**禁止**用 `<button>` 包裹其他 `<button>`（整卡用 `article` / `div` 承载，而非按钮元素）。
3. **例外与允许保留的文字箭头**：
   - 流程步骤卡片的 CTA 文案（如 `stepGo`）、表单内联辅助链接（如 `svcLinks`）、正文内的文字跳转可以保留，但不应出现在面板标题栏；抽屉/弹窗内的动作入口优先用标准按钮（`Button` 或 `nx-act`）而非「… →」文字。
   - 扫描结论（2026-12-17）：生产 `src/components/terminal/HomeTerminalView.astro` 的「全部头条 →」、Demo 首页旧的「进入完整项目库界面 →」、`/news` 项目库索引的「完整项目库 →」属于需整改项；Demo 已改为图标按钮，生产首页改版落地时一并移除。`svcLinks` 与 `stepGo` 保留。

---

## 4. 三层自动化测试与质检门禁

| 层级 | 命令 | 脚本 | 覆盖范围 |
| :--- | :--- | :--- | :--- |
| **核心域逻辑单测** | `npm run test:core` | `scripts/verify-core.ts` | 域名/IP/URL 校验、防循环跳转、HMAC 会话签发与防篡改、CSRF 校验、D1 Schema 校验 |
| **L1 静态组件规范门禁** | `npm run test:ui` | `scripts/verify-ui-standards.ts` | 禁止 `<dialog>` / `.showModal()` / `window.alert\|confirm\|prompt` / 业务页 `window.location.reload()`；强制 `<button type=...>`、弹窗 ARIA 与关闭按钮、标准组件原语存在性、全站保存表单与弹窗 `FormActionBar` 配对覆盖率 |
| **L2 客户端交互控制器单测** | `npm run test:unit` | `scripts/verify-ui-unit.ts` | `ToastQueueManager`（最多 4 条淘汰、手动关闭、悬停暂停/恢复、`aria-live` 分级）、`FormDirtyTracker`（快照对比、改回原值自动恢复干净态、重置与芯片数组状态）、`ModalStateMachine`（弹窗栈、脏关闭拦截、确认弹窗优先与焦点恢复） |
| **L3 核心流程与 DOM 契约 E2E** | `npm run test:e2e` | `scripts/verify-e2e.ts` | 针对本地运行中服务（`http://localhost:3000`）：无 Cookie 预览登录 + Bearer SSR 水合 + 篡改 Token 401 拦截；全站前台/用户/后台路由渲染契约检查（零 `<dialog>`、标准弹窗/操作栏/提示组件、后台 JSON 数据种子完整）；配置读写与非法 DNS 参数 400 校验；缓存穿透脚本（`&_niux=...&lang.ts`）合法 JS 编译校验 |

完整本地质检入口：

```bash
npm test          # 执行 核心逻辑 + L1 静态规范门禁 + L2 交互单测
npm run lint      # TypeScript 类型检查
npm run build     # Astro 生产构建校验
npm run test:e2e  # 针对运行中服务执行 L3 端到端集成测试
```
