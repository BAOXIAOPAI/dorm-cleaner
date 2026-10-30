# 通知后台调度

`20261030054737_push_scheduler_gate.sql` 由 Supabase CLI 2.122.0 的 `migration new push_scheduler_gate` 创建。它依赖此前的通知、推送迁移，只定义受限的发送调度函数；不启用发送、不创建定时任务、不包含凭据。

现有项目使用 `push_cron.sql` 部署三个任务。同名 `cron.schedule` 重复执行会更新对应任务，不调整其他任务。

| 任务名 | 调度 | 作用 |
| --- | --- | --- |
| `susu-expire-notification-polls` | 每分钟 | 按业务规则结算超时投票，写入个人消息 |
| `susu-dispatch-push-notifications` | 每分钟 | 通过门控后调用 `push-dispatch`，处理新消息和重试 |
| `susu-cleanup-observability` | 每天 GMT 19:15，即北京时间次日 03:15 | 诊断报告和投递尝试保留 30 天，通知事件及关联消息保留 90 天，失效设备保留 30 天 |

发送门控同时检查 `enabled`、真实模式、测试设备名单和三个 Vault 凭据；条件不齐时返回 NULL，不发 HTTP。`enabled=false`、`mode=NULL` 是准备完成但尚未验收设备时的状态。启用须在真实客户端注册、对应厂商通道配置及验收完成之后执行。

Cron 以数据库角色运行；普通 App 用户、匿名角色和 `service_role` 均无权调用调度函数。HTTP 使用 Vault 中独立的调度凭据；不在 Cron 命令、文档或客户端写入密钥。`pg_net` 请求超时为 120 秒，与发送器租约匹配。

检查时分别看 `cron.job_run_details` 和 `net._http_response`：Cron 显示成功只代表 SQL 或 HTTP 入队成功，不等于服务商接受，更不等于手机已收到。不要导出 HTTP 请求头，其中可能含调度凭据。

线上验证记录见本次交付进度；隔离数据库回归 `tests/pushScheduler.integration.sql` 使用本地 SQL stub 验证门控及权限，绝不发送网络请求。不要在真实项目运行该测试文件。

需要回退时执行 `push_cron.rollback.sql`，关闭发送开关并仅取消这三个精确命名的任务，保留业务数据、消息、设备和 Vault 秘密。只回退 APK 不会自动取消服务端任务。

参考：[Supabase 定时调用 Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)、[Supabase Cron](https://supabase.com/docs/guides/cron)、[Vault](https://supabase.com/docs/guides/database/vault)。
