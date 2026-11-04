# 当前交接入口

更新：2026-11-05。先读 `AGENTS.md`、本文件和最新诊断记录。`HANDOFF.md` 保留交付历史，**后续华为真机不展示问题优先于早先模拟器通过记录，当前未确认修复**。保留 `docs/STATUS.md` 等原有未提交工作。

## 当前独立体验：CVM 0.3.8 / code 2

- **已发布**，不是准备中：[独立下载页](https://baoxiaopai.github.io/susu-downloads/cvm/) / [公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)。App 为“苏宿 CVM 测试”，包名 `com.dorm.cleaner.cvmtest`，原 CVM 签名覆盖 code 1，保留会话和记录。
- 用户要求保留以前版本。旧 CloudBase / preview 包、后端、数据、签名、默认下载清单及历史 APK 均保留；不要跨包覆盖、卸载清数据或擅自停旧服务。CVM 不与旧后端共享邀请码或身份，真实数据迁移尚未执行。
- APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，标签 `v0.3.8-cvm.1`。SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节。安装及来源见 [0.3.8 发布记录](docs/operations/VERSION_0.3.8_CVM.md)。
- 类型检查、168 项回归、平台导出与同提交 CI 通过。Android 31 AOSP 模拟器验收通过覆盖升级保留会话、远端操作实时刷新、完整业务、后台远程通知、点击对应投票和关闭注销。旧 CloudBase 保持安装。**这些结果不能替代华为 / 荣耀 / iQOO 实体手机验收。**

## 11 月 5 日续查：本地分类缺口已补齐，真机待复测

只读核对已发送业务请求，确认存在 `priority` 而缺少 Android 本地 `category`。极光官方要求华为本地分类与优先级配套，WORK 对应 CATEGORY_REMINDER / 默认重要性，厂商云端 WORK 参数不替代本地参数。仅 CVM 新请求补齐 `CATEGORY_REMINDER` / `priority=0`，旧 CID 和已保存请求保持原样；未改变 intent / extras，未重发旧消息。来源 `a3a0186`，170 项本机回归及服务端构建通过，已部署 `/opt/susu-cvm/releases/cvm-category-a3a0186`，前一目录保留。**没有真实手机验证，不能认定已经解决不展示。** 详见 [11 月 5 日续查](docs/operations/CVM_PUSH_20261105.md)。

首次每日备份已于 11 月 4 日 03:30:01 实际执行成功，归档摘要和目录可读验证通过。00:42 服务端维护正常，active 设备 2 台；5 条 pending 均无活跃接收设备，不是已登记手机的可发送积压。本轮没有人工发测试推送或新 APK，用户继续用 0.3.8 复测即可。

## 11 月 4 日晚历史：真机推送未通

华为 P70 / HarmonyOS 4.2 两台实机安装 0.3.8，App 内能看到消息，但**通知栏 / 横幅 / 锁屏始终没有系统通知**，锁屏与杀进程状态均如此。当晚做了 13 条对照推送与只读核查，**结论是未修复**。

- 已核对服务端发送、设备登记、极光受理、厂商通道及公开签名配置；这不能排除本地分类缺口或终端展示限制。原始观察见 [诊断记录](docs/operations/CVM_PUSH_20261104.md)。
- 当晚改动：`display_foreground` 由 `'0'` 改为 `'1'`，部署 `/opt/susu-cvm/releases/cvm-pushfx-20261104T1505Z`，168 项回归通过；11 月 5 日已随 `a3a0186` 备份，删除了未经验证的“已证实修复前台问题”代码注释。
- **部署后 23:09 的真实通知用户仍未收到**，所以不能认为推送已修好，也不能再对外写“通知已交付”。
- 当晚建议核对真实请求与手工请求；11 月 5 日已核对真实请求安全参数，发现上述本地分类缺口。没有取得 T11 的完整原始请求，未声称已逐字段还原 T11，也没有证据认定 intent / UUID extras 是根因。
- 离线对照曾观察约 5 分钟延迟；归因于心跳后切厂商通道仍是推测，未取得供应商侧路径日志。

## CVM 当前服务与通知

- PostgreSQL + Node 独立测试后端，`https://192.0.2.10` 使用专用 CA，只由独立 APK 对该 IP 信任；不要求手机安装系统证书，不关闭 TLS 校验。数据库无 TCP 监听，8787 仅回环。
- 服务端当前 `/opt/susu-cvm/releases/cvm-category-a3a0186`，前一 `cvm-pushfx-20261104T1505Z` 保留。WSS、API 及数据库 schema 未变；仅重启通知 daemon，历史迁移、备份和回滚目录保留。
- 发送 **enabled=true / mode=production / testRegistrationIds=0**。事件驱动 daemon 加 15 秒恢复检查，已替代 CVM 原每分钟 timer；不是 CloudBase 的每 15 分钟调度。历史 held 过期，不补发。
- 独立华为 AppID `100000001`，新极光“苏宿 CVM”通道已启用，WORK 分类审核通过。用户已明确授权相应凭据目的地，密钥只留服务端/控制台，不进 Git、APK 或 CI。
- 11 月 4 日 00:36 只读核验：HTTPS `{ok:true}`，API / push / nginx active；API 和 push 的 NRestarts 均为 0。维护成功时间 00:36:16，设备 active=0，队列 32 expired / 1 sent，无 pending / sending。该 sent 为既有验收记录，不是本轮新发送或实体手机回执。
- 最新自动备份摘要及归档目录校验通过；首次 03:30 已成功，详见 [11 月 5 日续查](docs/operations/CVM_PUSH_20261105.md)。先前手动备份另有 0600 本机副本，历史快照见 [11 月 4 日发布后检查](docs/operations/CVM_POST_RELEASE_20261104.md)。

## 下一步与边界

两台 P70 已登记，当前重点为本轮参数补齐后的业务通知展示复测。用户回来后，按一次普通业务事件记录触发时间、桌面 / 锁屏状态和通知栏结果；若仍失败，再结合当次供应商回执和终端日志定位，不连续发送对照消息制造干扰。荣耀 / vivo 厂商通道未接通，受后台保活与省电影响。强行停止后需重新打开，不承诺此状态送达。

CVM 为一个月试用资源，准确到期日尚未核实，不自动续费。HTTPS 叶证书约 （证书到期日见部署配置） 到期，尚无自动续签。异机完整恢复、长期资源用量及真实数据迁移仍未验收。没有用户反馈时优先检查已部署服务，不反复发包或人为制造通知。

## 保留的 CloudBase 版本

默认 [下载页](https://baoxiaopai.github.io/susu-downloads/)仍保留 **0.3.7 / build4“苏宿云端体验”**，包名 `com.dorm.cleaner.cloudbaseverify`。该包华为 AppID `100000002`，发送已开启、每 15 分钟处理，厂商通道及 WORK 分类已完成。11 月 2 日的设备 0 和维护 11:23 是历史快照，不当作当前统计。

旧版详情见 [0.3.7 交付](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)、[CloudBase 用户指南](docs/USER_GUIDE.md)和 [CloudBase 手机验收表](docs/operations/ANDROID_0.3.7_ACCEPTANCE.md)。不要把其调度间隔、身份或厂商配置套用 CVM。CloudBase 服务端凭据记录的到期时间为北京时间 （原凭据到期时间已省略），到期前需按原用途安排轮换；旧服务未因 CVM 上线而停止。
