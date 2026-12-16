---
type: changed
---
对齐 Auth 1.0.0 登录形态（hosted/custom 与 loginUiMode）及端点登记说明、Feed 1.0.0 /v1/selfcheck 平台版本与额度信息，并清理公开登录、GEO、帮助指南与举报页面中的服务商名称或旧大写品牌，统一可见品牌为 NiuX；修复保存 Feed 配置后 badge 更新的客户端脚本引用错误

- 上线动作：无（Auth 应用控制台需确认 Redirect URI、Post Logout Redirect URI、Back-Channel Logout 已登记；/t/ 兜底 Issuer 仅支持 hosted）
- 下游影响：公开认证、GEO、帮助指南与举报页不再出现第三方服务商名称，可见品牌统一为 NiuX；管理后台 Band 生态接入页补充 Post Logout Redirect URI 与 /t/ 兜底路径限制提示，Feed 自检显示平台版本、额度、来源数与建议。
