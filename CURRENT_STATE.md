# 当前交接入口

更新：2026-11-04。先读 `AGENTS.md`、本文件和最新发布记录。`HANDOFF.md` 顶部为最新 CVM 交付，下方保留历史；其中“发送关闭”“尚未发布”不能覆盖后续验收结果。保留 `docs/STATUS.md` 等原有未提交工作。

## 当前独立体验：CVM 0.3.8 / code 2

- **已发布**，不是准备中：[独立下载页](https://baoxiaopai.github.io/susu-downloads/cvm/) / [公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)。App 为“苏宿 CVM 测试”，包名 `com.dorm.cleaner.cvmtest`，原 CVM 签名覆盖 code 1，保留会话和记录。
- 用户要求保留以前版本。旧 CloudBase / preview 包、后端、数据、签名、默认下载清单及历史 APK 均保留；不要跨包覆盖、卸载清数据或擅自停旧服务。CVM 不与旧后端共享邀请码或身份，真实数据迁移尚未执行。
- APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，标签 `v0.3.8-cvm.1`。SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节。安装及来源见 [0.3.8 发布记录](docs/operations/VERSION_0.3.8_CVM.md)。
- 类型检查、168 项回归、平台导出与同提交 CI 通过。Android 31 AOSP 模拟器验收通过覆盖升级保留会话、远端操作实时刷新、完整业务、后台远程通知、点击对应投票和关闭注销。旧 CloudBase 保持安装。**这些结果不能替代华为 / 荣耀 / iQOO 实体手机验收。**

## CVM 当前服务与通知

- PostgreSQL + Node 独立测试后端，`https://192.0.2.10` 使用专用 CA，只由独立 APK 对该 IP 信任；不要求手机安装系统证书，不关闭 TLS 校验。数据库无 TCP 监听，8787 仅回环。
- 服务端 `/opt/susu-cvm/releases/cvm-push-e9130b9`；增量迁移、升级前隔离还原及回滚目录保留。WSS 只发宿舍变更指针，仍由 RPC 授权读取内容；后台断连、前台补同步，保留兜底同步。
- 发送 **enabled=true / mode=production / testRegistrationIds=0**。事件驱动 daemon 加 15 秒恢复检查，已替代 CVM 原每分钟 timer；不是 CloudBase 的每 15 分钟调度。历史 held 过期，不补发。
- 独立华为 AppID `100000001`，新极光“苏宿 CVM”通道已启用，WORK 分类审核通过。用户已明确授权相应凭据目的地，密钥只留服务端/控制台，不进 Git、APK 或 CI。
- 11 月 4 日 00:36 只读核验：HTTPS `{ok:true}`，API / push / nginx active；API 和 push 的 NRestarts 均为 0。维护成功时间 00:36:16，设备 active=0，队列 32 expired / 1 sent，无 pending / sending。该 sent 为既有验收记录，不是本轮新发送或实体手机回执。
- 最新私有备份摘要及归档目录校验通过；已保留 0600 本机副本。每日 03:30 首次自动触发尚未到时，不提前标记通过。详见 [11 月 4 日发布后检查](docs/operations/CVM_POST_RELEASE_20261104.md)。

## 下一步与边界

实体手机在国内网络上安装 / 覆盖 CVM 版，在消息页阅读用途并开启通知，确认“设备已登记”，再分别验证桌面后台、锁屏、点击冷启动和换身份。华为实体离线送达仍待实测；荣耀 / vivo 厂商通道未接通，受后台保活与省电影响。强行停止后需重新打开，不承诺此状态送达。

CVM 为一个月试用资源，准确到期日尚未核实，不自动续费。HTTPS 叶证书约 （证书到期日见部署配置） 到期，尚无自动续签。异机完整恢复、长期资源用量及真实数据迁移仍未验收。没有用户反馈时优先检查已部署服务，不反复发包或人为制造通知。

## 保留的 CloudBase 版本

默认 [下载页](https://baoxiaopai.github.io/susu-downloads/)仍保留 **0.3.7 / build4“苏宿云端体验”**，包名 `com.dorm.cleaner.cloudbaseverify`。该包华为 AppID `100000002`，发送已开启、每 15 分钟处理，厂商通道及 WORK 分类已完成。11 月 2 日的设备 0 和维护 11:23 是历史快照，不当作当前统计。

旧版详情见 [0.3.7 交付](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)、[CloudBase 用户指南](docs/USER_GUIDE.md)和 [CloudBase 手机验收表](docs/operations/ANDROID_0.3.7_ACCEPTANCE.md)。不要把其调度间隔、身份或厂商配置套用 CVM。CloudBase 服务端凭据记录的到期时间为北京时间 （原凭据到期时间已省略），到期前需按原用途安排轮换；旧服务未因 CVM 上线而停止。
