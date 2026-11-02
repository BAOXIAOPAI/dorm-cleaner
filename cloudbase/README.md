# CloudBase 迁移验证

目标是上海 PG 测试环境 `susu-example-project`。阶段 A 的两部手机/两种网络稳定连接已由用户确认；阶段 B 的核心业务、消息、诊断和设备登记结构已部署并跑通合成业务。原生产数据仍由原后端承担，正式切换尚未执行。

实施、实测差异、手机验收和 APK 来源见 [进度记录](../docs/operations/CLOUDBASE_MIGRATION_PROGRESS_20261101.md)。

**当前交付（2026-11-03）：** 0.3.7 / build4 已发布，服务端发送已开启，极光华为通道已启用、WORK 分类已获批。真实设备通知验收仍待完成，荣耀 / vivo 厂商通道未接通。最新状态以 [当前交接入口](../CURRENT_STATE.md)和 [0.3.7 交付记录](../docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)为准；阶段 A/B 文档保留其当时的验收结果。

## 文件与操作边界

- `migrations/` 与 CloudBase MCP 远端版本历史一一对应；新变更使用新的 14 位 UTC 版本和 `managePgDatabase(applyMigration)`，不要改写已成功应用的 SQL。
- `20261101070000` 创建合成私有表、bcrypt PIN 和公开受鉴权 RPC；`20261101071000` 加入无敏感字段的会话能力查询；`20261101072000` 根据实际匿名 JWT 契约修正校验。
- `20261101075200` / `01` / `02` 分别适配核心业务及成员绑定、个人消息与合并同步、设备登记与脱敏诊断。`scripts/prepare-cloudbase-business.cjs --check` 检查与已评审状态机的适配输出一致；已应用的版本不再覆盖修改。
- `20261101082500` 固定诊断提交时的成员 ID，避免稳定安装身份切换成员后丢失历史归属；既有记录不猜测回填。
- `20261101101000` 根据三机反馈取消新成员自动进入已有任务，新增舍长显式选人和立即改派 RPC，保留原接口契约；资格和门槛仍冻结，只有明确改派可改变进行中的责任人。详见 [自主排班验收记录](../docs/operations/CLOUDBASE_MANUAL_ROSTERS_20261101.md)。
- `20261101111500` 增加服务器消息派发队列与低频维护入口。发送函数、30 天凭证和 15 分钟 timer 已接通，极光真实预检通过；0.3.7 已开启发送，真实设备需用户同意后登记。初期关闭状态见 [通知准备记录](../docs/operations/CLOUDBASE_NOTIFICATIONS_20261101.md)，后续交付见上方最新记录。
- `20261101113900` 增加私有维护成功时间，无需另开日志服务即可核验 timer；首次自动执行已在 19:41 实测。
- `rollback/` 只用于人工移除本轮合成验证对象。先核对/保留验收证据，再移除 session_contract，最后移除 migration_probe；不自动操作平台迁移历史，不删除平台用户、公开 key 或 pgcrypto。
- `tests/cloudbase.integration.sql` 只在全新可丢弃 PostgreSQL 测试库运行，不能运行于此目标环境。
- 生产切换尚未通过验收，不得在原生产库重跑 `docs/DATABASE.sql`，也不得把真实 Auth 表或 PIN hash 导入本合成验证表。

私有验证表对 anon/authenticated 均无直接读写权限，RLS 默认拒绝。RPC 在 SECURITY DEFINER 内检查网关验证过的真实 sub、目标环境、角色、匿名标记与有效期。`auth.users` 未出现新匿名用户是本次实测差异，不能用修改平台表或公开 key 放权来规避。
