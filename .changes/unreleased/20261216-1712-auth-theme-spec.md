---
type: changed
---
接入 auth ThemeSpec v1 配置主题，统一登录/控制台语义色、圆角、字体与禁用/焦点/错误态，并补充 9 组契约向量测试。

- 上线动作：无（现有主题写入会经 `validateThemeSpecForWrite` 严格校验，沿用 admin 配置通道）
- 下游影响：无（未修改 auth 仓库；`@band-auth/js/theme` 发布后可直接替换本地同契约解析器）
