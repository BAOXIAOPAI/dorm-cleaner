# 苏宿：新会话交接（2026-11-03）

## 最新交付：CVM 0.3.8 实时同步及独立通知

用户已反馈 CVM 独立包业务测试无异常，要求继续 realtime 通知并交付可用版本，同时保留以前版本。**现已完成 0.3.8 / code 2，原 CVM 包名和签名覆盖升级，旧 CloudBase 保留。** 详情见 [0.3.8 发布记录](docs/operations/VERSION_0.3.8_CVM.md)和 [实时升级记录](docs/operations/CVM_REALTIME_20261103.md)。

- APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，源码标签 `v0.3.8-cvm.1`。最终签名包 SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节；[下载页](https://baoxiaopai.github.io/susu-downloads/cvm/) / [Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)。旧 CVM 0.3.7 及旧 CloudBase 默认下载均保留。
- 类型检查、168 项回归、Web/Android 导出、同提交 App/PG18 CI 通过；原生 Android 31 验收 `41657548962` 通过覆盖升级保留会话、两次远端加入自动刷新、完整任务流程、后台远程通知、点击打开对应投票、关闭注销；旧 CloudBase code 4 始终安装。签名后关键资源与已测 APK 逐字节相同。
- 用户明确批准创建独立极光/华为应用、华为新 AppSecret 只给新极光、Master Secret 经 SSH 存 CVM root-only 配置，并允许新增独立验收宿舍。华为 WORK 分类须知也已确认。所有指定配置完成；新华为 AppID `100000001` / 极光通道启用，WORK 已审核通过，密钥无发送校验通过。本机临时秘密文件删除，秘密不进 Git/APK/CI。
- 服务器 `/opt/susu-cvm/releases/cvm-push-e9130b9`，增量迁移台账执行，旧目录保留。再次私有备份后，正式通知 **enabled=true / mode=production / testRegistrationIds=0**；历史 held 过期不补发。API / daemon / 每日备份 timer active。旧 CloudBase 服务及调度不改。
- 已实测为 AOSP 模拟器后台送达，**华为实体手机锁屏仍待实测**；荣耀/vivo 厂商通道未接通，受手机省电策略影响。强行停止后需重新打开，不承诺该状态下送达。当前 HTTPS 叶证书约 （证书到期日见部署配置） 到期，无自动续签；CVM 为一个月试用资源。
- 原有无关未提交资料继续保留。下方为历史过程；“发送关闭”“只完成 SSH”“尚未最终交付”等旧状态均已被本节取代。

## 最新用户要求：独立手机测试，保留以前版本

用户明确要求 CVM 单独测试，不覆盖以前版本。因此后续 CVM 测试包必须使用 **`苏宿 CVM 测试` / `com.dorm.cleaner.cvmtest`**，与 `com.dorm.cleaner.cloudbaseverify` 并存；这条要求优先于下文“同包名升级”的旧迁移计划。

独立手机包已发布：0.3.7 / code 1。公网 HTTPS、客户端完整业务、Android 31 原生全流程与新旧包共存验收已通过，本机签名和远端摘要已核对。新进度见 [独立手机测试记录](docs/operations/CVM_PHONE_TEST_20261103.md)。旧 APK、CloudBase、数据和下载清单均保留。

## 最新：CVM 精简测试后端已部署

**继续工作先读 [CVM 精简后端实测](docs/operations/CVM_BACKEND_20261103.md)及 [构建/运行说明](backend/cvm/README.md)。本节优先于下面“只完成 SSH”的历史记录。**

- 已在原 CVM 安装 PostgreSQL 18.6 / Node 22.22.1，部署独立 `susu_cvm_test`、原生 token 认证、受限事务 RPC 和定时通知维护。业务入口仅 `127.0.0.1:8787`，通过专用 SSH 隧道测试；数据库无 TCP 监听。
- 153 项 App 回归、Web/Android 资源导出、真实账号权限、业务/原生认证 SQL、35 请求真实 HTTP、8 客户端 160 同步、服务重启恢复及私有备份还原通过。短时观察可用内存约 1.4GB，Swap 为 0；不是长期稳定性承诺。
- 当前公开 0.3.7 / build4 APK 仍连接 CloudBase；没有停旧环境、迁真实数据或传输推送密钥。新 CVM 发送关闭。旧 CloudBase 调度消耗不会自动停止。
- 下一步是 HTTPS、CVM 客户端/Provider、数据与身份关联迁移演练、异机恢复，再做同包名同签名升级 APK 和真实手机验收。当前不可把 SSH 测试入口直接填进手机。
- 原有 `.gitignore`、`docs/STATUS.md`、选型/设计/工具目录等无关未提交资料继续保留。

## 最新接续入口：CVM SSH 已实际接通

**新会话优先阅读 [CVM 连接与精简后端交接](docs/operations/CVM_ACCESS_20261103.md)。该记录优先于下方 10 月 31 日的历史状态。**

部署账户、主机配置和账单明细由管理员私下保存。
部署账户、主机配置和账单明细由管理员私下保存。
部署账户、主机配置和账单明细由管理员私下保存。
- **0.3.7 云端体验版已发布并使用 CloudBase。** 固定 15 分钟通知任务引发 PG 活跃窗口消耗，用户决定验证自建精简后端；旧服务和数据尚未停用或迁移，切换需新版 APK。已发布信息见 [0.3.7 交付记录](docs/operations/VERSION_0.3.7_NOTIFICATIONS.md)。
- 本轮用户要求将接入方式写入工作区，方便开新会话。保留其他已有改动，不将历史选型资料误读成重新征求后端推荐。

## 以下保留 2026-10-31 历史交接

下方版本、环境、资源及故障描述属于当时记录；与上方最新状态不一致时，以最新接续记录和相应发布记录为准。

> **同日续推补记：** 已提交并推送客户端准备版 `7d000e0`，回滚标签 `v0.3.5-prep.1`。源码版本预留为 0.3.5 / code 8，尚未发布 APK；公开最新版仍是 0.3.4 / code 7。网络错误分类、构建号 / 更新比较及后续 susu APK 命名已实现，99 项回归及 Web / Android 资源导出通过，网页验证了固定 NETWORK 提示、表单保留和 0.3.5 诊断面板；GitHub 可丢弃测试库回归已通过，远端完整检查及原生构建在交付时仍运行中。用户确认**没有腾讯云账号或环境**，国内手机登录问题仍未解决。CloudBase 的字符串 Auth ID、anon 角色、MMKV 新架构冲突、费用待核对项和最小试验步骤见 [验证记录](docs/operations/CLOUDBASE_EVALUATION.md)。下文“尚未实施”保留原始交接状态，以本补记及该验证记录为后续进展。原有未提交资料未混入本轮提交。

> 新会话先读 `AGENTS.md` 和本文件。本文件补充并优先纠正旧进度记录中“已验收可用”的范围：**国内安卓手机不开 VPN 时，当前 Supabase 直连已出现登录失败，尚未修复。**

## 用户目标与当前决定

用户要继续把 App 做到室友日常可用，明确不会放弃项目。室友手机为华为、荣耀、iQOO；普通国内网络、不依赖 VPN 是前置要求。用户希望由 AI 持续实施，自己负责实际体验反馈。

本轮仅整理交接资料。上一轮形成的建议是：**保留现有 App，优先验证国内的 Supabase 兼容托管，现有 Supabase 加转发入口作为备选。** 这还是路线建议，用户尚未确认购买服务或正式迁移到腾讯云。不要把“候选服务”写成“已经部署”。

用户没有自己的域名或国内／香港服务器。不能默认让用户购买服务器来弥补此前选型漏掉的网络验证，也不能要求用户一直开 VPN。

## 已发布版本、仓库和下载站

- 应用名：苏宿。当前最新已发布 APK 仍是 **0.3.4 / versionCode 7**，没有发布 0.3.5。
- APK 源码提交：`b26071aac5d88e8cb68717c8ec48fd2336fe06a7`。版本标签：`v0.3.4-preview.1`。
- 工作分支：`codex/native-design`；本次交接前 HEAD 为 `88f12d0`，该提交已经推到私有项目仓库 `BAOXIAOPAI/dorm-cleaner`。
- 新下载站：<https://baoxiaopai.github.io/susu-downloads/>。由用户自己的 GitHub 账号托管，运行不依赖 GPT。公开发行仓库是 `BAOXIAOPAI/susu-downloads`，main 分支 `docs/` 由 Pages 发布，网站源提交 `b59e4fe438070f2749788d1e934a0b5d5de5e9c9`。
- [公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.4-preview.1)提供 APK、SHA-256、构建来源和指南；私有 Release 保存源码回滚标签及来源，并链接同一公开 APK。
- 已签署 APK：`dist/android-preview/hezhu-0.3.4-preview.apk`，64,846,519 字节，SHA-256 `9d73b708b0407f4a0806002b1412e68acb21194616982291aba55970d3f54609`，GitHub 远端摘要一致。
- 包名必须继续使用 `com.dorm.cleaner.preview`，固定签名必须继续使用原证书，才能覆盖升级。私钥位于忽略 Git 的 `.android-signing/`，不可输出、上传或轮换。**文件名 hezhu 不是 Android 包名。**
- 源码 `src/utils/appUpdates.ts` 已改用 GitHub Pages；**已发布 0.3.4 内置更新检查仍指向旧 `chatgpt.site`**，需要下一版 APK 才生效。旧站暂留兼容，不要直接关闭。详情见 [下载托管说明](docs/DOWNLOAD_HOSTING.md)。

## 用户实测故障：最高优先级

用户在实际安卓手机（Android API 31）创建宿舍，点击提交，提示：

> 无法建立云端登录，请检查网络及 Supabase 匿名登录设置。

用户确认：**移动流量失败，换其他网络仍失败，开启 VPN 后成功。** 这证明该手机在 VPN 路径下可以完成登录，主要指向直连网络链路问题；尚未区分 DNS、TLS、IP 路由或其他网络因素，不能直接断言所有国内网络都永久封锁 Supabase，也不能继续把问题归结为用户没有开启匿名登录。

用户提供日志要点：

| 字段 | 值 |
| --- | --- |
| appVersion / platform / osVersion | `0.3.4` / `android` / `31` |
| buildVersion | `null`，需要改进版本记录 |
| category / code / fatal | `auth` / `UNKNOWN` / `false` |
| 发生时间（UTC） | 2026-10-31 03:11:56.686、03:12:13.325、03:13:46.287 |
| 北京时间 | 同日 11:11:56、11:12:13、11:13:46 |
| 导出时间（UTC） | 2026-10-31 03:14:16.596 |

三条记录的栈一致，文件均为 `index.android.bundle`，行均为 1，列依次为：`1667945, 1668942, 153127, 153384, 351460, 350459, 350603, 352531`。没有符号化，不能凭这些列号臆测根因。

已检查：`src/api/supabaseDataProvider.ts` 在无会话时调用 `auth.signInAnonymously()`，失败由 `cloudError` 包装。`diagnosticCode()` 目前没有专门识别 `AuthRetryableFetchError`；其网络失败 `status=0` 可能落入 UNKNOWN。**这是待修复推断，不是已经捕获到的原始错误类型。** 不能把所有 UNKNOWN 都强行分类为 NETWORK。

此前桌面／浏览器及合成云端测试通过，不代表国内手机链路通过。已向用户承认这是选型与验收漏项。后续需要用用户实际不开 VPN 的手机验证，不能再用开发机联网成功替代。

## 后端路线：初步研究与建议

| 路线 | 判断与限制 |
| --- | --- |
| 国内 Supabase 兼容托管 | 优先做独立验证环境，争取复用 PostgreSQL、事务函数及 RLS；兼容性和实际国内可达性均需验证 |
| 当前 Supabase + 自有转发入口 | 备选；仍要有入口资源、运维和全链路验证，不能只转发登录接口；换域名不等于保证可达 |
| 自建完整 Supabase | 可保留技术栈，但服务器、备份、升级、监控成本较高；用户当前没有基础设施，暂不优先 |
| 完全改成另一套后端 | 兼容方案不合适时再评估；无需因此重写界面或放弃 App |

已找到的候选是 **腾讯云 CloudBase for Supabase 版 / PG 模式**，并非已经选定或接通。官方明确提供 PostgreSQL、RLS 和部分 API/SDK 兼容支持。特别注意：其 PG 模式匿名登录令牌的角色是 `anon`，与现有 Supabase 匿名 Auth 用户所用的 `authenticated` 角色不同；现有 RLS / RPC GRANT 不可直接照搬或简单放宽。

需要逐项验证：

1. React Native / Android 接入、匿名登录、令牌持久化和刷新、昵称 + PIN 身份绑定。
2. PostgreSQL 事务 RPC、私有 schema、宿舍隔离、PIN hash、安全函数权限及幂等。
3. Realtime / WebSocket 订阅、断线重连和现有轮询补偿。
4. `pg_cron`、`pg_net`、Vault、Edge Functions 或对应替代能力；现有通知发送、超时结算、清理任务不能漏迁。
5. 日志上传权限、限流、幂等和保留期。
6. 现有成员、历史数据与 Auth 身份的迁移／重新绑定方式。不可导入业务数据后就假定身份关系仍然有效。

实现上已有 `src/api/dataProvider.ts` 的 `IDataProvider` 接口，界面和大量客户端逻辑可保留。但通知 Context、日志上传、推送设备登记也直接依赖 Supabase 客户端，**迁移不只改一个数据 Provider 或 URL**。

### 下一阶段的验收顺序

1. 核对候选服务的实际可用地域、开通条件、持续费用和上述能力，形成小范围验证方案；需账号／实名／付费时由用户处理，不代购或擅自接受协议。
2. 建独立测试环境，不改现有生产库。先让用户手机在普通移动网络和 Wi-Fi 下验证匿名登录、创建宿舍。
3. 两台手机验证投票、结果、完成任务、实时同步、重新打开及换身份，并做跨宿舍权限回归。
4. 验证消息、日志、定时任务、设备登记及服务端推送能力，再确定正式迁移。
5. 备份后设计增量迁移、回滚和切换流程，保留旧环境；验证完成才发布含新配置、递增 versionCode 的 APK。

### 查阅的来源（2026-10-31）

- [Supabase 社区：China / Laos 连接问题](https://github.com/orgs/supabase/discussions/34296)：存在同类反馈，不能视为已有稳定通用解法。
- [Supabase 官方：区域网络问题与临时措施](https://supabase.com/blog/navigating-regional-network-blocks)：代理、DNS、自定义域名的作用取决于故障层次，代理不一定覆盖全部服务。
- [Supabase 自定义域名](https://supabase.com/docs/guides/platform/custom-domains)：官方付费能力，不应未经确认开通，也不能承诺解决国内网络问题。
- [腾讯云 CloudBase for Supabase 产品页](https://cloud.tencent.com/product/tcbs)。
- [CloudBase PG 模式](https://docs.cloudbase.net/quick-start/pg-overview)。
- [CloudBase PG 认证与角色](https://docs.cloudbase.net/authentication-v2/auth/auth-pg)。
- [Supabase 自托管职责](https://supabase.com/docs/guides/self-hosting)。

## 已有云端、通知与日志：保留这些成果

- 当前 Supabase 项目：`example-project`。通知、个人消息 RLS / Realtime、设备登记、诊断 RPC、定时结算和清理已部署；`push-dispatch` v2 ACTIVE。
- **正式推送派发仍为 false，mode 为空；没有完成真机送达验收。** 不要为了展示“配置完成”直接开启生产发送，也不要补发旧 held 队列。
- 华为 AGC AppID `100000003`，项目 `100000000000000000`。Push Kit、固定签名、极光华为通道已配置并刷新确认启用。消息分类最后观察为审核中，状态需重新查询；厂商 Token 和锁屏送达未验收。
- 用户没有荣耀、vivo 企业开发者资质；对应厂商通道未接通。保持进程和极光连接只提高部分场景的送达机会，不能承诺杀进程后可靠通知。
- 0.3.4 已有“我的寝室 → 诊断与报错日志”：本机 14 天 / 100 条，手动导出、用户主动上传，云端报告保留 30 天；不记录 PIN、邀请码、姓名、令牌或业务正文。用户此次已成功导出，说明入口确实可使用。
- 合成真实云端测试曾验证消息隔离、Realtime、幂等、设备权限、日志上传及非法字段拒绝；测试数据按准确清单清理。不要删除真实用户新建的数据。
- 迁移前备份位于私有数据库 schema `dorm_backup_20261030_pre_push`，本机忽略 Git 的 `dist/backups/20261030-pre-push-*.json`，权限 0600。含私有资料，不得上传公开仓库或在聊天输出。
- 极光 Master Secret 及调度密钥在 Supabase Vault；华为 AppSecret 在极光。用户此前授权过相应指定传输，**不代表授权传到新的后端服务**。重新存储密钥时核对授权范围。

详情：[部署记录](docs/RELEASE_AND_NOTIFICATION_PROGRESS.md)、[日志说明](docs/DIAGNOSTICS.md)、[推送说明](docs/JPUSH_SETUP.md)、[定时调度](docs/operations/PUSH_CRON.md)。旧文档中的桌面／云端通过不能覆盖本文件记录的手机故障。

## 同步待修复项：尚未实施

1. APK 文件仍叫 `hezhu-0.3.4-preview.apk`。用户认为不是最新版；下一版本应统一使用苏宿／susu 文件名，并明确当前发布版本。保留 Android 包名、私有证书及 keystore alias，不能为改名破坏覆盖升级。
2. 日志的 UNKNOWN 网络错误分类、可定位的安全错误原因和 `buildVersion=null`。改进白名单分类与构建号回退，同时补有意义的回归；不能直接上传原始错误正文或请求。
3. 新 APK 采用已提交的 GitHub Pages 更新地址；需要递增版本，不能静默覆盖 0.3.4 已发布附件。
4. 下载页和 APK 下载也需要纳入国内实际网络验收，不能把“不依赖 GPT”写成“国内任何网络都保证可用”。

## 工作区与执行注意事项

- 交接前没有未提交的产品代码改动；`docs/roster/` 和 `frontend_redesign/` 是既有未跟踪目录，保留，不自动暂存或删除。
- Node 24.18、pnpm 11.5.1、Expo 52 / RN 0.76.7。`pnpm check` 最近为 93 项通过。Android JS export 不是可安装 APK；完整打包使用 GitHub Actions，再本机固定证书签署。
- 发布用同一个公开仓库和站点，不重新创建项目；GitHub Pages 源码工作副本在忽略目录 `dist/github-pages/`。旧 Sites 副本在 `download_site/`。
- 既有源码与版本标签已备份，当前 APK 确实已发布。此前 APK 首次签署曾未通过 ZIP 检查，重新签署后通过；后续仍必须核对签名、ZIP、版本和远端摘要，不能上传失败产物。
- 不在生产库执行 `tests/*.integration.sql`，不重跑 `docs/DATABASE.sql`；业务数据、登录状态、轮值规则和权限边界遵照 AGENTS.md。
- 上一轮尝试过独立匿名登录探测，但未在会话内取得可用的最终结果，不能把该次尝试记为验收通过。不要据此清理未知 Auth 用户。

## 可直接给新会话的任务

“请先阅读 AGENTS.md、HANDOFF.md。优先对国内兼容 Supabase 托管做小范围可达性与兼容性验证，保留现有项目和生产数据；先验证不开 VPN 的真实手机，再确定迁移。同步处理 APK 文件命名、诊断错误分类和构建号。当前不要盲目购买资源或直接迁生产库。”
