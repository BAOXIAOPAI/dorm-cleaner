# 网络故障根因排查与修复方案（2026-10-31）

> **本文件供 AI 或开发者无缝接手。** 记录本轮全部实证、被否定的假设、当前待验证的假设，以及可直接执行的修复方案与回滚步骤。
>
> **前置阅读**：[NETWORK_EVIDENCE_20261031.md](NETWORK_EVIDENCE_20261031.md)（证据记录，本文件是它的续篇与行动版）。
>
> **状态**：H1（华为系统调度）**已排除**，H2（RN fetch 缺陷）为当前主假设。**方案 A 已决定实施，目标版本 0.3.6 / versionCode 9。**

## 0.1 决定记录（2026-10-31 19:30）

| 事项 | 决定 | 依据 |
| --- | --- | --- |
| 是否先做 §5.1 前台验证 | **已跳过** | 用户实测"切后台再切回"无效，H1 排除 |
| 实施方案 | **A（XHR 替代 fetch）** | 第二台设备同样失败，指向客户端共性问题 |
| 目标版本 | **0.3.6 / versionCode 9** | 用户指定直接发布 |

### 新增证据：第二台设备同样失败

2026-10-31T11:20:48Z，另一台 Android 12（API 31）设备安装同一 APK 后，出现**完全相同的错误**：

| 字段 | 第一台设备 | 第二台设备 |
| --- | --- | --- |
| category | `auth` | `auth` |
| code | `UNKNOWN` | `UNKNOWN` |
| 堆栈列号 | 1667945 → 1668942 → … → 352531 | **完全相同** |

**意义重大**：

1. **不是单台设备的偶发问题**，而是跨设备的共性问题。
2. 两台设备都是 **Android 12 / API 31**，但设备型号可能不同。
3. 堆栈完全一致，说明失败发生在**完全相同的代码路径**。
4. 结合"切后台再切回无效"，**H1（华为系统调度）排除**。

---

## 0. 一分钟摘要

| 项目 | 状态 |
| --- | --- |
| Supabase 服务端 | ✅ 完全正常（`signup` 返回 200，签发 JWT） |
| 网络链路（IP 层） | ✅ 正常（ping 通，215ms） |
| DNS 解析 | ✅ 正常（`192.0.2.20`，阿里/DNSPod DoH 一致） |
| 证书链 | ✅ 完整（`Verify return code: 0`） |
| 设备信任库含 `GTS Root R4` | ✅ **已确认存在且启用** |
| Edge 浏览器访问该域名 | ✅ 通 |
| 华为浏览器 / 夸克 | ❌ 不通 |
| **App（RN）** | ❌ `Network request failed`，重试无效 |
| App 是否有网络流量 | ✅ 有（`rb=8820 tb=56292`），非完全断网 |

**结论：服务、网络、DNS、证书全部正常，但 App 请求失败。问题在客户端或设备对特定应用的处理上。**

---

## 1. 本轮新增的实测证据

### 1.1 设备基本信息

| 项 | 值 |
| --- | --- |
| 设备 | `ADY-AL00`（华为） |
| Android | 12 / API 31 |
| 包名 | `com.dorm.cleaner.preview` |
| UID | 10413 |
| 已装 APK | 0.3.4 / versionCode 7 |
| 网络 | 中国移动（Wi-Fi SSID `ZTE_72973D` + 蜂窝 `cmnet`） |

### 1.2 用 adb 取得的硬证据

| 编号 | 检查 | 命令 | 结果 |
| --- | --- | --- | --- |
| A1 | 域名解析 | `adb shell ping -c 3 <域名>` | ✅ `192.0.2.20`，3/3 通，215ms |
| A2 | App 网络流量 | `adb shell dumpsys netstats detail` | ✅ `uid=10413` 有 `rb=8820 rp=169 tb=56292 tp=252` |
| A3 | 私有 DNS | `settings get global private_dns_mode` | `null`（未启用） |
| A4 | 系统代理 | `settings get global http_proxy` | `null`（未设置） |
| A5 | VPN / tun 接口 | `ip addr` + `dumpsys connectivity` | 无活动 VPN，无 tun |
| A6 | 已装代理类应用 | `pm list packages` | `com.github.metacubex.clash.meta`（**未运行**） |
| A7 | App 联网策略 | `dumpsys netpolicy` | `UID=10413 rules=0 (NONE)` |
| A8 | 完整 logcat | `adb logcat -d` | **无任何** `ReactNativeJS` / `okhttp` / `SSL` 异常 |

**A8 是反常点**：RN 应用请求失败时通常会有原生层日志，但这里完全没有。可能原因：release 构建剥离了 `console`，且异常未走 Android 日志通道。

### 1.3 浏览器对照（同一设备、同一网络、同一时段）

| 浏览器 | 目标 | 结果 |
| --- | --- | --- |
| **Edge**（`com.microsoft.emmx`） | `supabase.example.invalid` | ✅ 返回 `No API key found` JSON |
| 华为浏览器（`com.huawei.browser`） | 同上 | ❌ 「暂时无法打开该网页」 |
| 华为浏览器 | `www.baidu.com` | ✅ |
| 华为浏览器 | `www.cloudflare.com` | ✅ |
| 华为浏览器 | `www.baidu.com`（另一轮） | ✅ |
| 夸克（`com.quark.browser`） | — | 未完成测试（Activity 名不匹配） |

**关键**：Edge 通、华为浏览器不通。两者都在同一台设备上。Edge 使用 Chromium 自带网络栈，华为浏览器可能使用系统栈或自有 DNS。

### 1.4 证书检查（本机 openssl）

```
0  s:CN=supabase.co
   i:C=US, O=Google Trust Services, CN=WE1
1  s:C=US, O=Google Trust Services, CN=WE1
   i:C=US, O=Google Trust Services LLC, CN=GTS Root R4
2  s:C=US, O=Google Trust Services LLC, CN=GTS Root R4
   i:C=BE, O=GlobalSign nv-sa, OU=Root CA, CN=GlobalSign Root CA
Verify return code: 0 (ok)
notBefore = Oct 24 13:22:36 2026 GMT
notAfter  = Jan 22 14:22:32 2027 GMT
```

**证书是 10 月 24 日新签发的**，距故障发现（10/31）仅 7 天。签发方为 `WE1`（Google Trust Services 较新的中间证书）。

### 1.5 用户确认设备信任库

用户在「设置 → 受信任的凭据 → 系统」中确认存在：

- `Google Trust Services LLC / GTS Root R1`
- `Google Trust Services LLC / GTS Root R2`
- `Google Trust Services LLC / GTS Root R3`
- **`Google Trust Services LLC / GTS Root R4`（开关已启用）**

**这条直接否定了「设备缺少根证书」的假设。**

---

## 2. 已排除的假设（附否定依据）

| 假设 | 否定依据 |
| --- | --- |
| Supabase 服务未启动 | `/auth/v1/signup` 返回 200 并签发 JWT |
| 匿名登录被关闭 | `/auth/v1/settings` 返回 `"anonymous_users": true` |
| 域名被整体封锁 | Edge 可访问；`www.cloudflare.com` 可访问 |
| DNS 污染 | 阿里 / DNSPod DoH 均返回正确 Cloudflare IP |
| IPv6 优先导致挂起 | 无 AAAA 记录 |
| 证书链不完整 | `Verify return code: 0 (ok)` |
| **设备缺 GTS Root R4** | **用户已确认信任库中存在且启用** |
| 私有 DNS 干扰 | `private_dns_mode = null` |
| 系统代理干扰 | `http_proxy = null` |
| VPN / Clash 残留 | 无活动 tun，Clash 未运行 |
| App 被完全断网 | netstats 显示有真实收发字节 |
| 偶发首次握手失败 | 重试按钮反复点击始终失败 |
| 配置或依赖变化 | 5 个 APK 版本配置一致，`supabase-js` 均 2.118.0 |
| 华为联网权限被禁 | 用户已确认移动数据与 WLAN 均允许 |

---

## 3. 当前待验证的假设（按可能性排序）

### H1：华为 EMUI 对特定应用的后台/前台网络调度限制（❌ 已排除）

**支持证据**：
- `dumpsys netpolicy` 显示 `UID=10413 rules=0 (NONE)`，而同表其他应用有 `ALLOW_METERED`
- 社区案例 [react-native-background-fetch#562](https://github.com/transistorsoft/react-native-background-fetch/issues/562) 描述：请求挂起 30 秒超时，**切到前台后立即完成**
- 用户观察到「转一会才失败」，符合超时而非立即拒绝

**否定证据（2026-10-31 新增）**：

- **用户实测"切后台再切回"无效**
- **第二台设备出现完全相同的错误**，若是单机调度策略，不应跨设备一致

**结论：H1 排除。**

### H2：RN 的 `fetch` 实现在该设备上存在缺陷（✅ 当前主假设，方案 A 即验证）

**支持证据**：
- [同一 issue](https://github.com/transistorsoft/react-native-background-fetch/issues/562) 中开发者改用 `XMLHttpRequest` 或 `axios` 后解决
- RN 的 `fetch` 实现不完全符合规范（[参考](https://stackoverflow.com/a/79005464/9910298)）
- logcat 完全无异常，符合 JS 层 Promise 挂起后超时的特征
- **第二台设备同样失败**，符合"RN 客户端共性缺陷"而非设备特异问题
- **切前台无效**，排除系统调度因素

**注意**：RN 0.76 的 `fetch` 底层是 OkHttp（原生），而 `XMLHttpRequest` 在 RN 中同样是原生实现但走不同的代码路径（`NetworkingModule` 的 XHR 分支）。两者在 header 处理、超时、连接复用上有差异，**因此方案 A 有实际意义**。

### H3：证书虽在信任库，但中间证书 `WE1` 在 Android 12 的校验策略下不被接受

**支持证据**：证书 10/24 新签发，故障 10/31 出现，时间吻合。

**反对证据**：`Verify return code: 0`；Edge 能通；系统信任库有根证书。

**验证方法**（见 §5.2）：用设备上的 `openssl` 或 Java 直接做 TLS 握手，观察是否报证书错误。

---

## 4. 方案 A：修复实现（待实施）

### 4.1 设计原则

1. **只改网络层**，不动业务逻辑、数据库、RLS、认证流程
2. **可开关**：通过常量或环境变量可回退到原生 `fetch`
3. **可观测**：失败时记录阶段标记（不记录 URL 参数、令牌、响应体）
4. **幂等**：同一实现支持所有现有调用点（auth、REST、RPC、Realtime 除外）

### 4.2 改动文件清单

| 文件 | 改动 | 风险 |
| --- | --- | --- |
| `src/api/xhrFetch.ts` | **新增**：基于 XMLHttpRequest 的 fetch 兼容实现 | 低 |
| `src/api/supabaseClient.ts` | 注入 `global.fetch`，加超时 | 中 |
| `tests/xhrFetch.test.cjs` | **新增**：封装行为回归 | 低 |
| `app.json` | `version` → `0.3.6`，`versionCode` → `9` | 低 |

### 4.3 实现要点

```ts
// src/api/xhrFetch.ts 骨架
export function createXhrFetch(timeoutMs = 15000): typeof fetch {
  return (input, init) => new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = typeof input === 'string' ? input : input.url;
    xhr.open(init?.method || 'GET', url, true);
    xhr.timeout = timeoutMs;
    // 设置 headers（跳过禁止的 header）
    // onload → 构造 Response（status, statusText, headers, text()）
    // onerror → reject(new TypeError('Network request failed'))
    // ontimeout → reject(new DOMException('timeout', 'TimeoutError'))
    // abort 支持
  });
}
```

**关键注意点**：

- `XMLHttpRequest` 的 `responseType` 应保持 `''` 或 `'text'`，再由 `Response.text()` 返回
- `Response` 构造在 RN 环境中可能不可用，需降级为最小兼容对象（`status`、`ok`、`headers.get()`、`text()`、`json()`）
- 必须支持 `AbortSignal`
- 超时应设为 15s（`pushRuntime.ts` 用的是 10s，可对齐）

### 4.4 验证步骤

1. `pnpm check`（类型 + 回归）通过
2. `pnpm export:android` 通过
3. 推送到 `codex/native-design` 触发 CI
4. 下载 unsigned artifact，本机用 `scripts/sign-android-preview.cjs` 签署
5. 用户真机安装，关闭 VPN、移动网络下测试

---

## 5. 必做的前置验证（5 分钟，可避免白费构建）

### 5.1 验证 H1：前台切换是否恢复

**步骤**：

1. 手机连电脑，`adb devices` 确认在线
2. 打开苏宿，进入「回到你的寝室」页并出现 `Network request failed`
3. **按 Home 键切到桌面，等 3 秒，再切回苏宿**
4. 观察是否自动恢复或「重试恢复」按钮是否变有效

**判读**：

| 结果 | 含义 | 下一步 |
| --- | --- | --- |
| 切回后立即恢复 | **H1 成立**，是系统调度问题 | 方案 A 可能无效，应优先考虑保活/前台服务或换后端 |
| 切回后仍失败 | H1 不成立 | 走方案 A 验证 H2 |

### 5.2 验证 H3：设备侧 TLS 握手

设备连上后执行（需要设备上有可用工具；`toybox` 无 `nc`/`curl`，可用 `openssl s_client` 若存在）：

```bash
adb shell "echo | openssl s_client -connect supabase.example.invalid:443 -servername supabase.example.invalid 2>&1 | grep -E 'Verify return code|verify error'"
```

若设备无 `openssl`，跳过，改为在 App 中记录底层错误（见 §4.3 的可观测性要求）。

---

## 6. 方案 B（备选）：换后端端点

**仅在方案 A 无效时启动。**

| 方案 | 端点 | 改动量 | 成本 |
| --- | --- | --- | --- |
| CloudBase PG | `susu-example-project.api.tcloudbasegateway.com` | 大（换 SDK + 改 RLS 角色 + 放弃 Realtime） | 免费环境已有 |
| MemFire Cloud | `*.app.memfiredb.com` | 小（原生 Supabase 兼容） | ¥29.9/月起，需实名 |

**CloudBase 环境已存在**，可直接用于连通性验证（不必先迁移数据）。

---

## 7. 构建与发布流程

### 7.1 本机能力边界

| 环节 | 本机 | 说明 |
| --- | --- | --- |
| 改代码 / 跑测试 | ✅ | `pnpm check` |
| 编译 APK | ❌ | 无 Android SDK，**必须走 GitHub Actions** |
| **签名 APK** | ✅ | `java` + `apksigner.jar`（在 artifact 内）+ `.android-signing/` |
| 推送代码 | ✅ | `origin` = `BAOXIAOPAI/dorm-cleaner` |

### 7.2 完整流程

```bash
# 1. 改代码后本地检查
pnpm check

# 2. 提交并推送（自动触发 CI）
git add -A && git commit -m "fix: use XHR-based fetch for Android network reliability"
git push origin codex/native-design

# 3. 等待 CI 完成，下载 artifact（需 gh CLI 或网页下载）
#    artifact 名：susu-android-unsigned-0.3.6-<commit>

# 4. 本机签名
node scripts/sign-android-preview.cjs <artifact-dir>

# 5. 校验
#    产物：dist/android-preview/susu-0.3.6-preview.apk
#    附 .sha256 / .build.json / SIGNATURE.txt
```

### 7.3 发布更新

| 目标 | 操作 |
| --- | --- |
| GitHub 源码 | push + 打标签 `v0.3.6-preview.1` |
| Supabase | **本轮无需改动**（不涉及数据库/RLS/Auth 配置） |
| 下载页 | 更新 `dist/github-pages/docs/latest.json` 的 `versionName`/`versionCode`/`apkUrl`/`sha256`/`sizeBytes`/`notes` |
| 公开 Release | 上传 APK 到 `BAOXIAOPAI/susu-downloads` |

---

## 8. 回滚步骤

### 8.1 代码回滚

```bash
git checkout v0.3.5-prep.1 -- src/api/supabaseClient.ts
# 或整体回退
git reset --hard v0.3.5-prep.1
```

### 8.2 APK 回滚

**注意**：Android 不允许用更低的 `versionCode` 覆盖安装。

| 场景 | 做法 |
| --- | --- |
| 0.3.6 有问题，想退回 0.3.4 体验 | **不能直接装 0.3.4**（versionCode 7 < 9）。需从 0.3.4 源码重编，把 versionCode 提到 10，重新签名 |
| 只想撤回下载页 | 改回 `latest.json` 的 0.3.4 条目，重新部署 Pages |

### 8.3 签名与密钥

- 私钥：`.android-signing/preview.keystore`（**已在 .gitignore 中，不可上传**）
- 密码：`.android-signing/password.txt`
- 别名：`hezhu-preview`（**不可更改**，否则无法覆盖升级）
- 包名：`com.dorm.cleaner.preview`（**不可更改**）

---

## 9. 交接清单（给下一个 AI / 开发者）

### 9.1 必读文件

1. `AGENTS.md` — 协作约定与业务边界
2. `HANDOFF.md` — 项目总交接
3. 本文件 — 网络故障排查与方案
4. `docs/operations/NETWORK_EVIDENCE_20261031.md` — 完整证据链

### 9.2 当前状态

- **分支**：`codex/native-design`
- **已发布版本**：0.3.4 / versionCode 7（公开）
- **源码版本**：0.3.5 / versionCode 8（未发布 APK）
- **本轮改动**：仅新增文档，未改代码
- **未跟踪目录**：`docs/roster/`、`frontend_redesign/`（保留，勿删）

### 9.3 下一步（按顺序）

1. **先做 §5.1 的前台切换验证**（决定方案 A 是否有意义）
2. 若 H1 成立 → 优先评估保活方案或方案 B，不要盲目改 fetch
3. 若 H2 成立 → 实施方案 A，走 §7.2 流程
4. 真机验证通过后才更新下载页

### 9.4 禁止事项

- ❌ 不要在生产库执行 `tests/*.integration.sql`
- ❌ 不要重跑 `docs/DATABASE.sql`
- ❌ 不要删除生产库的 Auth 用户（**注意：本轮验证时创建了 4 个匿名用户，需用户确认后清理**）
- ❌ 不要上传私钥、密码、`.env.local`
- ❌ 不要降低 versionCode
- ❌ 不要更改包名或签名别名

---

## 10. 待用户确认事项

| # | 事项 | 状态 |
| --- | --- | --- |
| 1 | 生产库中 4 个匿名 Auth 用户是否清理 | **待确认** |
| 2 | 是否先做 §5.1 验证再改代码 | **待确认** |
| 3 | 方案 A 实施后，是否直接发布 0.3.6 | 待定 |

## 11. 参考来源

- [react-native-background-fetch#562](https://github.com/transistorsoft/react-native-background-fetch/issues/562) — fetch 挂起、切前台恢复、改 XHR/axios 解决
- [expo/expo#16451](https://github.com/expo/expo/issues/16451) — 证书链不完整导致 Android `Network request failed`
- [supabase/discussions#35041](https://github.com/orgs/supabase/discussions/35041) — Expo SDK 52 + Supabase 网络失败
- [RN fetch 实现缺陷](https://stackoverflow.com/a/79005464/9910298)
- [Android Doze / App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby)
