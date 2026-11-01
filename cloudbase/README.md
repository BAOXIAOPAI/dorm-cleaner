# CloudBase 迁移验证

当前只部署阶段 A 的合成身份验证结构，目标是上海 PG 测试环境 `susu-example-project`。业务仍由原后端承担。

实施、实测差异、手机验收和 APK 来源见 [进度记录](../docs/operations/CLOUDBASE_MIGRATION_PROGRESS_20261101.md)。

## 文件与操作边界

- `migrations/` 与 CloudBase MCP 远端版本历史一一对应；新变更使用新的 14 位 UTC 版本和 `managePgDatabase(applyMigration)`，不要改写已成功应用的 SQL。
- `20261101070000` 创建合成私有表、bcrypt PIN 和公开受鉴权 RPC；`20261101071000` 加入无敏感字段的会话能力查询；`20261101072000` 根据实际匿名 JWT 契约修正校验。
- `rollback/` 只用于人工移除本轮合成验证对象。先核对/保留验收证据，再移除 session_contract，最后移除 migration_probe；不自动操作平台迁移历史，不删除平台用户、公开 key 或 pgcrypto。
- `tests/cloudbase.integration.sql` 只在全新可丢弃 PostgreSQL 测试库运行，不能运行于此目标环境。
- 生产迁移尚未授权切换验收通过，不得在原生产库重跑 `docs/DATABASE.sql`，也不得把真实 Auth 表或 PIN hash 导入本合成验证表。

私有验证表对 anon/authenticated 均无直接读写权限，RLS 默认拒绝。RPC 在 SECURITY DEFINER 内检查网关验证过的真实 sub、目标环境、角色、匿名标记与有效期。`auth.users` 未出现新匿名用户是本次实测差异，不能用修改平台表或公开 key 放权来规避。
