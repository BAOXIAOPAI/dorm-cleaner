# CloudBase 延迟通知：2026-11-01

本文保留 0.3.6 后端准备阶段的验证记录；后续 0.3.7 原生构建、独立推送配置、发送开启与发布结果见 [0.3.7 交付记录](VERSION_0.3.7_NOTIFICATIONS.md)。下述“开关关闭”和“下一步”为当时状态。

用户接受投票等事项在约一小时内收到，暂不要求用户重复验收 build3。该要求是正常联网且通知权限开启时的目标，不是设备离线、系统强制停止或厂商通道缺失时的送达保证。

## 本轮已完成

- 独立测试环境 `susu-example-project` 已应用增量迁移 `20261101111500_notification_delivery`，远端任务 `task-example` 成功，迁移历史核验一致。没有覆盖初始化库。
- 个人消息仍与业务事件同事务保存。新增服务器队列领取、租约、防重复确认、真实极光 CID 持久化与重试、设备身份校验、测试设备名单。已读、已投票、过期投票和已完成清洁不再发送旧操作提醒。
- 开启发送时只处理后续新消息，历史 held 队列的推送信封会过期，个人消息本身保留。不会集中补发本轮之前的历史提醒。
- `susu-notifications` Event Function 已部署，运行时 `Nodejs18.15`，256 MB，110 秒超时，无第三方运行时依赖。没有添加公网路由。30 天服务端凭证及原有极光配置已获用户明确授权后保存到函数环境变量；已配置唯一的 15 分钟 timer。手机发送开关仍为 `false`，mode 为空。
- 真实函数至数据库调用通过，返回 `DELIVERY_DISABLED`，730 ms（计费粒度 800 ms），完成后台维护但未发送消息。`validate-provider` 只分配 CID，真实极光预检返回 HTTP 200 / `PROVIDER_CREDENTIALS_VALID` / `valid=true`，307 ms；不领取队列、不发送通知。
- 调度函数支持无人打开 App 时结算到期投票；清理最多每日一次。增量健康迁移 `20261101113900_notification_health` 已应用并核对远端历史，任务 `task-example` 成功。首次自动触发在北京时间 **19:41:02** 完成，私有 `maintenance_last_run_at` 从 NULL 变为对应时间；该窗口没有人工调用维护函数。临时首次验证触发器已清理，最终列表核对只保留 `susu-quarter-hour` 一个触发器。当前没有开通额外 CLS 日志服务，通过私有成功时间及队列状态检查运行健康。

迁移前保存了本机受限配置/数量基线 `dist/backups/20261101-before-notification-delivery.json`（0600、Git 忽略），因为本次新增函数和索引、没有改写既有业务行。迁移后宿舍 6、成员 20、任务 4、投票 6、清洁记录 6、个人消息 69、outbox 53，逐项与基线一致；匿名和普通登录角色均不能调用派发 RPC，服务端角色可以。

## 频率与费用

已使用唯一触发器 `susu-quarter-hour`，Cron 为 `0 8,23,38,53 * * * * *`（CloudBase 七字段 Cron），每小时的 08/23/38/53 分执行，相邻间隔 15 分钟，每天 96 次、30 天 2,880 次。相对每分钟每天 1,440 次，调度次数减少约 93.3%。这不是费用减少比例；数据库、调用时长、流量和推送服务分别计费，须观察真实环境用量。

每次最多领取 8 个通知、最多 4 个并发工作者，空队列立即返回，不常驻、不持续睡眠扫描。单次投票通常可在下一周期开始派发，断网在后续周期重试；最多 6 次。按六人宿舍低频事件设计，第一小时可有数次尝试。突发消息超过每小时约 32 个设备通知、持续供应商失败或手机离线都可能超过目标。扩大使用前应监控最老 pending 消息年龄、失败码和实际设备送达，再调整批量或事件调度。

客户端继续沿用现有前台合并同步，关闭 App 后依赖推送通道，不依靠手机每 15 分钟准时唤醒。后台投票结果结算存在最多一个调度周期的延迟，打开 App 仍可触发原有补偿结算。

官方参考：[CloudBase 资源计费](https://cloud.tencent.com/document/product/876/127357)、[极光 Push API](https://docs.jiguang.cn/jpush/server/push/rest_api_v3_push)。即时发送本身不意味着昂贵计算；主要优化目标是低频有界调度、减少空查和重复读取。

## 验证范围

- `pnpm check`：144 项通过（含本轮新增 11 项），类型检查通过。
- 发送函数独立严格类型检查、打包及真实运行时入口检查通过。
- `pnpm export:web`、`pnpm export:android` 通过；这两项不是 APK 打包或真机验收。
- `tests/cloudbase.notifications.integration.sql` 在全新可丢弃 PGlite/pgcrypto 上通过，覆盖旧业务基线、真实角色权限、历史消息、测试名单、领取/重试/CID、防重复确认、PIN 换绑、已投票抑制、定时到期和每日清理。
- GitHub CI 增加独立 PostgreSQL 17 回归任务；首轮提交 `3b55ce1` 的[完整检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41301541844)已通过，包括全部 5 组数据库回归。后续凭证预检与健康检查的源码提交为 `8b04085`，[最终检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41302996807)亦全部通过：144 项业务回归、独立函数类型检查、5 组 PostgreSQL 17 回归和 Web/Android 资源导出。
- 按 CloudBase code-review 做语义检查：私有表没有客户端授权；所有派发接口仅服务端角色可用；不回显环境变量、请求头、设备标识或用户正文。
- 公开 key 和真实匿名登录用户调用函数均返回 HTTP 403 / `EXCEED_AUTHORITY`；CloudBase 服务端凭证已真实贯通 RPC，原有极光密钥已通过真实预检。没有真实手机推送、锁屏/杀进程送达或新 APK 验收。

## 凭证与下一步

自动审批最初拒绝创建永久 API Key；随后用户已明确授权 30 天服务端 key 及原有极光密钥保存到本测试函数，并完成插件要求的真实凭证指纹核对。没有关闭凭证核对或绕过拒绝。

- 服务端 key 名称 `example-worker`，到期时间 **（原凭据到期时间已省略）（北京时间）**。只在本通知函数中持久保存，不进入 App、聊天或 Git。它具有此 CloudBase 环境管理权限，不能描述成只有通知表权限；到期必须轮换。没有擅自创建长期不失效的 key。
- 现有极光 Master Secret 没有重置。通过用户已登录的极光控制台读取，写入该函数环境变量。传递中的本机临时文件权限 0600，读取后立即删除；文档与 Git 不含值。
- 写入前的插件凭证核对两次超时，没有执行；用户完成后续核对后，配置写入成功。无须修改 `CLOUDBASE_MCP_SKIP_CREDENTIAL_GUARD`。
- 现有厂商绑定与 Android 包名 `com.dorm.cleaner.preview` 对应，build3 是 `com.dorm.cleaner.cloudbaseverify`。官方错误码 1005 明确拒绝 AppKey/包名不匹配，不能给 build3 简单补上旧 key 就当成可用。来源：[极光 Android 错误码](https://docs.jiguang.cn/jpush/client/Android/android_code)。

后续手机送达接通顺序：

1. 决定通知测试包的包名/签名：独立云端包需匹配独立的极光应用及厂商配置，或在正式切换后用原包名和固定签名。不得修改现有极光包名来破坏旧版本。
2. 构建带匹配配置的新 APK，取得经用户同意的真实 Registration ID。目前 CloudBase 活跃推送设备为 0，不发给猜测或合成的设备标识。
3. 设置 `mode='test'`、明确设备名单后开启测试发送，再用合成宿舍跑真实端到端投票/结果。开启时历史 held 推送信封过期，但个人消息保留。
4. 真机验收聚焦通知权限、登记、已读抑制、锁屏/杀进程和重新打开。华为通道仍需核对；荣耀/vivo 企业通道未接通，放宽到一小时不解决通道缺失。

## 回滚

先移除本轮唯一 timer `susu-quarter-hour`，再管理端调用 `public.set_push_delivery_enabled(false)`，然后停用/回滚函数和撤销本轮 30 天服务器 key。个人消息和业务记录保留。新增 schema 可留在关闭状态，通常无需删除；若需移除函数/字段，另建版本化迁移并先备份，不修改已应用迁移历史。

本轮源码使用独立 `codex/cloudbase-notifications` 分支；首轮准备代码备份为 `v0.3.6-notifications-prep.1`，凭证接通与调度实测版备份为 `v0.3.6-notifications-backend.1`。它是通知后端版本，不是已送达的手机通知发行版。
