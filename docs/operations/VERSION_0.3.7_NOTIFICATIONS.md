# 0.3.7 云端体验版：后台通知

本轮面向 `com.dorm.cleaner.cloudbaseverify`（“苏宿云端体验”），versionName `0.3.7`、versionCode `4`。延续 build3 的包名和测试签名，可覆盖升级；旧 `com.dorm.cleaner.preview` 使用独立更新清单，不交叉升级。此包仍是内部体验版，使用模板测试证书。

## 2026-11-02 华为通道完成接通

- 浏览器权限恢复，用户重新登录华为并明确授权将本应用 App Secret 保存到极光同名应用的华为通道。仅厂商控制台持有该服务端参数；没有将其加入 App、函数源码或 Git。
- 极光显示“华为 · 已启用”，AppID `100000002`、标题“苏宿”、入口 `com.dorm.cleaner.cloudbaseverify.MainActivity`；页面当前厂商配置为 1/8。无密钥截图保存在忽略目录 `dist/huawei-channel-enabled.png`。
- 华为申请记录已显示 2026-11-01 20:22:15 的“工作事项提醒”**审核通过**；截图 `dist/huawei-category-approved.png`。下文“待接通/审核中”保留为前一阶段记录，以本段为最新状态。
- CloudBase 新请求携带 `classification=1`、`huawei.category=WORK`、`importance=NORMAL`；已持久化请求重试时保持原始内容，旧 Supabase 推送逻辑未修改。分类参数依据 [极光官方分类指南](https://docs.jiguang.cn/jpush/client/Android/android_channel_id)。
- 本地 `pnpm check` 148 项回归通过，独立函数类型检查与打包通过。更新 `susu-notifications` 代码后状态 Active，实际调度返回 `BATCH_COMPLETED`、claimed=0、errors=0，请求 `example-request-id`。更新前函数包备份于 `dist/backups/20261102-before-huawei-work-function`。
- 仅服务端与厂商配置改变，已发布 0.3.7/4 APK 无需重装。仍未取得真实设备离线送达、横幅、锁屏和冷启动点击的验收结果，不能将配置成功称为手机已送达。

## 本轮能力

- 登录云端宿舍后首次提供系统通知开启入口，明确征得极光及厂商 SDK 同意，再申请 Android 通知权限。拒绝后可从消息页重新开启；关闭会停止设备推送并注销登记。
- 服务端每 15 分钟处理一批新投票、投票结果和打扫完成通知；不依赖有人打开 App。轮到打扫由通过投票后对应成员收到待办提醒。过期投票由同一定时任务维护。
- 投票与待办使用高重要性系统通知渠道，结果与完成使用普通渠道；横幅、声音、锁屏由系统权限和用户设置决定。通知点击读取已认证的云端消息后打开对应任务；锁屏正文不包含昵称、任务名称、邀请码或 PIN。
- 有限批量、租约、同一 CID 重试和发送前状态校验，避免已读、过期、已投票或身份变更后的旧提醒继续下发。平台受理不等于手机送达。
- 云端安装包从 `/cloudbase/latest.json` 检查更新，旧版继续使用 `/latest.json`。

## 服务与厂商配置

- CloudBase 测试环境 `susu-example-project`，函数 `susu-notifications`，唯一 timer `susu-quarter-hour`，cron `0 8,23,38,53 * * * * *`。256 MB、110 秒、每批上限 8 条、并发 4；空队列立即结束，没有常驻轮询。低流量每天 96 次调度，不能据此承诺固定账单或无限积压均一小时到达。
- 为云端体验包单独创建极光应用“苏宿云端体验”，AppKey 与 Android 包名一致；服务端凭证检查实际返回 200。旧“苏宿”推送应用不改包名。
- 2026-11-01 20:34:20 开启服务端发送，`enabled=true`、`mode=production`，仅对明确同意并登记的设备推送新事件。开启前配置与计数备份于忽略目录 `dist/backups/20261101-before-037-enable.json`（0600）。历史 53 个 held 推送信封转为过期，69 条个人消息全部保留；开启时真实活跃设备数为 0。实际调用调度返回 `BATCH_COMPLETED`、claimed=0、errors=0（请求 `example-request-id`），不是手机送达证明。
- 华为 AppID `100000002`，配置本包名及 build3 证书 SHA-256；客户端仅包含不含密钥的公开配置。推送服务已开通；“工作事项提醒”于 2026-11-01 20:22:15 提交，状态为审核中。审核前遵循默认配额，不提前标记分类获批。
- 华为与极光之间的通道保存核验：待完成。极光控制台曾出现 `Failed to fetch`、`ERR_CONNECTION_CLOSED`，随后本地浏览器工具返回 `Local browser use is disabled in Work settings`；用户表示没有改动设置，再查仍相同。不得据华为侧开通就声称整条厂商链路已验收。
- 荣耀、vivo 等独立厂商通道未接通；普通 Android 后台可依赖极光连接，但进程被清除、省电限制、强行停止等场景不能保证送达。纯 HarmonyOS NEXT 不在此 Android APK 验收范围。
- CloudBase 服务端 key 有效期至 （原凭据到期时间已省略）（北京时间），届时需轮换。所有服务端密钥仅保存于函数或厂商控制台，不进入 App、源码、公开发布资料。

## 已完成验证与验收边界

- 源码提交 `73f7014a7bc4eb39942a95e50b7f2c4814c3c4a8`：本地 `pnpm check`，147 项业务回归通过。
- GitHub Check app [41305565634](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41305565634) 通过：类型检查、通知函数打包、147 项回归、5 组全新 PostgreSQL 数据库隔离/事务回归、Web 与 Android JS 导出。
- Android 原生构建 [41305565348](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41305565348) 成功。安装包 artifact `susu-cloudbase-business-preview`，发布前另做本地签名、版本和目标配置核验；构建成功不是实际手机安装与送达验收。
- 已运行 `scripts/verify-cloudbase-apk.cjs`：包名、versionName 0.3.7 / versionCode 4、build3 证书匹配、v2 签名有效、ZIP 完整、JS 后端/公开推送配置以及原生 Manifest 的华为 AppID/极光 AppKey 均通过。APK 为 64,784,816 字节，SHA-256 `e76e8e40e45f6a8b03118d64845111729ff05b0a33adf993ef54d4c9ab24ec51`。下载的 artifact ZIP 另与 GitHub artifact digest 一致。私钥块扫描通过；没有将服务端密钥用于客户端配置。
- 已发布 [v0.3.7-cloudbase.1](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.7-cloudbase.1)，远端 APK asset 的 size、state、digest 与本地核验结果一致。独立更新清单通过实际客户端解析器；build3 可升级，旧 preview 清单与跨包拒绝规则保持有效。
- [下载页](https://baoxiaopai.github.io/susu-downloads/) 发布提交 `d6761adbc368d31b01fba55ec2c3e4e5df1af47d`；[Pages 部署 41308117616](https://github.com/BAOXIAOPAI/susu-downloads/actions/runs/41308117616) 成功。公网 HTTP 核验首页、JS、CloudBase 清单和旧清单均为 200；云端版显示 0.3.7/4、APK SHA 一致，旧清单仍为原包名。浏览器工具禁用，因此没有宣称完成本轮实际界面操作或视觉验收。
- 云端自动调度成功时间已核对到开启后的 2026-11-01 20:38:03；真实极光凭证预检通过，不发送伪造设备通知。
- 尚待用户安装本轮 APK 后统一验收：真实设备注册、后台/锁屏/横幅、通知点击冷启动、身份切换以及厂商离线送达。代码检查和构建成功不能替代这些真机结果。

## 回滚

管理端调用 `public.set_push_delivery_enabled(false)` 可立即停止领取新推送，保留业务消息；需要时移除唯一 timer。首次开启会将历史 held 推送信封标记过期，保留个人消息，防止积压旧提醒集中弹出。数据库迁移历史和业务记录不删除。客户端保留源码与签名记录；Android 不能常规覆盖降级到更小 versionCode，需要以更高 versionCode 构建回退版本。
