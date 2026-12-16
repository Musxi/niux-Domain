---
type: changed
---
Align Feed admin configuration and intelligence screens with the multi-page sync, cursor reset, local review, webhook deduplication, and rate-limit contract

- 上线动作：无
- 下游影响：管理端会展示 Webhook 来源限流的 Retry-After 等待提示；不改变服务端限流策略。
