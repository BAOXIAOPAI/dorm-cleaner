# 下载分发与通知实施记录

更新：2026-10-30。

## 已交付的固定入口

- [苏宿安卓下载页](https://susu-android-download.qyy197.chatgpt.site)：公开访问，提供安装包、版本说明、安装指南、分享和二维码。
- [公开安装包仓库](https://github.com/BAOXIAOPAI/susu-downloads)：只保存公开发行资料。应用源码仓库继续私有。
- App 新增“我的寝室 → 版本与下载”；安卓可主动检查更新，网页预览可打开下载页。检查失败不会影响寝室业务。
- 版本检查校验格式、发布仓库、包名、versionCode、最低 Android 版本和撤回标记。下载交给浏览器和系统安装器；当前未接入 OTA。

下载站独立源码位于本机 `download_site/`，拥有自己的 Sites 源码仓库，主项目忽略该目录，避免把两个 Git 仓库混为一体。项目 ID 保存在其 `.openai/hosting.json`；后续复用，不要重复创建站点。

## 0.3.3 安装包

- 版本 `0.3.3`，versionCode `6`，沿用现有体验包名和私有签名。
- [原生构建 40903560278](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560278)通过；构建产物完整 SHA-256 与 GitHub 一致。
- 签后 APK SHA-256：`9b725ae6158f8c4afe3adef638d85bd7bb9e55f1e600b3ecbc0a049289952c62`。
- 版本清单用模拟安卓 User-Agent 无登录访问，返回 HTTP 200 / JSON。浏览器已验证版本面板显示 0.3.3；真正的 Android 安装与系统跳转仍待真机验证。

## 通知目前做到哪里

已完成并通过 PostgreSQL 回归的增量迁移：

- [通知基础迁移](migrations/20261029_notification_foundation.sql)：在同一事务里保存投票发起、通过、未通过、超时和完成事件、个人消息与发送意图。
- 冻结投票收件范围；直接通过不先发送投票邀请；当班人的结果与任务合并；重复 Done 不重复新增事件，舍长代确认归实际当班人。
- 个人消息按当前 auth 身份隔离；换机重新绑定后旧身份失去访问权。已读操作只允许本人执行。
- 有供调度器调用的超时结算入口。发送意图默认 `held`，没有配置服务商时不会标成已发送。
- [回退脚本](migrations/20261029_notification_foundation.rollback.sql)只停用触发器和已读写入，保留已有消息及业务数据。

**这些迁移尚未执行到现有 Supabase 项目；消息中心、设备 Token 生命周期、发送器、重试 / 回执、Cron 调度与厂商 SDK 尚未接通。当前手机端仍只有原来的本地提醒，不能宣称已具备可靠后台通知。**

室友设备已确认：华为、荣耀、iQOO。按华为 / 荣耀 / vivo 厂商通道评估聚合推送，候选极光；不依赖假定可用的 Google Play。用户暂无极光开发者账号，约定后续一起配置。厂商资格及这些具体机型的后台效果仍需验证。

## 上线通知基础前的操作

1. 导出现有数据库结构与数据备份，核对当前投票、任务和历史数量；只在新建可丢弃库执行 `tests/cloud.integration.sql`。
2. 单独执行通知基础迁移，不重新执行新库初始化脚本 `DATABASE.sql`。迁移不回填历史通知，不修改现有 PIN、成员绑定、排班或任务状态。
3. 使用两个专门的测试成员验证个人消息隔离、投票和完成通知，确认业务请求与消息同时提交。先保持 Outbox 为 `held`。
4. 确认 Supabase Cron 可用后，另行配置每分钟调用 `dorm_private.expire_due_notification_polls()`。记录 job ID；回退时取消此 job，避免遗留定时任务。
5. 客户端消息中心和厂商推送通过后，再启用新事件的发送。不要直接把全部历史 `held` 队列改成 pending，避免迟到催办和群体补弹。
6. 上线设备绑定时必须同步处理退出、身份切换、同成员换机和 Token 轮换；当前迁移没有提供设备注册接口。

## 后续发布安装包

1. 递增 `app.json` 的版本和 versionCode，保持现有体验包名 `com.dorm.cleaner.preview`、原私有签名。
2. 通过检查与原生构建后，使用 `scripts/sign-android-preview.cjs` 签署。核验 `.build.json`、SHA-256 和证书指纹；不能把未签名 CI artifact 直接分发。
3. 先上传版本化 APK 与 SHA 文件到公开分发仓库，核对远程 digest；源码仓库的私有 Release 同时保留备份。
4. 最后更新下载站 `dist/latest.json` 的版本、大小、hash、地址及说明，按 Sites 技能发布同一个站点。固定网址和二维码无需改变。
5. 问题版本从清单撤下；需要保数据回退时，用旧代码、原签名和更高 versionCode 发布修复包。

## 验证记录

源提交 `5c0d5bea81e08413a708d407fcf5b17d7c19d499`：

- 本地 `pnpm check`：44 项回归通过，类型检查通过。
- 本地 Web / Android JS 导出通过。Android JS 导出不等于可安装 APK。
- [GitHub 检查 40903560322](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560322)：通过，含一次迁移重复执行及真实 PostgreSQL 通知回归。
- 下载页手机宽度布局、安装指南跳转、线上页面可访问已检查。实际手机下载安装、二维码扫码及原生检查更新交互仍需真机反馈。
- 通知数据回归在隔离 CI 数据库完成，没有在真实寝室库执行测试。

## 通知超时补充回归

复核补充了客户端读取触发惰性超时的场景：超时必须记为系统事件，不能把刷新者记为裁决人并漏掉其发送意图。修复位于提交 `56e6e24a7106cfe56a10a7fc65af4c7f8b5b5daa`，新增 authenticated 读取路径的回归；[检查 40978348293](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40978348293)的业务、平台导出和 PostgreSQL 检查全部通过。此修复只影响尚未上线的通知迁移，APK 仍对应已验证的原生源提交。

## 最终发布核验

- [公开安装包](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.3-preview.1)与[私有回滚备份](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.3-preview.1)均已发布，APK 大小 61,947,426 字节；两处 GitHub 资产 digest 与本机签后 SHA-256 一致。
- 下载站版本 2 已上线，对应独立源码提交 `16664e6720ad507b6b4c41d1419336b848fef6b0`。固定网址与二维码保持一致。
- 线上清单无登录安卓请求返回 200，应用实际解析函数验证通过；旧 versionCode 5 可升级，当前 versionCode 6 不提示重复升级。
- 浏览器已核对线上 0.3.3 版本、实际下载地址与响应式布局。APK 静态核验确认实际 Manifest 的名称、包名、版本、两种 ABI、三份字体以及更新入口。
- 原生安装、覆盖升级、系统安装器和原生检查更新仍待真实手机体验；后台远程推送及通知迁移尚未上线。
