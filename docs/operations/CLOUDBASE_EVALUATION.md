# 国内网络与 CloudBase PG 验证记录

日期：2026-10-31。当前结论：保留候选，**尚未接入、未建测试环境、未迁移生产数据，国内手机登录故障仍未解决**。用户确认目前没有腾讯云账号或 CloudBase 环境。

## 官方资料核对

以下是文档核对结果，不是服务实测。CloudBase 仅承诺部分 Supabase API / SDK 兼容，不能只替换当前客户端 URL。

| 项目 | 核对结果及对苏宿的影响 |
| --- | --- |
| 地域与新环境 | 产品页列出上海、新加坡；国内试验优先核对上海 PG 环境。PG 模式只能新建，不能把传统环境原地升级。账号实际可选地域、库存及资格待控制台确认。[产品页](https://cloud.tencent.com/product/tcbs)、[创建环境](https://docs.cloudbase.net/quick-start/create-env) |
| 开通条件 | 需要账号；官方实践说明开通前须实名认证。创建流程包含条款和云服务角色授权，应由用户处理。当前没有登录或开通任何资源。[官方实践](https://docs.cloudbase.net/practices/ai-cli-mini-program)、[创建流程](https://docs.cloudbase.net/quick-start/create-env) |
| 费用 | 产品页列出单账号一个免费环境、每月 3,000 资源点、六个月体验；个人版标价 19.9 元/月、40,000 点。PG CPU / 容量另有资源点消耗。**不能据此认定 PG、Realtime 及全部配套能力免费，或认定 19.9 元就是总月费。** 先看该账号的 PG 下单页、续费价、超额方式与最低消耗，再决定是否开通；不自动开通付费、续费或充值。[产品页](https://cloud.tencent.com/product/tcbs)、[资源点 FAQ](https://docs.cloudbase.net/quick-start/resource-point) |
| Auth 身份类型 | `auth.users.id` 为 `varchar(64)`，`auth.uid()` 返回 `text`；当前业务库 `members.auth_user_id` 为 UUID 外键，不能直接导入或整体转换所有业务 UUID。只评估 Auth 关联字段及引用函数的改造。[PG 认证](https://docs.cloudbase.net/authentication-v2/auth/auth-pg) |
| 匿名登录权限 | CloudBase 匿名登录 token 的角色仍为 `anon`，但有真实用户 `sub`；Publishable Key 的 `sub` 是公共字符串 `anon`。当前 Supabase 匿名登录用户使用 `authenticated`。不能把现有策略的角色全部改成 `anon`；须拒绝公共 key 身份，并逐个验证真实登录用户、成员绑定、RPC 权限与宿舍隔离。[PG 认证](https://docs.cloudbase.net/authentication-v2/auth/auth-pg) |
| 事务与 RPC | 文档支持 PostgREST RPC 和函数内事务，适合继续保留服务器端状态机。但私有 schema、函数所有者 / EXECUTE、`pgcrypto` 的安装位置和 PIN hash 必须在测试库实测。[RPC](https://docs.cloudbase.net/database/postgresql/rpc)、[HTTP RPC](https://docs.cloudbase.net/database/postgresql/http/rpc) |
| React Native | 官方适配器列出 RN 0.76+、Expo 52+；示例推荐 MMKV 3。苏宿 `newArchEnabled=false`，而 MMKV 3 官方要求新架构，这是接入前的具体兼容阻碍。先评估适配器能否沿用 AsyncStorage、兼容 MMKV 2 或使用官方 HTTP API；这些替代方式均未实测，不能直接切换存储或开启新架构。[RN 适配器](https://docs.cloudbase.net/api-reference/webv3-pg/adapter/rn-adapter)、[MMKV 3.3.3 官方说明](https://raw.githubusercontent.com/mrousavy/react-native-mmkv/v3.3.3/README.md) |
| Realtime | PG 使用 `app.realtime()` 的 `postgres_changes`，不是文档数据库的 `watch()`。官方说明并非所有环境都已开启；需要检查 `realtime` schema、publication、连接角色、RLS、WebSocket 与刷新 token 后的重连。[快速开始](https://docs.cloudbase.net/api-reference/webv3-pg/realtime/quick-start)、[CDC 前置条件](https://docs.cloudbase.net/api-reference/webv3-pg/realtime/postgres-cdc) |
| 调度与服务端通知 | 云函数有定时触发，但尚未确认当前套餐的 `pg_cron`、`pg_net`、Vault 和 Edge Functions 兼容情况。现有结算、派发、清理与一次性鉴权均需对应替代，不得漏迁。现有生产派发仍保持关闭。[产品能力](https://cloud.tencent.com/product/tcbs) |
| 数据与密钥迁移 | 旧 Auth ID 不能视为新平台身份；先设计成员重新绑定及回滚。旧极光 / 华为 / 调度密钥不传到新服务，测试不导入真实宿舍、PIN hash、日志或备份。 |

## 最小试验：先验证网络，再做迁移

1. 用户先完成账号注册与实名，进入控制台。核对上海、新建 PostgreSQL、免费期是否适用、到期与超额处理、Realtime 是否可用；遇到付费订单先记录准确费用，不代用户购买或同意条款。
2. 仅开独立空测试环境。先解决 RN 存储适配，在独立测试配置中使用该环境的公开 key。与现有生产构建分开，不能改 `.env.local` 或生产 GitHub Actions 配置来“试切换”。
3. 在用户自己的华为 / 荣耀 / iQOO 手机上关闭 VPN，分别用移动流量及 Wi-Fi 验证匿名登录、建立测试宿舍、重新打开与登录态恢复。记录实际手机、网络类型、北京时间、公开版本 / build、固定错误码；不收集公网 IP、token 或 PIN。开发机成功不能替代此步骤。
4. 任一网络不能完成第 3 步，先排查或结束候选验证，不导入旧数据。若通过，再由两台手机完成投票、半数门槛、冻结资格 / 当班人、重复完成、舍长代确认、切换身份、断线重连与跨宿舍拒绝。
5. 最后验证日志上传 / 限流、设备登记、定时结算 / 清理、通知点击及已获资质厂商的真机推送。通过后才设计备份、增量迁移、身份重新绑定、灰度切换、回滚及正式 APK 发布。

每次测试在记录中明确标记“官方文档 / 开发机 / 实体手机”及“未测 / 通过 / 失败”。目前实体手机对 CloudBase 的结果全部为**未测**。

## 本轮客户端准备

- 源码已预留 **0.3.5 / versionCode 8**；当前公开 APK 仍是 **0.3.4 / code 7**。本轮没有发布或替换公开 APK、下载清单和旧站。
- 无有效响应的 `AuthRetryableFetchError(status=0)` 映射为已有白名单 `NETWORK`；HTTP 5xx 保留对应 HTTP 码，其他未知错误仍为 `UNKNOWN`。不推断 DNS / TLS / 路由具体原因，不回填改写用户原有的 UNKNOWN 记录。
- 匿名登录失败使用固定中文原因及固定错误码，不把原始响应拼入界面或报告；日志结构与云端白名单不变，无需修改生产数据库。
- 修复构建号来源：SDK 52 的 `Constants.platform.android.versionCode` / iOS `buildNumber` 优先，嵌入的 Expo 配置兜底；`nativeBuildVersion` 属于 `expo-application`，原先读取它导致诊断为空、更新比较失效。诊断和更新比较现在共用安全的版本元数据。
- 新 unsigned artifact 和签署 APK 均使用 `susu` 文件前缀；仍接受经过来源 / 摘要验证的旧 `hezhu` unsigned artifact，支持回滚。Android 包名、签名私钥和 keystore alias 不变。
- 2026-10-31 本机检查：frozen-lockfile 安装、类型检查与 **99 项回归**通过；Web 与 Android JS / 资源导出通过。Android export 不是可安装 APK；真机构建号、覆盖升级和国内链路仍待验收。
- 网页实操：使用完全合成的宿舍 / 昵称 / PIN 和不可解析的 `.invalid` 验证端点，匿名登录失败后显示固定 `NETWORK` 提示、恢复提交按钮并保留表单；业务 RPC 不会在失败后执行。清除旧 Metro 配置缓存并刷新后，诊断面板显示 0.3.5，旧记录仍保留，点击复制显示成功提示、未登录上传禁用。浏览器剪贴板读取返回空文本，因此没有以成功提示代替导出正文验证；正文脱敏由回归覆盖。截图在忽略 Git 的 `dist/verification/0.3.5-auth-network.png` 和 `0.3.5-diagnostics.png`。

本轮源码备份标签使用 `v0.3.5-prep.1`，表示客户端准备版，不能当作 CloudBase 接通或 APK 已发布。既有 `docs/STATUS.md`、`HANDOFF.md` 的未提交内容及 `docs/roster/`、`frontend_redesign/` 保留，不混入本轮源码提交。

原始故障和生产边界见根目录 [HANDOFF.md](../../HANDOFF.md)。
