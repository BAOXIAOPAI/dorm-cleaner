# 国内网络直连实证报告（2026-10-31）

> **本文件是实证记录，不是决策文件。** 所有"已测"结论都附有观察手段；所有推断都明确标注为推断。
> 结论与既有交接文档冲突时，以本文件的实测证据为准，并同步修正 `HANDOFF.md`、`docs/STATUS.md`。
>
> **版本历史**：v1（初次记录）→ **v2（本版）**。v2 修正了 v1 中三处已被后续证据否定的判断，新增服务端验证与"重试无效"这一关键反例。被否定的判断保留在 §7 以便追溯。

## 0. 一句话结论

**问题不在服务端，也不在"整域被封锁"，而在"浏览器能通、React Native 不能通"这条差异化路径上。**

已确证：Supabase 项目本身完全正常（匿名登录开放、`/auth/v1/signup` 返回 200 并签发有效 JWT）；实体手机浏览器在关闭 VPN、中国移动网络下可访问全部相关端点。

未确证且**当前最重要**：App 的 `auth-js` 拿到 `status=0`（无任何 HTTP 响应），且**界面已有的重试按钮反复点击均无效**——这否定了"偶发首次握手失败、重试即可恢复"的假设。

因此：**本轮不迁移后端**，但也**不能靠简单加重试解决**。下一步必须定位 RN 网络栈与服务端之间的具体断点。

---

## 1. 证据总览

| 编号 | 测试项 | 手段 | 结果 | 判定 |
| --- | --- | --- | --- | --- |
| E1 | 根路径可达性（关 VPN + 移动流量） | 实体手机浏览器 | `requested path is invalid` JSON | **通** |
| E2 | 根路径可达性（开 VPN） | 实体手机浏览器 | 与 E1 一致 | 通 |
| E3 | 根路径可达性（关 VPN + Wi-Fi） | 实体手机浏览器 | 返回 JSON | 通 |
| E4 | `/auth/v1/health`（关 VPN） | 实体手机 InPrivate | 返回 JSON | **通** |
| E5 | `/rest/v1/`（关 VPN） | 实体手机 InPrivate | 返回 JSON | **通** |
| E6 | `/auth/v1/token` 与 `/rest/v1/` | 实体手机 InPrivate，三个地址 | 均返回 JSON | **通** |
| E7 | 首次加载 vs 刷新 | 实体手机 InPrivate | **首次打不开，原地刷新后成功** | **关键线索** |
| E8 | 全国多节点拨测 | itdog.cn，319 节点 | 电信 0.365s / 联通 1.305s / **移动 0 成功** | 运营商差异 |
| E9 | DNS A / AAAA | Cloudflare DoH | A：`192.0.2.20`、`192.0.2.21`；**AAAA 无记录** | 仅 IPv4 |
| E10 | App 冷启动（关 VPN + 移动流量） | 苏宿 0.3.4 实体机 | 转圈数十秒 → `Network request failed` | **失败** |
| E11 | App 内重试按钮 | 实体机，反复点击 | **始终失败** | **否定"偶发"假设** |
| E12 | 服务端匿名登录 | 本机 curl + publishable key | `/auth/v1/signup` **HTTP 200，签发 JWT** | **服务端正常** |
| E13 | 服务端匿名开关 | 本机 curl `/auth/v1/settings` | `"anonymous_users": true` | **已开放** |
| E14 | 服务端 RLS | 本机 curl `/rest/v1/members` | 401 `permission denied` | **符合设计** |
| E15 | 构建内配置 | 全部 5 个 APK 静态检查 | 域名与 key **完全一致** | 配置无误 |
| E16 | 诊断日志分类 | 用户导出 JSON | 8 条全为 `UNKNOWN`，**无一条 `TYPE_ERROR`** | 分类器盲区 |

### 判定口径

浏览器测试中，**收到任何 JSON（含错误 JSON）即判定为"通"**；只有空白页、超时、`ERR_CONNECTION_*` 才判定为"断"。`requested path is invalid` 与 `No API key found` 均为 Supabase 网关的正常应用层响应，证明从 DNS 到 HTTP 的完整链路可用。

**注意 E13/E14 的口径差异**：`/auth/v1/settings` 不带 apikey 会返回 `No API key found`，这是网关行为，**不能用于判断匿名登录是否开放**。必须带 key 请求才能看到 `anonymous_users` 字段。早期曾用未带 key 的结果做判断，属方法错误。

---

## 2. 逐项实证

### E1–E3：根路径在三种网络组合下均可达

用户在实体手机访问 `https://supabase.example.invalid/?t=1`（加 `?t=1` 防缓存）：

| 条件 | 观察 | 时间 |
| --- | --- | --- |
| 关 VPN + 移动流量 | `requested path is invalid` | 2026-10-31 约 12:06 |
| 开 VPN + 移动流量 | 同上 | 约 12:07 |
| 关 VPN + Wi-Fi | JSON 响应 | 同日 |

**关键点：关闭 VPN 与开启 VPN 结果完全一致。**

> 早期用户报告"打不开"，实际是 `/auth/v1/health` 与 `/rest/v1/` 两个特定路径的观察，与根路径行为不同。本报告 E4–E6 已单独复核这两个路径，结果同样为通。早期"打不开"应视为**观察口径不一致**，不是网络事实。

### E4–E6：App 相关端点均可达

| 端点 | App 中的用途 | 结果 |
| --- | --- | --- |
| `/auth/v1/health` | 健康检查 | 返回 JSON |
| `/auth/v1/token?grant_type=password` | 密码登录 | 返回 JSON |
| `/rest/v1/` | PostgREST 数据接口 | 返回 JSON |

全部在**关闭 VPN** 的 InPrivate 窗口测试通过。

### E7：首次失败、刷新成功（本报告最关键的线索）

用户在 InPrivate 窗口打开 `/auth/v1/health`：

1. **首次加载显示"打不开"**
2. **原地刷新一次后成功返回 JSON**
3. 后续两个地址在新标签页直接打开，**一次成功**

这一现象说明：**首次连接建立可能被丢弃，但重试通常能成功。** 该现象是 v1 推断"加客户端重试即可修复"的依据。

**但 E11 否定了这个推断**（见下）。

### E8：全国拨测显示运营商差异

itdog.cn 对同一域名的 319 节点测试：

| 运营商 | 最快 | 最慢 | 平均 |
| --- | --- | --- | --- |
| 中国电信 | 广东阳江 0.178s | 河北唐山6 2.500s | 0.365s |
| 中国联通 | 四川成都2 0.580s | 西藏拉萨2 4.755s | 1.305s |
| **中国移动** | **—** | **—** | **—** |

中国移动无任何成功记录。用户本人使用中国移动 SIM 卡，但手机浏览器可通——说明不是"移动全不通"，而是**移动网络下存在部分节点或路径失败**。

### E9：DNS 正常且仅 IPv4

- A 记录：`192.0.2.20`、`192.0.2.21`（Cloudflare 边缘，TTL 300）
- AAAA 记录：**不存在**（SOA 回应，无 Answer）

**此项否定了 v1 的"IPv6 优先导致挂起"假设**：没有 AAAA 记录就不会触发 IPv6 连接尝试。

### E10–E11：App 失败且重试无效

用户在关 VPN、移动流量下打开苏宿 0.3.4：

1. 显示"正在恢复寝室记录…"并转圈
2. 持续数十秒后报 `Network request failed`
3. 界面停留在"回到你的寝室"页，**顶部显示红色错误条 `Network request failed`，并带"重试恢复"按钮**
4. **用户反复点击"重试恢复"，始终失败**

**E11 是本轮最重要的反例。** 它证明：

- 不是"首次握手失败、第二次就好"的瞬态问题
- 应用层重试路径本身也失败
- v1 提出的"加自动重试 2–3 次"**很可能无效**

必须区分两种"重试"：
- **应用层重试**（E11 测的）：重新发起一次完整的 `fetch`，失败
- **连接层重试**（浏览器刷新隐含的）：浏览器可能复用或重建底层连接

E11 说明问题不在应用层重试次数，而在**每次新建的 fetch 都无法完成**。

### E12–E14：服务端完全正常

用项目 `publishable key` 直接请求生产库：

| 端点 | 结果 |
| --- | --- |
| `POST /auth/v1/signup` | **HTTP 200**，返回完整 `access_token`（ES256 JWT，`role: authenticated`，`amr: anonymous`） |
| `GET /auth/v1/settings` | `"anonymous_users": true` |
| `GET /rest/v1/members` | 401 `permission denied for table members`（RLS 正常拦截 anon） |

**结论：匿名登录可用、令牌签发正常、RLS 生效。** 服务端不存在配置或额度问题。

> ⚠️ **副作用披露**：为验证 E12，在**生产库**创建了 4 个匿名 Auth 用户（无宿舍、无业务数据）。按项目约定未自行删除。如需清理，应由用户确认后执行精确 SQL。

### E15：全部 APK 配置一致

| 版本 | 域名 | Key | `signInAnonymously` |
| --- | --- | --- | --- |
| 0.3.0 – 0.3.4 | `supabase.example.invalid` | `sb_publishable_example…` | 各 1 处 |

`@supabase/supabase-js` 在 0.3.0 至 0.3.5 全部锁定 **2.118.0**。

**结论：用户记忆中"早期版本能用、现在不能用"，不是配置或依赖变化造成的。** 变量只剩服务端状态与网络环境，而服务端已被 E12–E14 排除。

### E16：诊断日志显示分类器盲区

用户导出的 8 条记录：

| 时间（UTC） | 类别 | code |
| --- | --- | --- |
| 03:11:56 / 03:12:13 / 03:13:46 / 03:17:05 / 03:17:11 | `auth` | `UNKNOWN` |
| 05:35:34 / 05:45:06 / 05:45:07 | `startup` | `UNKNOWN` |

两类堆栈的第 1 帧相同（列 1667945），第 2 帧分叉（`auth` 为 1668942，`startup` 为 1669502），分别对应匿名登录与会话恢复两条入口。

**关键：全部为 `UNKNOWN`，没有一条 `TYPE_ERROR`。**

v1 曾推断 RN 的 `TypeError: Network request failed` 会被 `diagnosticCode()` 归为 `TYPE_ERROR`，**该推断错误**。核对 `v0.3.4-preview.1` 源码与 `auth-js@2.118.0` 实现后确认实际路径：

1. RN fetch 失败 → `TypeError`
2. `auth-js` 的 `handleError` 捕获 → `throw new AuthRetryableFetchError(msg, 0)`（`fetch.js:38`）
3. `AuthRetryableFetchError` 的 `name` 不在 0.3.4 的 `switch` 分支内
4. 落入 `default: return 'UNKNOWN'`

所以 **`UNKNOWN` 是分类器盲区，不是"错误不可知"**。`status=0` 表示**未收到任何 HTTP 响应**。

---

## 3. 代码层面的对应分析

### 3.1 主数据链路缺少超时

| 文件 | 超时 | 说明 |
| --- | --- | --- |
| `src/utils/appUpdates.ts` | 8s | 更新检查 |
| `src/utils/diagnostics.ts` | 15s | 日志上传 |
| `src/utils/pushRuntime.ts` | 10s | 推送登记 |
| `src/api/supabaseClient.ts` | **无** | **主数据与认证链路** |

`createClient` 只配置了 auth 存储与自动刷新，**未设置 `global.fetch` 超时，也未设置 `db`/`auth` 超时**。网络层挂起时只能等底层 TCP 超时（移动网络下可能 30–75 秒），这解释了 E10 的"转一会"。

**注意：加超时只能让失败更快暴露，不能修复失败本身。** 它改善体验，不解决根因。

### 3.2 重试机制的实际形态

`src/context/DormContext.tsx` 的 `retryStartup()` 由界面"重试恢复"按钮触发，逻辑是重新执行一次 `restoreSession` → `getDormDetails`。

`activateIdentity()`（`src/context/sessionLifecycle.ts`）在 `session.load` 失败时会调用 `recoverPrevious()`，其中 `catch {}` 静默吞掉异常并 `session.clear()`。

**这解释了 E11**：重试走的是同一条 `fetch` 路径，每次都是新建请求，每次都被同样方式打断。**单纯增加重试次数不会改变结果。**

### 3.3 已有的轮询兜底

`DormContext.tsx` 与 `NotificationContext.tsx` 均有 30 秒前台轮询 + `AppState` 前台恢复刷新。**Realtime 不是硬依赖**，此项作为备用信息保留。

### 3.4 会话恢复与数据保留

失败时进入 `catch`，`record('startup', err)` 并 `setError(messageOf(err))`，**保留会话不清除**（符合 AGENTS.md"不能因启动失败自动清空用户数据"）。E10 中"进入首页 + 错误条"符合设计。

---

## 4. 结论与未决项

### 已确证（有实测证据）

1. Supabase 服务端完全正常：匿名登录开放、令牌签发成功、RLS 生效。
2. 实体手机浏览器在关 VPN、移动网络下可访问全部相关端点。
3. App 的失败表现为 `status=0`（无 HTTP 响应）+ `Network request failed`。
4. **App 内重试按钮反复点击始终失败。**
5. 诊断日志全部为 `UNKNOWN`，是分类器盲区所致。
6. 全部 APK 版本配置一致，`supabase-js` 版本一致。
7. 域名仅有 IPv4 记录。

### 尚未确证（不得写成结论）

1. **RN 的 fetch 究竟在哪一层失败**：DNS、TCP、TLS 握手、证书校验，还是 HTTP 层。当前无抓包证据。
2. **为什么浏览器能通而 RN 不能**：可能是 TLS 指纹差异、证书信任链差异、User-Agent 差异、代理残留，或 Android 系统对两类应用的差异化策略。
3. **"之前能用"的确切时间**：用户表示不记得，无法用于对照。
4. **移动网络下的失败率**：E8 显示移动节点全灭，但用户手机浏览器可通，需要更多样本。
5. **Wi-Fi 与移动流量下 App 的表现是否一致**：E3 只测了浏览器根路径，未测 App。

### 明确否定（此前判断有误，保留以便追溯）

| 此前判断 | 修正 | 依据 |
| --- | --- | --- |
| "不开 VPN 连不上，必须换国内托管" | **不成立**，浏览器关 VPN 可通 | E1、E4–E6 |
| "IPv6 优先导致挂起" | **不成立**，无 AAAA 记录 | E9 |
| "`TypeError` 会归为 `TYPE_ERROR`" | **错误**，实际归为 `UNKNOWN` | E16 |
| "加自动重试 2–3 次即可修复" | **很可能无效**，应用层重试已验证失败 | E11 |
| "服务端可能被暂停或匿名登录被关" | **不成立**，`signup` 返回 200 | E12–E13 |
| "配置写错或依赖升级导致" | **不成立**，5 个版本完全一致 | E15 |

---

## 5. 备选方案的现状（保留，但不启动）

| 方案 | 状态 | 阻塞原因 |
| --- | --- | --- |
| MemFire Cloud | **暂停** | 需实名认证（身份证不在身边）；已无免费版，入门版 ¥29.9/月 |
| 腾讯云 CloudBase PG | **环境已建，备用** | 环境 ID `susu-example-project`，网关返回错误码与 request id，判定为**通**；未做任何数据接入 |

CloudBase 保持现状、不删除、不接入。其 PG 模式不支持 Realtime，接入需替换 `@cloudbase/js-sdk` 并调整 RLS 角色（`anon` 而非 `authenticated`），工作量显著。

**注意：在根因未定位前启动迁移存在风险**——如果问题出在 RN 网络栈或 Android 系统策略，换后端同样会失败，迁移成本将白付。

---

## 6. 建议的下一步（按优先级）

1. **定位 RN 网络栈的失败层。** 这是当前唯一能推进的方向。可行手段：
   - 在 `supabaseClient.ts` 注入自定义 `fetch`，记录失败前的阶段（是否拿到 response、错误类型、耗时），仅记录阶段标记，不记录 URL 参数或令牌。
   - 或在电脑上用 Android 模拟器（系统镜像选 Android 7.0 或带 root）安装同一 APK 抓包，观察 TLS 握手是否完成。**注意模拟器网络环境与真机不同，结论需谨慎。**
2. **验证 Android 侧的系统策略。** 检查私有 DNS、代理残留 VPN 配置、应用流量限制与省电策略。私有 DNS 是当前最可疑项之一：它能影响 App 的系统级解析，而浏览器可能走自有解析。
3. **对比 Wi-Fi 与移动流量下的 App 行为。** 若 Wi-Fi 正常、仅移动失败，指向运营商路径问题；若两者都失败，指向 App 侧。
4. **修正诊断分类**（`AuthRetryableFetchError` → `NETWORK`），0.3.5 源码已包含，需随下一版 APK 发布才生效。
5. **补超时**（10–15s），改善体验但不解决根因。

**在根因定位前，不建议：** 启动后端迁移、仅靠加重试发布新版本、清理生产库 Auth 用户（除用户明确要求）。

---

## 7. 记录方法与局限

- 手机侧结果均为**用户口述 + 截图**，非自动化采集。
- itdog 拨测为第三方公共服务，节点分布与调度不受控，仅作趋势参考。
- DNS 查询经由 Cloudflare DoH，**未验证国内递归解析器的实际结果**，属未决项。
- 开发机解析到 `198.18.0.x`（Clash 类 fake-ip 代理），**开发机的可达性测试对手机链路无参考价值**。但 E12–E14 测的是服务端状态，不受代理影响，结论有效。
- 浏览器与 RN 的 TLS 实现不同（系统 WebView/Chrome vs RN 的网络栈），两者结果不一致本身即是有价值的线索。
- 本报告未进行抓包，**所有关于失败层的描述均为推断**，不得当作已验证结论。

## 8. 相关文件

- [交接记录](../../HANDOFF.md)
- [项目状态](../STATUS.md)
- [CloudBase 评估记录](CLOUDBASE_EVALUATION.md)
- [日志与诊断说明](../DIAGNOSTICS.md)
