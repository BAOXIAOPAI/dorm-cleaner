# 当前交接入口

更新于北京时间 2026-11-29。先读 `AGENTS.md`、本文件和最新诊断记录。`HANDOFF.md` 保留交付历史。11 月 5 日真机已收到过真实业务通知，高优先级横幅和两阶段提醒仍待真机验收。保留 `docs/STATUS.md` 等原有未提交工作。

**12 月 1 日前优先处理旧版通知凭据。** 按签发记录，CloudBase 0.3.7 定时函数使用的服务端 key 于北京时间 **（原凭据到期时间已省略）** 到期。11 月 29 日管理控制台不可访问，线上轮换状态待核实。若仍使用该 key，到期后旧版后台通知、投票到期的定时结算和定时清理会暂停。恢复管理访问后，按下文核验。

## 当前独立体验：CVM 0.3.8 / code 2

- **已发布**，不是准备中：[独立下载页](https://baoxiaopai.github.io/susu-downloads/cvm/) / [公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)。App 为“苏宿 CVM 测试”，包名 `com.dorm.cleaner.cvmtest`，原 CVM 签名覆盖 code 1，保留会话和记录。
- 用户要求保留以前版本。旧 CloudBase / preview 包、后端、数据、签名、默认下载清单及历史 APK 均保留；不要跨包覆盖、卸载清数据或擅自停旧服务。CVM 不与旧后端共享邀请码或身份，真实数据迁移尚未执行。
- APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，标签 `v0.3.8-cvm.1`。SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节。安装及来源见 [0.3.8 发布记录](docs/operations/VERSION_0.3.8_CVM.md)。
- 类型检查、168 项回归、平台导出与同提交 CI 通过。Android 31 AOSP 模拟器验收通过覆盖升级保留会话、远端操作实时刷新、完整业务、后台远程通知、点击对应投票和关闭注销。旧 CloudBase 保持安装。**这些结果不能替代华为 / 荣耀 / iQOO 实体手机验收。**

## 11 月 27 日下载与更新核验

匿名访问 GitHub Pages 成功。将线上页面脚本和更新清单放入测试环境执行，确认页面显示 0.3.8 / build 2、下载按钮指向正式 APK。完整读取公开 APK 得到 66,186,175 字节，SHA-256 与更新清单、GitHub 发行资产及原发布记录一致。App 的实际更新判断允许 CVM build 1 升级，build 2 不重复提示，旧 CloudBase 包不匹配此更新。更新检查的 4 项回归通过，CVM 公网健康接口通过证书校验并返回正常。

## 11 月 25 日备份恢复演练

凌晨 03:30 的自动备份通过 SHA-256 校验，并在 CVM 上新建的独立 PostgreSQL 18 实例中完整恢复。20 张应用表共 539 行可读，三项迁移、约束、消息表行级权限和 `pgcrypto` 检查通过。演练结束后已移除临时实例。公网健康接口通过证书校验并返回正常。新增 Mac 私有备份副本仍待明确授权，腾讯云试用到期日仍待控制台确认。详见 [恢复记录](docs/operations/CVM_RESTORE_20261125.md)。

## 11 月 21 日公网、通知与备份核验

App 配置的公网地址使用专用 CA 验证，`GET /healthz` 返回 `{"ok":true}`。API / push / nginx 正常，API / push 重启计数均为 0。3 台活跃登记设备都匹配当前身份；队列 72 条已过期、17 条获供应商受理，无待发或发送中。11 月 16 日记载的 3 条待发投票结果现均已过期，未补发，无新增手机回执。当天 03:30 自动备份成功，摘要与归档目录检查通过。公网叶证书于北京时间 （证书到期日见部署配置） 到期；CVM 试用到期是另一项，实际日期仍需以腾讯云控制台为准。详见 [本轮记录](docs/operations/CVM_HEALTH_20261121.md)。

## 11 月 16 日新业务通知核验

09:55 只读检查：服务 active，API / push NRestarts=0，维护成功时间 09:55:42。新增业务通知为 POLL_APPROVED：2 条 sent、3 条 pending；pending 均无活跃登记设备，且尚有效、未过期。总队列 69 expired / 3 pending / 17 sent。sent 只表示供应商受理，手机横幅和锁屏仍需用户确认，未人工重发。11 月 16 日 03:30 自动备份成功，214703 字节，摘要及归档目录检查通过。详见 [本轮记录](docs/operations/CVM_HEALTH_20261116.md)。

## 11 月 13 日备份恢复演练

最新备份已在同机新建隔离库完成实际恢复：20 张业务 / 私有 / 认证表、523 行可读；函数定义和权限、表授权、RLS 策略与在线库相同，约束均已验证，提醒兼容迁移仍在。临时库已删除，既有恢复测试库原样保留。服务正常，通知维护持续运行，无 pending / sending；11 月 13 日 03:30 自动备份成功。本次证明同机数据库恢复可行，异机环境重建及端到端恢复仍待验收。详见 [恢复记录](docs/operations/CVM_RESTORE_20261113.md)。

## 11 月 7 日运行核验

00:35 只读检查：API / push / nginx 正常，API 和 push 的 NRestarts=0；通知维护最近成功时间 00:35:25，兼容迁移仍在。当前 outbox 为 69 expired / 15 sent，无 pending 或 sending；自 11 月 6 日 00:00 起没有新增 outbox 记录，不能据此判断自然提醒或终端送达。11 月 6 日 03:30:01 定时备份成功，摘要和归档目录校验通过。源码备份 `4ba4780` 与回滚标签 `cvm-server-20261106.1` 已推送，应用及 CVM CI 均通过。详见 [11 月 7 日检查](docs/operations/CVM_HEALTH_20261107.md)。

## 11 月 6 日回归与运行核验

发现 0.3.8 拒绝新 `POLL_REMINDER` 类型，已补充兼容迁移：仅消息读取返回映射为 `POLL_STARTED`，保留提醒文案及 ID，内部事件与失效判断不变。原有身份校验保留；无需重装。已将两阶段提醒的边界、幂等、冻结资格、投票后失效、已读 / 过期 / 结算失效和权限检查纳入独立 SQL 回归及 GitHub CI。00:43 只读核验：当前目录 `cvm-reminders-20261105T0115Z`；API / push 正常，NRestarts=0；维护持续推进。16 条 pending 均无活跃接收设备，未人为重发。11 月 5 日 03:30 备份成功，摘要和归档目录校验通过；完整异机恢复仍未验收。详见 [11 月 6 日验证](docs/operations/CVM_VALIDATION_20261106.md)。

## 11 月 5 日续查：本地分类缺口已补齐，真机待复测

只读核对已发送业务请求，确认存在 `priority` 而缺少 Android 本地 `category`。极光官方要求华为本地分类与优先级配套，WORK 对应 CATEGORY_REMINDER / 默认重要性，厂商云端 WORK 参数不替代本地参数。仅 CVM 新请求补齐 `CATEGORY_REMINDER` / `priority=0`，旧 CID 和已保存请求保持原样；未改变 intent / extras，未重发旧消息。来源 `a3a0186`，170 项本机回归及服务端构建通过，已部署 `/opt/susu-cvm/releases/cvm-category-a3a0186`，前一目录保留。**没有真实手机验证，不能认定已经解决不展示。** 详见 [11 月 5 日续查](docs/operations/CVM_PUSH_20261105.md)。

首次每日备份已于 11 月 4 日 03:30:01 实际执行成功，归档摘要和目录可读验证通过。00:42 服务端维护正常，active 设备 2 台；5 条 pending 均无活跃接收设备，不是已登记手机的可发送积压。

**11 月 5 日 08:06 实测补充（影响上面的归因）**：手工重发 11 月 4 日 23:09 那条真实业务请求的完整载荷（去掉 cid，`display_foreground=1`，保留 `intent` 与 5 个 `extras`），用户**下拉通知栏可以看到**，内容为“苏宿 / 投票有了新结果，打开查看最新状态”；用户同学也**确认收到过当晚 23:09 的原发通知**。据此：

- 真实载荷（`intent`、UUID `extras`、`priority`）**不是**不展示的原因；厂商通道与真实业务链路均已验证可用。
- 用户那台不弹窗的直接原因是 `susu_results`（“结果与完成”）渠道为 `DEFAULT` 重要性、无声音、无震动，**只静音入栏**；只有 `susu_actions`（“投票与待办”）是 HIGH。此前把“没有通知”当成故障，部分是期望弹窗造成。
- 23:09 那条的 `audience` 是同学的设备，`POLL_APPROVED` 不推给操作方，所以用户自己收不到属预期。
- 仍未实测：`susu_actions`（投票开始，HIGH）在真机后台 / 锁屏时是否弹窗。这是本项唯一剩余空白，复测优先用它。
- 若要让结果类也弹窗，需换新 channel id（如 `susu_results_v2`）：Android 的 NotificationChannel 创建后 App 无法再提高 importance，老版本设备必须先升级。

**11 月 5 日 09:15：所有通知改为 HIGH，并新增投票中途提醒**

- 服务端 `makeJPushPayload` 统一 `channel_id='susu_actions'`、`priority=1`；worker 里另一会话加的 `android.priority=0` 同时改为 1（否则会覆盖）。已部署 `cvm-reminders-20261105T0115Z`，**客户端不用重装**。
- 新增增量迁移 `20261105_poll_reminders`：投票创建满 12 小时、以及剩余不足 2 小时，各给**仍未投票**的合格成员推一次 `POLL_REMINDER`；用 `poll+stage` 唯一 `event_key` 幂等，投票结束或已投则不发。用户在提出“每小时推送”后接受了这个三节点方案。
- 验证：`susu_cvm_ci` 完整 bootstrap 通过；事务内功能测试得到 3 条 12 小时提醒、0 条重复、2 条临期（已投者排除），共 5 条通知与 5 条 outbox，随后回滚并删除测试库；`pnpm check` 170 项通过。
- **真机未验收**：12 小时门槛无法即时构造，需等一次真实长投票自然触发。详见 [投票提醒实现](docs/operations/CVM_POLL_REMINDERS_20261105.md)。

## 11 月 4 日晚历史：真机推送未通

华为 P70 / HarmonyOS 4.2 两台实机安装 0.3.8，App 内能看到消息，但**通知栏 / 横幅 / 锁屏始终没有系统通知**，锁屏与杀进程状态均如此。当晚做了 13 条对照推送与只读核查，**结论是未修复**。

- 已核对服务端发送、设备登记、极光受理、厂商通道及公开签名配置；这不能排除本地分类缺口或终端展示限制。原始观察见 [诊断记录](docs/operations/CVM_PUSH_20261104.md)。
- 当晚改动：`display_foreground` 由 `'0'` 改为 `'1'`，部署 `/opt/susu-cvm/releases/cvm-pushfx-20261104T1505Z`，168 项回归通过；11 月 5 日已随 `a3a0186` 备份，删除了未经验证的“已证实修复前台问题”代码注释。
- **部署后 23:09 的真实通知用户仍未收到**，所以不能认为推送已修好，也不能再对外写“通知已交付”。
- 当晚建议核对真实请求与手工请求；11 月 5 日已核对真实请求安全参数，发现上述本地分类缺口。没有取得 T11 的完整原始请求，未声称已逐字段还原 T11，也没有证据认定 intent / UUID extras 是根因。
- 离线对照曾观察约 5 分钟延迟；归因于心跳后切厂商通道仍是推测，未取得供应商侧路径日志。

## CVM 当前服务与通知

- PostgreSQL + Node 独立测试后端，`https://192.0.2.10` 使用专用 CA，只由独立 APK 对该 IP 信任；不要求手机安装系统证书，不关闭 TLS 校验。数据库无 TCP 监听，8787 仅回环。
- 服务端当前 `/opt/susu-cvm/releases/cvm-reminders-20261105T0115Z`，历史分类修复目录及回滚版本保留。11 月 5 日已追加提醒迁移，不重跑旧库初始化。
- 发送 **enabled=true / mode=production / testRegistrationIds=0**。事件驱动 daemon 加 15 秒恢复检查，已替代 CVM 原每分钟 timer；不是 CloudBase 的每 15 分钟调度。历史 held 过期，不补发。
- 独立华为 AppID `100000001`，新极光“苏宿 CVM”通道已启用，WORK 分类审核通过。用户已明确授权相应凭据目的地，密钥只留服务端/控制台，不进 Git、APK 或 CI。
- 11 月 4 日 00:36 只读核验：HTTPS `{ok:true}`，API / push / nginx active；API 和 push 的 NRestarts 均为 0。维护成功时间 00:36:16，设备 active=0，队列 32 expired / 1 sent，无 pending / sending。该 sent 为既有验收记录，不是本轮新发送或实体手机回执。
- 最新自动备份摘要及归档目录校验通过；首次 03:30 已成功，详见 [11 月 5 日续查](docs/operations/CVM_PUSH_20261105.md)。先前手动备份另有 0600 本机副本，历史快照见 [11 月 4 日发布后检查](docs/operations/CVM_POST_RELEASE_20261104.md)。

## 下一步与边界

P70 已确认收到过真实业务通知。当前重点是高优先级横幅 / 锁屏展示及两阶段提醒的真机复测，不能把极光受理或服务端 sent 当作手机展示回执。用户回来后，按一次普通业务事件记录触发时间、桌面 / 锁屏状态和通知栏结果；若仍失败，再结合当次供应商回执和终端日志定位，不连续发送对照消息制造干扰。荣耀 / vivo 厂商通道未接通，受后台保活与省电影响。强行停止后需重新打开，不承诺此状态送达。

CVM 为一个月试用资源，准确到期日尚未核实，不自动续费。HTTPS 叶证书约 （证书到期日见部署配置） 到期，尚无自动续签。异机完整恢复、长期资源用量及真实数据迁移仍未验收。没有用户反馈时优先检查已部署服务，不反复发包或人为制造通知。

## 保留的 CloudBase 版本

默认 [下载页](https://baoxiaopai.github.io/susu-downloads/)仍保留 **0.3.7 / build4“苏宿云端体验”**，包名 `com.dorm.cleaner.cloudbaseverify`。该包华为 AppID `100000002`，发送已开启、每 15 分钟处理，厂商通道及 WORK 分类已完成。11 月 2 日的设备 0 和维护 11:23 是历史快照，不当作当前统计。

旧版详情见 [0.3.7 交付](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)、[CloudBase 用户指南](docs/USER_GUIDE.md)和 [CloudBase 手机验收表](docs/operations/ANDROID_0.3.7_ACCEPTANCE.md)。不要把其调度间隔、身份或厂商配置套用 CVM。CloudBase 服务端凭据记录的到期时间为北京时间 （原凭据到期时间已省略），到期前需按原用途安排轮换；旧服务未因 CVM 上线而停止。

**轮换与验收**

1. 在目标环境 `susu-example-project` 的管理控制台核对 `example-worker` 的有效期，以及函数 `susu-notifications` 最近一次配置更新时间和调度结果。若已轮换，核实新凭据对应的有效期。
2. 若仍使用原凭据，在同一环境为该函数换用同用途、30 天有效的服务端 key，仅更新函数的 `CLOUDBASE_APIKEY`。记录变更时间和新到期日，验收前保留仍有效的旧 key 作为回退。
3. 等待下一次 15 分钟自然调度，核对该次函数执行成功，再从 CloudBase 数据库只读查询 `SELECT maintenance_last_run_at FROM dorm_private.push_delivery_config WHERE singleton`，确认时间晚于配置变更。函数的 `validate-provider` 单独检查极光，不能用它验收 CloudBase 数据库鉴权。

11 月 29 日本地使用模拟 401 验证，旧版函数在第一个数据库维护调用处中断，尚未领取通知。独立 CVM 0.3.8 通过本机数据库运行，模拟空队列通过。当天 12:35:27 在 CVM 实际查到最近成功维护时间 12:35:14，正式发送已开启，待发和发送中均为 0。
