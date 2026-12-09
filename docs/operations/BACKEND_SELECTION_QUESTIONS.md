# 宿舍清洁 App 后端选型问题（供外部讨论）

> 本文档用于向其他 AI 或开发者征询意见。包含完整背景、已排除的假设、实测数据，以及三个候选方案的权衡。
> **请基于文末"希望得到的建议"回答，不必重复已经排除的假设。**

---

## 1. 项目背景

一个宿舍清洁值日管理 App，用户是同一个宿舍的 4–6 名室友。

**技术栈**：React Native 0.76.7 + Expo 52，Android 为主，已有可用 APK 分发。

**核心功能**：

| 功能 | 说明 | 实时性要求 |
| --- | --- | --- |
| 创建/加入宿舍 | 邀请码 + 昵称 + PIN | 低 |
| 清洁任务轮值 | 按 roster 轮换当班人 | 低 |
| 投票决定是否打扫 | 半数门槛，事务性状态机 | **中**（希望秒级） |
| 完成任务与历史 | 写记录、推进队列 | 低 |
| 消息通知 | 投票、当班、完成事件 | **中**（希望秒级） |
| 服务端推送 | 极光推送（JPush） | 低（当前关闭） |

**当前后端**：Supabase 云服务（`*.supabase.co`），PostgreSQL + RLS + RPC + Realtime + `pg_cron` + Vault + Edge Function。

**用户规模**：1 个宿舍，约 6 人。不是商业项目，是自用工具。

---

## 2. 遇到的问题（已充分实测）

### 现象

中国国内 Android 手机在**不挂 VPN**时，访问 `xxx.supabase.co` 出现：

| 场景 | 结果 |
| --- | --- |
| App 请求 | `Network request failed`，重试无效 |
| 手机浏览器访问 `/auth/v1/health` | `net::ERR_CONNECTION_RESET` |
| 同一设备访问 `www.baidu.com` / `www.cloudflare.com` | 正常 |
| 另一台设备访问同一域名 | 有时正常，有时 `ERR_CONNECTION_RESET` |

**`ERR_CONNECTION_RESET` = TCP 连接被主动重置**，不是超时、不是 DNS 污染、不是证书问题。

### 已排除的原因（均有实测依据）

| 假设 | 排除依据 |
| --- | --- |
| Supabase 服务未启动 | `/auth/v1/signup` 返回 200，能签发有效 JWT |
| 匿名登录被关闭 | `/auth/v1/settings` 返回 `anonymous_users: true` |
| DNS 污染 | 阿里 / DNSPod 的 DoH 均返回正确 Cloudflare IP |
| 证书链不完整 | `openssl s_client` → `Verify return code: 0 (ok)` |
| 设备缺根证书 | 用户确认系统信任库含 `GTS Root R4` 且已启用 |
| 私有 DNS / 系统代理 | `private_dns_mode = null`，`http_proxy = null` |
| App 被系统断网 | `netstats` 显示 App 有真实收发字节 |
| 华为系统调度限制 | 切后台再切回无效；换第二台设备同样失败 |
| RN 的 fetch 实现缺陷 | 已改用 XMLHttpRequest，无效（RN 的 fetch 底层本就是 XHR） |
| 偶发握手失败 | 重试按钮反复点击始终失败 |

### 已尝试的修复

**0.3.6 版本**：改用 XHR 版 fetch + 15 秒超时。

结果：

- 主设备（华为 ADY-AL00）从完全不可用变为**可用**
- 第二台设备（Android 12）**仍然失败**

**结论：同一份代码在不同设备上结果不同，指向运营商或网络路径差异。**

---

## 3. 关键判断

### 判断一：问题在"域名"而非"App"

浏览器也打不开 `*.supabase.co`，说明这不是客户端问题。

### 判断二：实时提醒不依赖 Supabase Realtime

**当前代码已有 30 秒轮询**（`setInterval` + AppState 前台刷新）。

Realtime 只是体验优化，**不是硬依赖**。这意味着：

- 换到不支持 Realtime 的后端，功能上可行
- 只是从"秒级"降到"最多 30 秒延迟"

### 判断三：现有代码迁移成本取决于"兼容度"

| 后端类型 | 客户端改动 | 数据库/RLS 迁移 |
| --- | --- | --- |
| Supabase 兼容 | 几乎为零（换 URL + key） | 直接复用 |
| 非兼容 BaaS | 大（换 SDK、改数据层） | 需重写 RLS 角色模型 |

---

## 4. 三个候选方案

### 方案 A：自部署 Supabase（香港 VPS）

**做法**：在 VPS 上用 Docker 跑官方自部署版，保留全部能力。

| 维度 | 评估 |
| --- | --- |
| 客户端改动 | **零**（只换 URL 和 key） |
| 保留 Realtime | ✅ |
| 保留 `pg_cron` / Vault / Edge Functions | ✅ 全部 |
| 月成本 | ¥30–60（4GB 内存 VPS） |
| 备案 | 香港节点**不需要** |
| 主要风险 | **需要自己运维**（备份、升级、故障处理） |

**社区证据**：多个国内开发者采用此方案，[腾讯云社区实测](https://cloud.tencent.com/developer/article/2587891) REST 延迟从 700ms 降至 50–100ms。

### 方案 B：MemFire Cloud（国内 Supabase 兼容托管）

| 维度 | 评估 |
| --- | --- |
| 客户端改动 | 几乎为零 |
| 保留 Realtime | ✅ |
| 月成本 | ¥29.9（入门版，2GB 库） |
| 备案 | 不需要（平台已备案） |
| 主要风险 | 小团队商业存续；免费版 7 天不用会暂停 |

### 方案 C：腾讯云 CloudBase PG

| 维度 | 评估 |
| --- | --- |
| 客户端改动 | **大**（换 `@cloudbase/js-sdk`） |
| 保留 Realtime | ❌ **官方明确不支持** |
| 保留 `pg_cron` / Vault | ❌ 需换云函数定时器 |
| 月成本 | 免费环境 6 个月，之后付费 |
| 主要风险 | 匿名登录角色是 `anon` 而非 `authenticated`，现有 RLS 需改写 |

---

## 5. 用户的实际约束

| 约束 | 说明 |
| --- | --- |
| 技术能力 | 非专业后端开发，依赖 AI 辅助 |
| 时间 | 希望尽快可用 |
| 预算 | 倾向低成本，但不是完全零预算 |
| 运维意愿 | **不希望长期承担服务器运维** |
| 实名认证 | 身份证暂时不在身边（阻碍 MemFire 注册） |
| 已有资源 | 腾讯云账号（CloudBase 免费环境已建） |
| 硬件 | 有 16GB 内存的 Mac，可临时跑 Docker |

---

## 6. 希望得到的建议

请针对以下问题给出**具体、可执行**的回答，不要泛泛而谈：

### 6.1 核心问题

1. **对于一个 6 人宿舍自用工具，自部署 Supabase（香港 VPS）是否是合理选择？** 运维负担具体有多重（每周需要做什么）？

2. **是否存在我遗漏的第四种方案？** 例如：
   - 用 Cloudflare Workers 做反代绕过域名封锁（是否可行？`ERR_CONNECTION_RESET` 是 TLS 层还是 SNI 层？）
   - 换一个 Supabase 之外的、国内可直连的 BaaS（如 LeanCloud、野火、融云等）
   - 用国内云厂商的 PostgreSQL + 自建 PostgREST/GoTrue（更轻量）

3. **香港 VPS 访问稳定性如何？** 是否有实测数据表明大陆到香港的延迟和丢包可接受？有没有推荐的厂商？

### 6.2 如果选自部署

4. **4GB 内存够吗？** 官方推荐 8–16GB，但用户只有 6 个并发。是否有更轻量的部署方式（如只跑 Postgres + PostgREST + GoTrue，不跑 Studio/Storage）？

5. **备份方案怎么做最省心？** 有没有现成的自动化方案？

### 6.3 如果选托管

6. **MemFire Cloud 的实际可靠性如何？** 有没有长期使用的用户反馈？2026 年是否还在正常运营？

7. **国内云厂商的 Supabase 版本（阿里云/火山引擎）** 缺少 Edge Functions 和 Vault，对已有 `pg_cron` + Vault 的项目，迁移代价具体是什么？

### 6.4 关于实时性

8. **30 秒轮询对 6 人宿舍场景是否足够？** 还是必须保留 Realtime？

---

## 7. 附：技术细节

### 数据库对象统计

| 对象 | 数量 |
| --- | --- |
| 表 | 8 |
| RLS 策略 | 7（基础）+ 27（迁移） |
| RPC 函数 | 8 |
| Edge Function | 1（`push-dispatch`） |
| `pg_cron` 任务 | 3 |
| 扩展 | `pg_net`、Vault |

### 客户端网络层

- `@supabase/supabase-js@2.118.0`
- 认证：匿名登录（`signInAnonymously`）
- 数据：8 个 RPC + 若干 PostgREST 查询
- 实时：`postgres_changes` 订阅 4 张表
- 轮询兜底：30 秒

### 已发布版本

- 0.3.6 / versionCode 9（未公开发布，仅本地测试）
- 0.3.4 / versionCode 7（线上版本）
