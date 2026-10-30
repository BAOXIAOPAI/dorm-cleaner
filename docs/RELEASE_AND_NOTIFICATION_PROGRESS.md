# 下载分发与通知实施记录

更新：2026-10-31。安装包、源码和云端部署分别记录。

## 当前状态

| 部分 | 实际状态 |
| --- | --- |
| 公开下载与已发版本 | 0.3.4 / versionCode 7；公开 Release、固定下载页及用户指南已上线，远端 APK 摘要与本机一致 |
| 客户端源码 | `b26071a` 与版本标签已推送；93 项检查、平台导出、隔离数据库及最终原生构建通过；原证书签署 APK 已核验 |
| 真实 Supabase | 已部署通知基础、设备登记、发送队列及诊断报告；个人消息 RLS 与 Realtime 已接通 |
| 发送函数 | `push-dispatch` v2 为 ACTIVE；一次性 HMAC 鉴权已部署；发送仍为 `false`、模式为 `null`，不派发消息 |
| 极光 | 真实 AppKey / MasterSecret 已配置，凭据预检实际返回 `valid=true`；仅调用 CID GET，没有发送推送 |
| 华为通道 | 实名、AGC 应用、包名及签名、Push Kit 已配置；客户端公开配置已准备；极光华为凭据已保存、通道已启用并刷新核对；“工作事项提醒”分类审核中，厂商 Token 待验收 |
| 荣耀 / vivo（iQOO） | 用户没有企业开发者资质；当前无法完成所需厂商接入，不以个人注册代替企业条件 |
| Cron | 三个任务已上线；两个分钟任务均已有至少 10 次成功记录，清理入口已手动执行成功 |
| 原生后台通知 | 尚未经实体手机、锁屏、退出 App 或进程被杀场景验收 |

## 0.3.4 发布结果

[固定下载页](https://susu-android-download.qyy197.chatgpt.site/)已切换到 0.3.4。[公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.4-preview.1)提供 APK、SHA-256、构建来源及用户指南。APK 为 64,846,519 字节，SHA-256 `9d73b708b0407f4a0806002b1412e68acb21194616982291aba55970d3f54609`，GitHub 远端 digest 一致。[私有 Release](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.4-preview.1)将源码标签固定在 `b26071aac5d88e8cb68717c8ec48fd2336fe06a7`，保存来源、校验值及指南，链接同一公开 APK，不重复存储大文件。

[检查流水线 41088987402](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41088987402)及[原生构建 41088987774](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41088987774)通过。APK 的 v2/v3 签名、原证书指纹、版本、包名、云端配置、推送接收器及 SDK、AGCP 资源、字体、ABI 和 ZIP CRC 已检查；华为加密配置的实际 Token 注册不属于静态验证结论。

下载站源码 `6587a02e93c8b0464610b01e6f43e72970da5796`、保存版本 3、部署 `appgdep_6ae4cda028f8819195fd904ca2904231` 成功，原公开访问范围和网址不变。线上 `latest.json` 与本机清单相等，并通过应用解析函数验证：code 6 可升级，code 7 不重复提示。浏览器已实际检查新版页面显示 0.3.4、61.8 MB、正确下载链接、日志说明和后台派发关闭提示。

## 固定入口与历史 0.3.3

- [苏宿安卓下载页](https://susu-android-download.qyy197.chatgpt.site)：公开安装包、说明、安装指南、分享及二维码。下载站独立源码在 `download_site/`，项目 ID 在其 `.openai/hosting.json`，复用现有站点。
- [公开发行仓库](https://github.com/BAOXIAOPAI/susu-downloads)只保存发行资料；[v0.3.3-preview.1](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.3-preview.1)和[私有回滚备份](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.3-preview.1)同时保留。
- App 的“我的寝室 → 版本与下载”可主动检查新 APK；检查失败不影响业务。校验仓库、包名、versionCode、最低 Android 版本和撤回标记，下载交给浏览器及系统安装器。当前没有 OTA 或增量热更新。
- APK 大小 61,947,426 字节，SHA-256：`9b725ae6158f8c4afe3adef638d85bd7bb9e55f1e600b3ecbc0a049289952c62`，两处远程资产 digest 与本机一致。
- 0.3.3 源码 `5c0d5bea81e08413a708d407fcf5b17d7c19d499`，[原生构建 40903560278](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560278)及[检查 40903560322](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560322)通过。原签名、来源、ZIP、版本、字体及 ABI 已静态核验；实体手机安装与覆盖升级仍需反馈。

0.3.3 发布时，下载站版本 2 对应独立源码 `16664e6720ad507b6b4c41d1419336b848fef6b0`。当时线上清单已用无登录 Android User-Agent 和应用解析函数核验；旧 code 5 可升级，code 6 不重复提示。线上后端的新消息不会自动给旧 APK 增加消息界面。

## 真实云端部署与备份

目标为现有 Supabase 项目 `example-project`，没有重跑新库初始化脚本 `DATABASE.sql`。

迁移前建立受限快照 `dorm_backup_20261030_pre_push`，并将数据、函数及目录信息分别保存至忽略 Git 的 `dist/backups/20261030-pre-push-*.json`，本机权限 `0600`。备份包含私有资料，不应上传公开仓库或下载站。

已应用[通知基础迁移](migrations/20261029_notification_foundation.sql)和[推送与诊断迁移](migrations/20261030_push_delivery.sql)：事务消息、裁决原因及操作者、身份校验的设备登记 / 注销 / 换机失效、发送租约 / 重试 / 请求幂等、报告上传与保留期清理入口。个人消息已加入 Realtime publication，不回填历史提醒。

增量迁移前后、Cron 开始结算前，原有八张业务表逐项数据相等；以下为独立验收前的基线数量：

| 业务表 | 迁移前 → 迁移后 |
| --- | --- |
| 宿舍 / 成员 | 8 → 8 / 16 → 16 |
| 任务 / 排班项 | 12 → 12 / 30 → 30 |
| 投票 / 投票记录 | 6 → 6 / 8 → 8 |
| 打扫记录 / 私有 PIN 凭证 | 3 → 3 / 16 → 16 |

首次部署时复核派发关闭、模式为空、消息及发送队列均为空。随后上线的 Cron 按既有业务规则结算了两条历史超时 ACTIVE 投票，生成个人消息及 `held` 发送意图；当前没有已过期却仍为 ACTIVE 的投票。因此不能把迁移的数据不变检查扩展成“启用正常定时业务后状态也不改变”。合成验收清理后，原有宿舍仍为 8 间、成员仍为 16 人。

真实极光 MasterSecret、公开 AppKey 及在服务器生成的调度密钥均存入 Vault。后续[一次性鉴权迁移](../supabase/migrations/20261030102750_push_dispatch_one_use_tokens.sql)已应用，`push-dispatch` 已部署为 v2 ACTIVE；调度密钥已在服务器内轮换，旧值失效，不进入文档、源码或客户端。

平台管理的 `pg_net` 表保留 PUBLIC ACL，项目角色无法将其撤销，不能把 ACL 当作凭据隔离措施。当前 HTTP 队列只携带限时、一次性且绑定用途的 HMAC，不放长期调度密钥或供应商凭据。真实管理员调用 `validate_push_provider` 的请求 ID 为 3，HTTP 200，返回 `code=PROVIDER_CREDENTIALS_VALID`、`valid=true`；只做供应商 CID 分配 GET，不领取任务、不发送推送，也不返回 CID、密钥或供应商正文。这证明 API 凭据有效，不能证明手机或厂商通道送达。

## 已上线的定时任务

| Job ID | 任务 | 计划与验证 |
| --- | --- | --- |
| 1 | `susu-expire-notification-polls` | 每分钟；已观察到至少 10 次成功运行，结算两条历史超时投票 |
| 2 | `susu-dispatch-push-notifications` | 每分钟；已观察到至少 10 次成功运行；当前发送关闭，门控不入队 HTTP |
| 3 | `susu-cleanup-observability` | `15 19 * * *` GMT，即北京时间每日 03:15；清理函数已手动执行成功，日计划的首次执行记录仍需继续观察 |

清理策略为诊断报告 / 派发尝试 30 天、通知事件及关联消息 90 天、失效设备 30 天；短期鉴权的使用记录保留超过令牌有效窗口。详见[调度运维说明](operations/PUSH_CRON.md)。

## 已完成的真实云端验收

[专用脚本](../scripts/verify-notifications-cloud.cjs)使用公开客户端配置，创建四个全新匿名用户及一个标注“通知自动验收（可删除）”的合成宿舍，没有重新绑定已有成员或修改原有寝室。运行前由管理接口核实发送关闭；脚本未调用推送供应商，退出码 0。

实际通过：

- 本人消息可见，同宿舍他人消息不可见；他人已读与直接更新消息表均被拒绝。
- 另一已登录客户端通过 Realtime 收到个人消息 INSERT；首次已读时间保留，重试幂等。
- 四人两票通过，结果与当班消息按人保存；普通发起、裁决和完成者的自身回声不弹提醒。
- 重复完成不新增消息或历史；打扫记录归实际当班人。
- 舍长直接通过只产生结果，不发送短暂的投票邀请；舍长自己承担任务时仍收到当班提醒。
- 合成设备登记、重复登记、注销及非法身份登记；客户端不能执行派发接口。
- 真实日志上传返回报告编号，重复上传返回同一编号；额外字段和原始消息正文被拒绝。

已清理客户端 Realtime 并退出会话，管理员随后严格按受限清单 `dist/backups/notification-cloud-ca483a46392f0e0b.json` 删除本次合成宿舍、四个 Auth 用户及关联报告 / 设备。精确目标的剩余数量均为 0，没有扩大清理范围；清单保留作操作记录。

## 客户端与日志

0.3.4 源码提供“消息”、最近 50 条个人消息、未读数、前台提醒及打开任务。初次同步不重放旧消息，多路径到达去重。设备绑定使用当前身份；退出时先停本机推送并尝试注销，再退出 Auth，离线注销失败会记录。

“我的寝室 → 诊断与报错日志”支持 Android 系统文字分享、网页复制和用户主动上传；未登录及错误恢复页面也有入口。本机仅保留当前身份最近 14 天、最多 100 条脱敏日志；云端报告 30 天保留策略及每日 03:15 清理任务已配置，函数已手动验证成功。上传后显示报告编号。日志不含 PIN、邀请码、姓名、Token 或业务正文；原生 OOM、系统杀进程及原生崩溃符号化尚未覆盖。详见[诊断说明](DIAGNOSTICS.md)。

截至本次记录，本地类型检查及 93 项回归通过；[隔离 PostgreSQL 检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41042395255/job/124018118010)通过一次性签名、篡改、过期、重放、权限、门控与回退验证。源码接入、真实 SDK 数据验收、原生打包和实体手机通知属于不同层次，不能据此宣称后台送达。

## 华为实际配置进度

AGC 项目为 `100000000000000000`，Android AppID 为 `100000003`，应用使用 `com.dorm.cleaner.preview` 与固定体验签名 SHA-256。Push Kit 已启用，数据处理位置按控制台当前默认中国配置。“工作事项提醒”分类已按实际宿舍投票 / 当班场景和通用通知示例提交，状态为“审核中”；审核通过前控制台默认每设备每日 2 条消息配额，不以提交申请视为获得更高额度。

用户重新登录后，已将获授权的华为 AppSecret 保存到极光并启用华为通道。刷新正式“集成设置”页，仍显示“华为 已启用”，AppID 为 `100000003`、默认标题为“苏宿”、入口为 `com.dorm.cleaner.preview.MainActivity`；未上传可选的服务账号私钥，不开通付费运营策略。凭据保留于极光，不进入源码或 APK。

官方“不包含密钥”文件下载受阻后，构建采用 `config/huawei-push.public.json`：只包含控制台核实的真实 AppID、项目 ID、包名及官方格式字段。这是手动整理的最小 Push 配置，不是官方导出文件；已通过实际 AGCP 解析及本机 prebuild 检查，真实 Token 注册仍待手机验收。不需要用户继续尝试下载，也不将服务端密钥放入客户端。

## 剩余上线条件

先前审批与连接问题已恢复，源码、签署 APK、用户指南及固定下载页现已发布。公开 Release ID 为 `429270295`，私有回滚 Release ID 为 `429269641`。最终 APK 上传完成且远端摘要一致后才部署下载页。仍未开启正式后台派发，以下是下一阶段的真机验收条件。

1. 华为极光后台配置已保存并核对；继续观察消息分类审核，安装新版验证厂商 Token 注册，再配置测试设备派发。
2. 荣耀、vivo（iQOO）所需企业资质当前不具备，不能靠个人注册或测试模式解除限制；后续路线见[极光配置说明](JPUSH_SETUP.md)，不把这些机型写成已覆盖。
3. 最终构建 `41088987774`、原签名、APK 静态核验及发布已完成；继续验证实体手机权限、前台、后台、锁屏、退出 App、换机、离线恢复和点击通知。供应商接受请求不等于设备送达或已读。
4. 厂商及设备验收通过后单独启用新事件发送；启用会退休先前 `held` 消息，不直接补发历史队列。
5. 0.3.3 及其来源继续保留用于回滚；不通过卸载来处理覆盖升级问题，以免丢失本机身份和记录。

## 发布与回退

保留包名 `com.dorm.cleaner.preview` 和原私有签名；检查 `.build.json`、SHA-256、证书及 versionCode，不分发未签名 CI artifact。先上传版本化 APK，再更新同一个站点的 `dist/latest.json`，网址及二维码无需改变。

问题版本从清单撤下。保数据回退需用旧代码、原签名及更高 versionCode 发布修复包；Git 标签不包含数据库或手机数据。数据库先用迁移回退脚本停触发器、调度及发送，保留已有消息和业务资料，不覆盖执行整套初始化 SQL。

历史超时修复 `56e6e24a7106cfe56a10a7fc65af4c7f8b5b5daa` 已由[检查 40978348293](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40978348293)验证：惰性读取引发的超时属于系统事件，不将刷新者误记为裁决人。
