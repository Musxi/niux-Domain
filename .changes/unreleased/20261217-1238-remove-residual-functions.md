---
type: fixed
---
移除仓库根残留的 functions 目录，避免 wrangler pages deploy 在打包阶段因失效的 bootstrap 引用而中断生产部署
