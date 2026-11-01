# CloudBase 实际迁移进度

阶段 A 的手机网络关卡已由用户确认。阶段 B 已将核心业务、成员绑定、个人消息、诊断和设备登记接入独立 CloudBase 测试环境，并通过真实普通用户令牌回归。原生产后端与数据尚未切换；不得将业务体验版视为正式迁移完成。

后续三机反馈：创建/加入宿舍、任务、投票、完成轮换和站内消息已由用户实测通过。用户明确要求自主选人和立即改派，覆盖下文初版“进行中冻结当班人”的旧限制；投票资格和门槛继续冻结。新规则、日志核对及第 3 个安装构建见 [自主排班体验版](CLOUDBASE_MANUAL_ROSTERS_20261101.md)。后台系统推送仍未接通，不能把站内消息称为已验收的系统推送。

## 验证入口设计

用途为手机迁移验收（Operate），沿用 `src/ui/theme.ts` 的纸色、墨色、陶土强调色和 HezhuSerif / InstrumentSans 字体。单列最大 520px、24px 页面留白，使用现有 Button、Text 和 Brand。先选择当前网络，再手动执行一次验证；按步骤显示结果，错误后允许手动重试，支持导出脱敏报告。无轮询、后台请求或自动上传。

验证模式由独立 `EXPO_PUBLIC_CLOUDBASE_VERIFY=1` 构建开关开启，先于 DormProvider / NotificationProvider 挂载；不恢复旧后端身份，不登记旧推送设备。测试数据、安装随机 ID、会话和报告均使用独立存储键，不改原 AsyncStorage 数据。

## 实施清单

- [x] 复核空测试 PG、真实 Auth 类型和可用扩展。
- [x] 测试环境启用匿名登录，生成客户端公开 Publishable Key。
- [x] 终端真实匿名登录成功；实际 JWT role 为 `anon`，有 refresh_token。
- [x] 版本化安装合成验证结构；真实用户校验、私有 bcrypt PIN、跨身份拒绝。
- [x] HTTP 会话、单并发续期、重启恢复、损坏存储保留、错误脱敏回归。
- [x] 手机验证入口、Web 失败提示/报告复制操作、Android 导出、独立 APK 构建及本机产物校验。
- [ ] 浏览器成功登录与完整链路验收。
- [x] 用户反馈：自己设备和室友手机，在移动流量及校园网均可建立稳定连接；按本次口头验收记录，不要求导出日志。
- [x] 通过手机关卡后迁移测试业务 schema / 身份映射、统一同步、消息、诊断和设备登记；完整手机业务体验待验收。
- [ ] 可靠按需调度、日清理与恢复演练，观察至少一周及延迟用量。
- [ ] 生产备份、单写入源切换、增量回滚与正式 APK 发布。

## 已知边界

没有 Realtime；尚未验证共享 PG 的备份恢复。`pg_net` 不可用，不能原样搬分钟派发 Cron。验证结构不创建任何 Cron、常驻云函数或生产推送，不传输旧成员、PIN hash、厂商密钥。真实匿名 token 仅保存在本机忽略目录的 0600 文件，不进入文档或 Git。

本机 `.env.cloudbase-verify.local` 只保存独立测试开关、环境 ID 和公开 key；通过专用启动脚本加载，不覆盖 `.env.local`。

## 本轮实测与重要修正

- 三个版本化迁移已应用并核对远端历史：`20261101070000`、`20261101071000`、`20261101072000`。pgcrypto 已实际安装成功。
- 真实匿名登录有 access_token / refresh_token，JWT role=`anon`。两次新匿名登录的 sub 在 `auth.users` 中匹配数为 0；不能再要求该表存在记录，或为匿名身份建立引用该表的外键。
- 网关传入 PG 的 claims 比原令牌少（例如 `client_type` 未出现）。最终校验网关验证后的真实 sub、目标 aud、未到期 exp、role、匿名标记；公开 key 的固定 sub=`anon` 和 service 身份被拒绝。没有修改平台 auth 表、放开私有表或授予匿名管理权限。
- 本机退出保留随机安装 ID，重新匿名登录实测恢复同一个 sub。这是安装身份连续性验证，**不等于已完成生产成员切换**。后续不能照搬“signOut 后创建新匿名用户”的旧假设，须另测昵称/PIN 重绑、同机换成员、跨设备和重装恢复。
- 角色 anon 的 PostgreSQL `42501` 在真实 HTTP 链路返回 **401**、`code=DATABASE_42501`。客户端将其作为 PERMISSION，避免错误触发 token 刷新。
- `node scripts/verify-cloudbase.cjs` 的 7 项真实客户端回归通过：匿名/PIN RPC、错误 PIN 恢复、跨身份拒绝、公开 key 拒绝、重启恢复、refresh token 轮换、本机退出后安装身份不变。仅保存脱敏报告到 `dist/cloudbase-verification/report.json`。
- `pnpm check` 共 120 项通过，`pnpm export:web`、`pnpm export:android` 通过；独立验证模式 Android 资源导出通过。完整 SQL 权限/锁定/回滚回归和原 Supabase 数据库回归均已在 [CI](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41283456944) 的两个全新 PostgreSQL 测试库通过，不在目标 CloudBase 执行测试初始化 SQL。
- 实际浏览器操作已覆盖网络选择、开始验证、失败提示和报告复制；localhost 登录出现 NETWORK。目标无 localhost 白名单，尝试添加 `localhost:8092` 被平台拒绝：`[CreateAuthDomain] 当前套餐无法执行此操作`。但同 Origin 的终端登录返回 200，因此**未确定浏览器失败原因**，不能仅凭域名配置就归因。未升级套餐；浏览器成功登录仍待解决，不能记录为通过。原生 APK 须单独真机验证。

## 启动和手机交付

```sh
# .env.cloudbase-verify.example 复制为 .env.cloudbase-verify.local 后填公开 key
EXPO_OFFLINE=1 node scripts/cloudbase-verify-env.cjs start --web --host lan --port 8092
node scripts/verify-cloudbase.cjs
node scripts/cloudbase-verify-env.cjs export --platform android --output-dir dist/cloudbase-android
```

独立构建工作流为 `.github/workflows/cloudbase-verification.yml`，从 GitHub 仓库变量读取公开 key。安装包名为 `com.dorm.cleaner.cloudbaseverify`、应用名“苏宿连接验证”，与 `com.dorm.cleaner.preview` 并排安装，不覆盖原应用、不使用原签名私钥。该合成测试包使用模板测试证书，不是正式业务发行包。

手机网络验收已接受用户对两部设备、移动流量与校园网的稳定连接反馈，不再要求导出报告。真实到期续期和完整业务操作另按 [业务体验验收](CLOUDBASE_BUSINESS_ACCEPTANCE_20261101.md) 记录。

切换普通构建与验证构建时须清 Metro 缓存；已实测不清缓存会复用先前内联的 EXPO_PUBLIC 值。专用脚本对 start/export 自动传 `--clear`；Android CI 为全新 checkout，验证包构建不复用普通包缓存。

本轮按 CloudBase code-review 完成人工语义检查：仅用官方 HTTP 契约；无管理 key、整包 headers/env/JWT 回显；私有表故意采用无客户端 GRANT、无直接访问策略的封闭模式，全部访问由校验真实身份的 SECURITY DEFINER RPC 完成；没有用客户端角色判断替代数据库授权。Auth 表缺失记录的实测修正保留为后续迁移的明确约束。

## 验证 APK 交付记录

- [原生构建](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41283457065)：成功，2026-11-01；来源提交 `5569aa465297905d74dd56ed7bd4e06bdbb41f03`，已推送标签 `v0.3.6-cloudbase-check.1`。
- [完整检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41283456944)：成功，含 120 项客户端回归、原业务 SQL 回归、CloudBase 合成 SQL 回归及 Web/Android export。
- 安装包：`dist/cloudbase-apk/build-5569aa4/susu-cloudbase-connection-check.apk`，64,238,972 字节，SHA-256 `3a0e0a2464606f2f53ca7cafba6ea5289937cebce0e7aa8848b49ca84df9ff5d`。
- APK 实际包名 `com.dorm.cleaner.cloudbaseverify`，名称“苏宿连接验证”，版本 0.3.6 / versionCode 1；release 构建，不可调试。独立包名的版本号不与原业务 App 比较。
- 本机核对产物 BUILD 来源、SHA256SUMS、ZIP 完整性、Android v2 签名、可启动 Activity、应用名与包名。测试证书 SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`，与原业务签名分离。
- 已核对 APK 内 JS bundle 含正确 CloudBase 环境和公开 key，且不含本机原 Supabase URL，避免交付错误后端配置的包。
- 开发机无连接的 Android 测试设备；两部手机的双网络连接由用户实测反馈通过，后台恢复及真实到期续期仍待另验。主动续期的真实终端验证不替代两小时到期后的真机恢复。
- 该 APK 只交付合成迁移验证，不是新业务版本。未更新旧下载站、未发布正式 Release、未迁移真实业务记录或厂商密钥。

两部手机的稳定连接已由用户确认，开始业务表与身份绑定适配。没有将此反馈扩展为真实到期续期、完整业务、备份恢复或后台调度已通过。当前旧 App 可继续使用，真实数据尚未切换。

## 阶段 B：业务适配（实施中）

复用现有宿舍/任务/投票/履约事务 SQL，业务 UUID、半数门槛、冻结资格和当班人、幂等履约保持原规则。认证关联改为私有、按环境隔离的 member_sessions；服务端只承认经过昵称/PIN 校验的当前绑定。一次安装可换成员，成功 PIN 重绑撤销该成员的旧设备绑定，失败 PIN 保留当前身份；退出在数据库撤销绑定，不依赖匿名身份变化。

三个新的版本化脚本分别覆盖核心业务、个人消息与合并快照、诊断/设备登记。此阶段先在独立可丢弃 PG 的 CI 做权限和状态机回归，通过后才部署至测试环境。没有导入真实成员、PIN hash、履约记录或推送密钥。服务端派发保持关闭，可靠后台调度和恢复演练仍是正式切换前置条件。

阶段 B 追加实测：

- 核心业务、消息及观测三个版本均已部署成功、核对迁移历史；[业务 SQL 回归](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41287944706) 与原 Supabase/阶段 A 回归均通过。
- 普通 CloudBase 用户令牌完成六人合成真实业务：三票半数门槛、消息隔离、伪造 actor 拒绝、两次并发履约只有一次成功并仅推进一次、跨宿舍/公开 key 拒绝、PIN 重绑保留业务 UUID 并撤销旧设备。本机脱敏报告与准确清单在忽略目录 `dist/cloudbase-business/`。
- App 新增 CloudBase IDataProvider，宿舍详情与当前成员消息共用受鉴权 `sync_dorm`。同身份单个请求、写入失效后补拉、换身份旧响应拒绝；消息不另设周期请求。内测采用前台 60 秒补拉，后台停止；界面显示同步时间，手动与写入后立即刷新。
- CloudBase 的 Auth、业务成员、消息去重、诊断及推送安装存储均按环境区分，保留原本机与 Supabase 存储。HTTP 204 void RPC、原生超时分类、显式登录时失效刷新令牌恢复已补回归。
- 本机网页实际操作覆盖内测提示、创建表单与错误后保留输入；内置浏览器仍出现 NETWORK，未记录浏览器成功业务链路。两部手机已反馈的网络成功不被该开发工具现象推翻，业务 APK 的完整手机操作仍须另验。
- 本轮不会自动启用服务端派发。可靠无人在线结算、日清理、完整恢复与实际用量观察尚未交付，界面明确提示该边界。

阶段 B 收尾补验：

- `20261101082500` 诊断成员归属迁移已成功应用并核对远端历史。诊断按提交时的业务成员固定归属，不因同一安装身份后续切换 PIN 而改变。
- `node scripts/verify-cloudbase-client.cjs` 实际运行 App 使用的 HTTP client 与 IDataProvider，通过合并快照、消息已读、同机 PIN 切换、脱敏诊断上传、设备登记/撤销及服务端退出；未上传任何用户设备日志。
- 业务开关下本机 132 项回归通过。构建环境暴露的测试开关污染已修正；服务器状态码和 Retry-After 在友好提示映射后保留，避免退避丢失。最终 APK 来源和 CI 另记于下方交付记录。
- 代码按 CloudBase code-review 规则完成语义复核：公开 key 不能替代用户令牌，PIN 不进入公开 Member，成员映射只由数据库验证后写入，跨宿舍/成员消息拒绝；私有表无直接 GRANT，公开写入只能经过身份锁与事务 RPC。HTTP 接入没有额外安装 MMKV 或开启新架构。
- 本轮共四个合成宿舍，准确 ID 留在本机忽略目录 `dist/cloudbase-business/fixtures.json`；已只读核对四个名称均为 `__CB_CHECK_` 前缀。清理操作因 CloudBase MCP 的确认在 45 秒内未收到而未执行，未绕过确认，合成数据暂留测试环境；派发关闭。后续清理须按准确 ID 加名称保护，先移除对应合成诊断，避免误删新建的人工体验宿舍。

备份恢复的只读补查：官方 [PG 备份与回档](https://docs.cloudbase.net/database/postgresql/backup) 描述恢复到新数据库后核对、再迁回业务库，并将具体入口和保留策略交由控制台展示；不构成本环境权益已经通过验证。[Cloud API 索引](https://docs.cloudbase.net/ai/cloudbase-ai-toolkit/api-reference.md) 的 SQL 小节有 PG 迁移和规格接口，本文查到的备份列表/下载接口属于另一产品小节，不能据名字套到此共享 PG。未调用猜测的备份 Action、重置密码、扩容或新购资源；完整可导出与恢复路径仍是后续关卡。

## 业务体验版交付记录

- 来源提交 `cb0b93de62a6645acfb621cf0888e4e2f2292d6e`，备份标签 `v0.3.6-cloudbase-business.1` 已推送至私有 GitHub。
- [完整 CI](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41290961255) 成功：132 项客户端回归、三套全新 PostgreSQL 测试库回归、Web 与 Android 资源导出。
- [完整原生构建](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41290961277) 成功，含业务开关下全部回归、原生编译、签名与安装包检查及产物上传。
- 本机安装文件 `dist/cloudbase-apk/build-cb0b93d/susu-cloudbase-business-preview.apk`，64,248,068 字节；SHA-256 `4e8318e747578b43a50daca126a076f2f0ce4153d655c30d3a70f3849c4279be`。GitHub 上可从上述原生构建的 `susu-cloudbase-business-preview` artifact 下载。
- 已在本机验证归档与 APK ZIP 完整性、BUILD 来源、SHA256SUMS、可启动 Activity、应用名、0.3.6 / versionCode 2、包名和 Android v2 签名。证书 SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` 与阶段 A 相同；bundle 含目标环境与公开 key，不含本机旧 Supabase URL。结果保存在产物目录的 `LOCAL_VERIFICATION.json`。
- 远端额外只读抽查：八张业务表均启用 RLS，anon/authenticated 对私有表的直接 SELECT 可读数为 0，派发 enabled=false。
- 手机验收与交付范围见 [业务体验验收](CLOUDBASE_BUSINESS_ACCEPTANCE_20261101.md)。该版本覆盖阶段 A 的独立验证包，不覆盖原业务 App；仍未执行真实数据切换。
