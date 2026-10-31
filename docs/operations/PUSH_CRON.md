# 通知后台调度

`20261030054737_push_scheduler_gate.sql` 与后续 `20261030102750_push_dispatch_one_use_tokens.sql` 均由 Supabase CLI 2.122.0 创建。必须依次应用；历史第一道门控现保持不发 HTTP，后续迁移提供正式的短期鉴权门控。迁移不启用发送、不创建定时任务、不包含凭据。

现有项目使用 `push_cron.sql` 部署三个任务。同名 `cron.schedule` 重复执行会更新对应任务，不调整其他任务。

| 线上 Job ID | 任务名 | 调度 | 作用 |
| --- | --- | --- | --- |
| 1 | `susu-expire-notification-polls` | 每分钟 | 按业务规则结算超时投票，写入个人消息 |
| 2 | `susu-dispatch-push-notifications` | 每分钟 | 通过门控后调用 `push-dispatch`，处理新消息和重试 |
| 3 | `susu-cleanup-observability` | 每天 GMT 19:15，即北京时间次日 03:15 | 诊断报告和投递尝试保留 30 天，通知事件及关联消息保留 90 天，失效设备保留 30 天 |

发送门控同时检查 `enabled`、真实模式、测试设备名单和三个 Vault 凭据；条件不齐时返回 NULL，不发 HTTP。`enabled=false`、`mode=NULL` 是准备完成但尚未登记真机时的状态。首次送达验收应先安装客户端并注册真机，核对厂商参数，再将明确的 Registration ID 加入测试名单、设置 `mode='test'` 并启用。用新产生的业务事件验证推送，不补发历史 held 队列；验收后才考虑 `production` 模式。不得把“生产启用前验收”误解为测试派发也必须等到送达验收结束。

Cron 以数据库角色运行；普通 App 用户、匿名角色和 `service_role` 均无权调用调度函数。`pg_net` 由平台角色拥有，线上已发现项目角色无法撤销其队列和响应表对 PUBLIC 的默认访问；本方案不依赖这些 ACL，也不宣称已撤销成功。

HTTP 头只放 `v1.<秒时间戳>.<随机 UUID>.<HMAC-SHA256>`，不放 Vault 调度密钥、供应商凭据或 service-role key。HMAC 同时绑定固定用途 `dispatch` 或 `validate-provider`，有效期最多 120 秒，最多容忍未来 5 秒。服务端 RPC 验证后原子写入私有 nonce 表，重复使用被拒绝；密钥轮换使尚未使用的旧签名也失效。nonce 保留超过有效窗口，现有清理任务移除十分钟前的使用记录。

队列读取者仍可能在短期令牌被正常请求消费前抢先使用它；令牌仅允许执行其签名用途，派发目标及内容全部从服务器业务队列读取，不能由请求传入。被抢先消费或过期的请求失败，下次 Cron 重新签名；不会泄露可长期使用的凭据。HTTP 超时为 120 秒，与发送租约匹配。不能把公开队列当作密钥存储。

检查时分别看 `cron.job_run_details` 和 `net._http_response`：Cron 显示成功只代表 SQL 或 HTTP 入队成功，不等于服务商接受，更不等于手机已收到。不要导出 HTTP 请求头或 Vault 内容。

## 凭据验收与修复上线

新鉴权迁移及 Edge Function 需先通过隔离 PostgreSQL / Node 回归，再部署真实库和函数。部署期间保持 `enabled=false`、`mode=NULL`；若过去曾将长期调度凭据放入 HTTP 头，部署后必须在服务器内重新生成 Vault 调度密钥，使此前排队或被读取的值失效，不将新值返回客户端或聊天。无需把 MasterSecret 放入 pg_net 来验收。

管理员可执行 `SELECT dorm_private.validate_push_provider('example-project');`，只返回请求 ID。该函数在发送关闭、模式为空时也可使用，签名用途固定为 `validate-provider`；普通角色与 `service_role` 均不能调用。Edge 先验证并消费令牌，再从 Vault 读取供应商凭据，只调用极光 CID 分配 GET，不领取业务队列、不发送推送、不返回 CID 或供应商原始响应。响应仅含 `valid`、固定 `code` 和可选的供应商 HTTP 状态。

`valid=true` 只说明当前凭据能调用 CID API；它不验证厂商后台通道、实际设备送达或用户已读。错误响应不携带 MasterSecret、AppKey、请求头和供应商正文。发送功能的启用仍须独立完成设备 / 厂商验收。

## 2026-10-30 线上验证

一次性鉴权迁移已应用，`push-dispatch` v2 为 ACTIVE；旧调度密钥已在服务器内轮换，当前调度队列仅使用签名令牌。管理员实际调用预检的请求 ID 为 3，HTTP 200，返回 `code=PROVIDER_CREDENTIALS_VALID`、`valid=true`，未领取业务队列、未调用推送发送 API。

三个任务均已建立。超时与门控分钟任务各已有至少 10 条成功运行记录；清理函数已手动调用无错误，首次每日 03:15 的自动执行仍待观察。超时任务正常结算两条历史过期 ACTIVE 投票并生成 held 消息，目前过期 ACTIVE 数为 0。这是正常业务结算，不能描述成启用 Cron 后原有投票状态完全未变。

当前仍为 `enabled=false`、`mode=NULL`，登记设备 0；门控调度成功时不发送 HTTP，不向供应商发送消息。合成验收宿舍、四个 Auth 用户及关联报告 / 设备已按精确清单清理，不使用日常清理函数扩大删除真实用户范围。

线上验证记录见本次交付进度；隔离数据库回归 `tests/pushScheduler.integration.sql` 保留平台式宽松 HTTP 表 ACL，使用 SQL stub 验证门控、HMAC 篡改 / 过期 / 未来 / 重放 / 用途与权限，绝不发送网络请求。`tests/dispatchHandler.test.cjs` 验证实际 Edge handler 的旧凭据拒绝、预检无派发、脱敏返回及正常派发。不要在真实项目运行集成测试 SQL。

## 2026-11-01 运行补验

北京时间 11 月 1 日 00:36 的只读巡检确认：两个分钟任务过去 24 小时各有 1,440 次 succeeded，无失败记录；日清理任务已于北京时间 10 月 31 日 03:15 自动运行成功。此前“日计划首次记录待观察”现已补验，但不把函数成功等同于未到期资料已经执行保留期删除。派发仍为 `enabled=false`、`mode=NULL`，活跃设备登记为 0，没有启用发送。详情见 [发布后巡检](POST_RELEASE_AUDIT_20261101.md)。

需要回退时执行 `push_cron.rollback.sql`，关闭发送开关并仅取消这三个精确命名的任务，保留业务数据、消息、设备和 Vault 秘密。只回退 APK 不会自动取消服务端任务。

参考：[Supabase 定时调用 Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)、[Supabase Cron](https://supabase.com/docs/guides/cron)、[Vault](https://supabase.com/docs/guides/database/vault)。
