# 已有数据库的小范围迁移

`docs/DATABASE.sql` 只用于空库，不要在现有 Supabase 上重跑。

## 20261030：一次性调度鉴权与 Cron（真实 Supabase 已部署）

- CLI 生成的迁移依次为 `supabase/migrations/20261030054737_push_scheduler_gate.sql`、`supabase/migrations/20261030102750_push_dispatch_one_use_tokens.sql`。必须应用后续一次性鉴权迁移；第一道历史门控的当前源码保持不发送 HTTP，避免只部署旧门控时把长期凭据入队。
- 平台管理的 `pg_net` 表 PUBLIC ACL 无法由项目角色有效撤销，方案不依赖其保密性。HTTP 仅放最长 120 秒、绑定 `dispatch` / `validate-provider` 用途、原子消费 nonce 的 HMAC；原 Vault 调度密钥已在服务器内轮换，旧值失效。
- `push-dispatch` v2 ACTIVE，真实 `validate_push_provider` 预检请求 ID 3 返回 HTTP 200 / `PROVIDER_CREDENTIALS_VALID` / `valid=true`。该路径只做 CID GET，不需要启用派发或设定设备白名单，不领取业务队列，不返回 CID / 密钥 / 供应商正文。
- 三个 Cron 已上线：ID 1 每分钟超时结算，ID 2 每分钟门控派发，ID 3 每日 `15 19 * * *` GMT（北京时间 03:15）清理。两个分钟任务已有至少 10 次成功记录，清理入口已手动执行成功；日计划首次记录仍需继续观察。
- Cron 后按既有业务规则结算两条历史超时 ACTIVE 投票并生成 held 消息，当前没有过期 ACTIVE；“迁移不改原数据”的比对是在正常业务调度开始前完成，不代表调度不改变应结算的业务状态。
- `tests/pushScheduler.integration.sql` 在真实隔离 PostgreSQL 中验证迁移重复应用、篡改 / 过期 / 重放 / 用途 / 密钥轮换、权限、门控和新版回退。不能在真实项目执行该集成测试 SQL。当前真实派发仍为 `false`、模式为空、登记设备 0，不等于手机后台通知已完成。
- 运维与精确回退见[调度说明](../operations/PUSH_CRON.md)。回退只停发送 / 上传和相应 job，兼容新旧 authorizer 签名，不恢复不安全的长期 Bearer，也不删除用户消息和业务数据。

## 20261030：推送发送与诊断报告（真实 Supabase 已部署，发送关闭）

- 顺序：先执行 `20261029_notification_foundation.sql`，再执行 `20261030_push_delivery.sql`；只在已有库备份和隔离 PostgreSQL 回归通过后应用，不重新运行 `DATABASE.sql`。
- 新增私有设备登记、发送配置、尝试记录及诊断报告；设备与当前 Auth 绑定，换机和身份重绑撤销旧路线。派发 RPC 仅供 `service_role`，客户端只能登记 / 注销自己的设备并主动上传白名单日志。
- 发送租约、有限重试、固定供应商请求及绑定版本避免重复派发和串身份。未配置供应商或关闭发送时不会伪造成功，启用时不重放历史 `held` 队列。
- 报告再次校验字段、大小、时间及安全栈，上传幂等并限流；私有资料、MasterSecret 和调度密钥不进入迁移文件。报告与尝试记录保留 30 天、通知事件保留 90 天；每日清理 job 已配置，函数已手动验证。
- `tests/pushDelivery.integration.sql` 由一次性 PostgreSQL 回归调用，覆盖权限、重试、换机、租约和日志验证；不得在真实项目执行此测试 SQL。
- 2026-10-30 已部署至 `example-project`，当前 `push-dispatch` 为 v2 ACTIVE，发送开关仍为 `false`、模式为空。RLS、个人消息 Realtime、设备 RPC 与日志上传已用全新合成身份在真实项目验收；实体手机推送尚未验收。
- 回退先取消准确的发送 / 清理 Cron job，再执行 `20261030_push_delivery.rollback.sql`。脚本停派发与上传，保留消息、设备、报告及业务数据，继续允许注销和重绑时撤销旧设备；若同时撤回消息基础，再执行基础回退。

## 20261029：通知基础（2026-10-30 已部署至真实 Supabase）

- `20261029_notification_foundation.sql` 新增事务事件、个人消息和暂缓发送的 Outbox；不回填历史提醒。
- 现有投票和履约增加用于记录裁决原因与操作者的列，事务触发器不会改动当前投票门槛或轮值规则。
- `tests/notifications.integration.sql` 由原数据库回归调用，验证隔离、重复完成、直接通过、超时、回滚和换机失效。
- 个人消息按当前 Auth 对应成员隔离；本人已读采用事务 RPC，普通操作的自身回声保留记录但不弹提醒，直接通过不给短暂投票邀请。
- 已按[实施记录](../RELEASE_AND_NOTIFICATION_PROGRESS.md)完成受限数据库快照和本机 `0600` 数据 / 函数 / 目录备份；Cron 开始结算前原有八张业务表逐项相等。备份位置为 `dorm_backup_20261030_pre_push` 及被 Git 忽略的 `dist/backups/20261030-pre-push-*.json`，不要把含凭证的备份提交仓库。
- 新增能力已通过全新合成用户的真实 SDK 验收，没有重新绑定原有成员。合成宿舍、四个 Auth 用户及关联报告 / 设备已按准确 ID 清单删除，目标无剩余；原有宿舍 8 间、成员 16 人。不对真实用户执行回归 SQL。
- 回退脚本停用新增触发器并保留消息，避免为回滚删除用户数据。

## 20261029：新寝室不预置任务

- 迁移：`20261029_empty_new_dorm.sql`，只替换私有 `join_or_create_dorm` 函数，删除创建时插入默认任务的分支语句。
- 不删除或更新现有任务、轮值、打扫记录或成员；已有默认任务也保留。
- 用 `CREATE OR REPLACE` 保留原函数授权，身份、PIN 校验和宿舍隔离逻辑不变。
- 执行前导出受影响函数的 `pg_get_functiondef`，与回滚文件的函数体核对并保存；需要数据迁移时还必须另行完整备份数据库。
- 行为回滚：`20261029_empty_new_dorm.rollback.sql`，只恢复以后建寝室时的预置行为，不改变已有寝室。
- CI 在一次性 PostgreSQL 上模拟旧函数、保留旧寝室任务和轮值，执行两次迁移以验证幂等与权限，再验证新寝室空任务及完整业务流程。此测试库不能指向真实 Supabase。
