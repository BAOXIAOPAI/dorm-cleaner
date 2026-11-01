# CloudBase 实际迁移进度

本轮先交付阶段 A：合成身份、PIN、事务 RPC、会话持久化与手机网络验证。业务后端仍保持原状；不得将测试入口视为正式迁移完成。

## 验证入口设计

用途为手机迁移验收（Operate），沿用 `src/ui/theme.ts` 的纸色、墨色、陶土强调色和 HezhuSerif / InstrumentSans 字体。单列最大 520px、24px 页面留白，使用现有 Button、Text 和 Brand。先选择当前网络，再手动执行一次验证；按步骤显示结果，错误后允许手动重试，支持导出脱敏报告。无轮询、后台请求或自动上传。

验证模式由独立 `EXPO_PUBLIC_CLOUDBASE_VERIFY=1` 构建开关开启，先于 DormProvider / NotificationProvider 挂载；不恢复旧后端身份，不登记旧推送设备。测试数据、安装随机 ID、会话和报告均使用独立存储键，不改原 AsyncStorage 数据。

## 实施清单

- [x] 复核空测试 PG、真实 Auth 类型和可用扩展。
- [x] 测试环境启用匿名登录，生成客户端公开 Publishable Key。
- [x] 终端真实匿名登录成功；实际 JWT role 为 `anon`，有 refresh_token。
- [x] 版本化安装合成验证结构；真实用户校验、私有 bcrypt PIN、跨身份拒绝。
- [x] HTTP 会话、单并发续期、重启恢复、损坏存储保留、错误脱敏回归。
- [ ] 手机验证入口、Web 操作验收、Android 导出和可安装验证包。
- [ ] 原故障手机与用户手机：关闭 VPN，移动流量和校园 Wi-Fi 验收。
- [ ] 通过手机关卡后迁移业务 schema / 身份映射、统一同步、消息、诊断和设备登记。
- [ ] 可靠按需调度、日清理与恢复演练，观察至少一周及延迟用量。
- [ ] 生产备份、单写入源切换、增量回滚与正式 APK 发布。

## 已知边界

没有 Realtime；尚未验证共享 PG 的备份恢复。`pg_net` 不可用，不能原样搬分钟派发 Cron。验证结构不创建任何 Cron、常驻云函数或生产推送，不传输旧成员、PIN hash、厂商密钥。真实匿名 token 仅保存在本机忽略目录的 0600 文件，不进入文档或 Git。

本机 `.env.cloudbase-verify.local` 只保存独立测试开关、环境 ID 和公开 key；通过专用启动脚本加载，不覆盖 `.env.local`。

## 本轮实测与重要修正

- 三个版本化迁移已应用并核对远端历史：`20261101070000`、`20261101071000`、`20261101072000`。pgcrypto 已实际安装成功。
- 真实匿名登录有 access_token / refresh_token，JWT role=`anon`。两次新匿名登录的 sub 在 `auth.users` 中匹配数为 0；不能再要求该表存在记录，或为匿名身份建立引用该表的外键。
- 网关传入 PG 的 claims 比原令牌少（例如 `client_type` 未出现）。最终校验网关验证后的真实 sub、目标 aud、未到期 exp、role、匿名标记；公开 key 的固定 sub=`anon` 和 service 身份被拒绝。没有修改平台 auth 表、放开私有表或授予匿名管理权限。
- 角色 anon 的 PostgreSQL `42501` 在真实 HTTP 链路返回 **401**、`code=DATABASE_42501`。客户端将其作为 PERMISSION，避免错误触发 token 刷新。
- `node scripts/verify-cloudbase.cjs` 的 7 项真实客户端回归通过：匿名/PIN RPC、错误 PIN 恢复、跨身份拒绝、公开 key 拒绝、重启恢复、refresh token 轮换、本机退出后安装身份不变。仅保存脱敏报告到 `dist/cloudbase-verification/report.json`。
- `pnpm check`、`pnpm export:web`、`pnpm export:android` 通过；独立验证模式 Android 资源导出通过。完整 SQL 权限/锁定/回滚回归已加入隔离 CI 数据库，不在目标 CloudBase 执行测试初始化 SQL。
- 实际浏览器操作已覆盖网络选择、开始验证、失败提示和报告入口；localhost 登录失败。目标无 localhost 白名单，尝试添加 `localhost:8092` 被平台拒绝：`[CreateAuthDomain] 当前套餐无法执行此操作`。未升级套餐；浏览器成功登录仍待解决，不能记录为通过。原生 APK 不发送浏览器 Origin，须单独真机验证。

## 启动和手机交付

```sh
# .env.cloudbase-verify.example 复制为 .env.cloudbase-verify.local 后填公开 key
EXPO_OFFLINE=1 node scripts/cloudbase-verify-env.cjs start --web --host lan --port 8092
node scripts/verify-cloudbase.cjs
node scripts/cloudbase-verify-env.cjs export --platform android --output-dir dist/cloudbase-android
```

独立构建工作流为 `.github/workflows/cloudbase-verification.yml`，从 GitHub 仓库变量读取公开 key。安装包名为 `com.dorm.cleaner.cloudbaseverify`、应用名“苏宿连接验证”，与 `com.dorm.cleaner.preview` 并排安装，不覆盖原应用、不使用原签名私钥。该合成测试包使用模板测试证书，不是正式业务发行包。

手机验收：两部设备分别关闭 VPN，在移动流量、校园 Wi-Fi 下选择对应网络并开始验证；导出报告；彻底关闭并重新打开后再执行一次，应显示恢复上次身份。不能用本轮开发机通过替代该结果。
