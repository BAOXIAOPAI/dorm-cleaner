# 当前交接入口

更新：2026-11-03。先读 `AGENTS.md`、本文件及所链接的最新交付记录。根目录尚未提交的 `HANDOFF.md` 和 `docs/STATUS.md` 首页包含旧 Supabase / 0.3.4 阶段的信息，不能覆盖后续 CloudBase 的实际交付结果；本轮保留这些原有工作，不混入提交。

## 当前可安装版本

- [固定下载页](https://baoxiaopai.github.io/susu-downloads/)提供 **0.3.7 / build4“苏宿云端体验”**，包名 `com.dorm.cleaner.cloudbaseverify`，后端为独立 CloudBase PostgreSQL。
- 本包可覆盖同包名 build3；旧 `com.dorm.cleaner.preview` 的 0.3.4 为独立旧包，使用不同更新清单，不交叉覆盖。不要通过换包名、换证书或清除本机数据来处理升级。
- 0.3.7 源码为 `73f7014a7bc4eb39942a95e50b7f2c4814c3c4a8`，已公开发布 [v0.3.7-cloudbase.1](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.7-cloudbase.1)。详见 [0.3.7 交付记录](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)。

## 当前通知状态

- CloudBase 发送已开启，`enabled=true`、`mode=production`，不是旧 Supabase 阶段的关闭状态。
- 唯一定时触发器每 15 分钟维护和处理一批通知；这不保证设备离线、系统强行停止或高积压时仍能在一小时内送达。
- 11 月 2 日只读核验：最近自动维护成功为北京时间 11:23:04，活跃设备登记为 0；队列仅有原先 53 个 expired 信封，没有 pending / sending 积压。没有向伪造设备发送测试消息。
- 用户需安装新版、同意 SDK 用途并开启系统通知，完成设备登记后才能验收真实送达。活跃登记为 0，不能解释成“已有设备均送达成功”。
- 新包华为 AppID 为 `100000002`；11 月 2 日已完成极光华为通道保存核验，“工作事项提醒”分类已审核通过，服务端新请求已使用 WORK 分类（提交 `3482922`）。不要套用旧包的 AppID `100000003`。荣耀 / vivo 厂商通道未接通；华为真实设备送达仍待验收。

## 本轮确认与下一步

发布时类型检查及 147 项回归通过；11 月 2 日华为分类更新后为 148 项，11 月 3 日本机 `pnpm check` 复核通过。独立线上清单解析、build3 升级和跨包拒绝检查通过；CloudBase 环境、发送配置、最近维护时间及唯一触发器已只读核验。详见 [11 月 2 日巡检](docs/operations/POST_RELEASE_AUDIT_20261102.md)及 [0.3.7 最新交付记录](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)。11 月 3 日仅校正文档，没有发布新 APK、修改生产业务或发送开关。

下一步按 [手机验收表](docs/operations/ANDROID_0.3.7_ACCEPTANCE.md)验证登记、前台 / 后台 / 锁屏、点击冷启动、换身份与正常国内网络；安装和日常操作见 [用户指南](docs/USER_GUIDE.md)。无需重复配置已完成的华为通道。将来若需重新登录、接受协议或新增密钥跨服务传输，按当次实际授权办理。

服务端凭证到期时间在 0.3.7 交付记录中为北京时间 （原凭据到期时间已省略）；到期前需在原用途和权限范围内安排轮换。不要打印、提交或公开密钥。
