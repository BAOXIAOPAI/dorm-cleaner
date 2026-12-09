# 后端选型复核：从偶尔连上到日常可用

日期：2026-11-01（北京时间）。性质：基于工作区代码、用户实测记录、开发者第一手报告与当前官方资料的技术评估；不是迁移完成记录。

## 1. 推荐结论

**苏宿应优先采用中国大陆地域的托管 PostgreSQL / Supabase 服务，保留服务器端事务与权限模型。香港 VPS 自建、普通 Cloudflare Workers 反代均不作为长期首选。**

原因不是六个人需要多高性能，而是：现有国内手机直连已不满足使用要求；用户不希望长期运维；项目最值得保留的是数据库里的状态机、宿舍隔离、PIN 校验与通知事务，而不只是客户端 SDK。

下一步有明确顺序：

1. **先核价并验证原生 Supabase 兼容的大陆托管服务，第一候选为阿里云 AnalyticDB PostgreSQL 版 Supabase。** 它有免费开发测试规格，可用于独立验证；正式使用必须先取得付费配置、续费与备份报价，不能把测试免费版当成稳定生产方案。SDK 兼容、Edge Functions 和 Secrets 有官方说明；匿名 Auth、私有 schema、所需扩展及本项目权限仍须实测。[官方产品文档](https://help.aliyun.com/zh/analyticdb/supabase)
2. **MemFire 是低价兼容候选，适合做对照验证，尚不足以直接定为正式后端。** 必须先确认当前 Auth 版本支持 `signInAnonymously()`、扩展与导出恢复能力，并验证所有室友的网络。公开定价页可访问不等于已核实长期可靠运营。
3. **CloudBase PG 是有价值的备选，不应因“没有 Realtime”被排除。** 最新项目资料称已有测试环境，可先用它验证国内手机网络；但正式迁移需要适配 Auth / RLS、RN 存储和调度费用。原生兼容托管若能满足预算与验收，优先复用现有代码；若其价格或开通条件不合适，再投入 CloudBase 适配。
4. 火山 AIDAP Supabase 纳入报价对照；已有 Edge Function 能力，但不能按“只有数据库一项费用”估算。完全换成文档型 BaaS、自己拼接认证服务和 PostgREST，暂不优先。

**目前可以确定架构方向，尚不能诚实地宣布某个厂商已达到稳定验收。** 正式服务商的最后选择取决于真实报价和同学手机上的持续验证，而不是产品名、促销价格或开发机成功一次。

## 2. 当前项目状态与证据边界

已阅读 `AGENTS.md`、`HANDOFF.md`、`BACKEND_SELECTION_QUESTIONS.md`、`VERSION_0.3.6_NOTES.md`、既有网络证据、CloudBase 评估、状态与调度记录，并核对客户端和 SQL。

- 工作区 `package.json` / `app.json` 为 **0.3.6 / code 9**；HEAD `ed7049b`，包含网络层提交 `179f675`。新版本文档记录 0.3.6 本地测试、未公开发布，公开版本仍为 0.3.4。本轮未独立访问发布页重新验真，也未发布任何内容。
- 用户主设备能部分使用，同学设备仍失败；最新用户反馈仍是“有概率连上”。这不构成全员可用验收。
- 旧文档中的“没有腾讯云账号或环境”已被较新的选型问题文档更新为“已有账号和免费测试环境”。本轮未登录腾讯云核验该环境的实际模式、地域、状态或计费。
- RN 0.76.7 的 `Libraries/Network/fetch.js` 引入 `whatwg-fetch`；因此“XHR 必然走另一条原生链路”的解释不成立。15 秒超时是已确认的实现差异；它是否解释全部改善，没有控制变量测试，仍是推断。

以下表述应作为后续决策的修正口径，保留旧记录以便追溯：

| 原文档表述 | 本轮复核 |
| --- | --- |
| `ERR_CONNECTION_RESET` 足以确定是域名封锁 / SNI 问题 | 它表示连接重置，不能单独定位由服务端、设备、中间网络还是 TLS 检查引起；现有证据足以否决当前直连的验收，不必先证明具体干扰机制才能比较替代路径 |
| 一台浏览器成功证明国内链路没问题 | 只证明当时该设备、该网络、该次请求可达；新失败证据不能被覆盖 |
| 超时导致 0.3.6 变好已被证实 | 超时能避免部分长时间等待；改善幅度的因果尚未被独立证实 |
| Supabase 兼容服务只换 URL / key | 客户端改动可能少；Auth 身份、会话存储键、扩展、调度、密钥和恢复流程仍要处理 |
| CloudBase 官方不支持 PG Realtime | 已过时：有 `app.realtime()`、Postgres CDC 官方文档；需要环境实际开启，RN 组合仍待验收 |
| 阿里云 / 火山均缺 Edge Functions | 不能一概而论：阿里 AnalyticDB Supabase 与火山 AIDAP Supabase 均有相应官方能力说明 |
| 有 30 秒轮询就保证最多 30 秒同步 | 只在 App 前台、轮询持续执行且请求成功时成立；还要加请求耗时，失败时会更久，后台没有此保证 |

## 3. 其他开发者实际如何处理

### 同类问题存在，但“换个海外区域”没有通用保证

2025-03-20 的 Supabase 社区提问描述了中国、老挝用户间歇失败、VPN 后可用。2025-06-09 的回复称换新加坡后仍有问题；截至页面可见的 2026-02 回复仍在询问解决办法。它支持“问题不只发生在苏宿”，并不能证明所有大陆用户都被封锁。[原始讨论 #34296](https://github.com/orgs/supabase/discussions/34296)

另一条从 2024-07 开始的讨论反馈大陆请求不稳定，而 2026-02 有开发者说欧盟区域的应用在中国短测能用。两者可以同时成立，说明短测成功不足以推出稳定性。[原始讨论 #27678](https://github.com/orgs/supabase/discussions/27678)

### 自建确有改善案例，但不能把案例扩展成香港稳定性数据

项目已引用的开发者自述记录了自建后 REST 从 700ms+ 降到 50–100ms，同时记录数据迁移、Functions 部署、Secrets 和配置管理的额外工作。**文章没有说明服务器就在香港，也没有多运营商、长期成功率或丢包样本。** 因此它能作为自建的可行性经验，不能作为“香港 ¥30–60 VPS 足够稳定”的证据。[开发者迁移实践](https://cloud.tencent.com/developer/article/2587891)

### 反代是可行技术，但不是稳定性结论

开发者公开了 Workers 代理实现，有的明确只属于概念验证，有的项目宣称覆盖 HTTP 和 WebSocket；这证明能实现代理，不代表在大陆验收过。[代理原型源码](https://github.com/kristianfreeman/supabase-workers-proxy)、[代理工具作者说明](https://jiobase.com/self-host)

Supabase 官方也记录了区域故障中的代理措施：曾恢复部分 API，但认证回调和 Storage URL 仍受硬编码域名影响；不同故障层的适用措施不同。该文描述的是阿联酋、也门、印度事件，不能直接认定苏宿故障原因相同。[Supabase 官方复盘](https://supabase.com/blog/navigating-regional-network-blocks)

因此不能把“在印度通过 Workers 修好”直接外推为“苏宿在中国永久稳定”。Cloudflare 官方明确区分境外网络与中国网络；后者是 Enterprise 的独立订阅，普通免费 Workers 不等于获得境内节点。[Cloudflare 中国网络说明](https://developers.cloudflare.com/china-network/)

## 4. 各条路线的实际代价

| 路线 | 对苏宿的优势 | 主要问题 | 判断 |
| --- | --- | --- | --- |
| 大陆原生 Supabase 兼容托管 | 最可能保留 UUID Auth、RLS、事务 RPC 与客户端 | 兼容版本、扩展、HTTPS、备份和正式总价都需核验 | **首选路线** |
| MemFire 托管 | 有低价套餐，公开提供数据库、认证、实时和云函数 | 现代匿名 Auth / 扩展兼容性不明；缺足够可信的长期独立运行数据 | **有条件候选** |
| CloudBase PG 上海 | 国内服务，较新记录称已有测试环境，保留 PostgreSQL 思路 | 身份语义不同、RN 适配、定时任务与活跃计费 | **备选；可先做网络基线** |
| 香港 VPS 完整自建 | 控制版本和域名，保留大部分技术栈 | 仍经跨境链路；单机故障、备份恢复、升级由自己负责 | 不适合目前的运维偏好 |
| 自有入口反代现有 Supabase | 无需搬业务库，旧服务端仍托管 | 入口与回源两段网络；需运维或依赖边缘平台；完整鉴权与 WS 都要验证 | 可做小规模对照 / 过渡 |
| 国内 PostgreSQL + 自建 Auth / PostgREST | 可以减少不需要的组件 | 实际仍在维护认证、密钥、网关、升级；可能又要自建实时与推送调度 | 当前不比托管省心 |
| 文档型 BaaS / 自写全新后端 | 可使用国内生态 | 重写并发状态机和授权，验证范围最大 | 当前无必要 |

LeanCloud、融云、野火等名称不代表等价后端能力。只有证明能保留同等级事务与身份校验的具体产品，才值得进入下一轮；不因“有即时消息”就适合替换整个清洁业务数据库。

### 阿里云、火山：先区分具体产品，再看正式报价

阿里云存在 RDS Supabase、AnalyticDB Supabase、PolarDB Supabase 等不同产品，不能混用能力或价格。此次优先研究 **AnalyticDB PostgreSQL 版 Supabase**：官方列出 API / SDK 兼容、Edge Functions 和 Secrets，免费 1C2G 明确只用于开发测试；付费按计算与存储计费。[ADB 产品与费用说明](https://help.aliyun.com/zh/analyticdb/supabase)、[商业化公告](https://help.aliyun.com/zh/analyticdb/analyticdb-for-postgresql/product-overview/notice-analyticdb-postgresql-supabase-is-commercialized)

RDS Supabase 的托管模块免费不等于整套服务免费，官方说明仍收底层数据库规格与存储费。这里只将它作为报价对照，不把别的数据库促销直接当成 Supabase 的续费价格。[RDS 官方说明](https://help.aliyun.com/zh/rds/apsaradb-rds-for-postgresql/supabase/)

火山的 AIDAP Supabase 已有 Deno Edge Function 使用文档；算力分数据库和 Supabase 服务两部分，不能只算其中一项。`pg_cron` 文档存在也不等于已经核实所有目标 Supabase 实例的 Vault / `pg_net` 权限。[Edge Function](https://docs.volcengine.com/docs/aidap/supabase-using-edge-function?lang=zh)、[产品规格](https://docs.volcengine.com/docs/aidap/Product_specifications?lang=en)、[计费项](https://docs.volcengine.com/docs/aidap/billing-items-and-prices?lang=en)

两家的正式最低配置、地域库存、HTTPS 入口、备份保留与恢复、到期和续费总价均未在用户控制台验证；不编造月费，也不因“大厂”就视为手机网络验收通过。

### MemFire：¥29.9 的信息是真的，但不等于已选定

公开页面列出入门 ¥29.9/月、2 GB 库、20 万次调用、15 GB 备份容量，SLA 标为 99.00%。按 30 天换算，1% 为 7.2 小时；这是比例解释，**不是实际每月停机预测**。免费应用超过 7 天不用会暂停；页面还写明付费到期后的暂停与销毁规则。[MemFire 官方定价与 FAQ](https://memfiredb.com/price.html)

本轮没有找到足够可信、持续时间明确、覆盖当前版本的独立可靠性数据，也没有核实其 `signInAnonymously()`、`supabase_vault`、`pg_net`、备份导出 / 恢复操作。应标记“未知”，不能据此说它已停运，也不能据官网在就说完全可靠。

### CloudBase：Realtime 已有，但认证与成本仍是关键

当前官方提供 `app.realtime()` 的 Broadcast / Presence / Postgres CDC；CDC 要先确认环境存在 `realtime` schema，再配置 `cloudbase_realtime` publication、连接角色和业务 RLS。文档能力不等于目标环境已开通，也不等于 RN 已验收。[快速开始](https://docs.cloudbase.net/api-reference/webv3-pg/realtime/quick-start)、[CDC 配置](https://docs.cloudbase.net/en/api-reference/webv3-pg/realtime/postgres-cdc)

身份差异明确存在：CloudBase `auth.users.id` 是 `varchar(64)`，`auth.uid()` 返回 text；匿名登录 token 的角色为 `anon`，公共 Publishable Key 也是 `anon`，后者的 `sub` 为固定字符串 `anon`。苏宿当前通过 UUID Auth 与 `authenticated` 授权。迁移要改 Auth 关联列和相关比较 / 权限，并拒绝无真实登录用户的公共 key；不能批量把所有策略开放给 `anon`。宿舍、成员、任务等业务 UUID 无须整体改成字符串。[CloudBase PG 认证说明](https://docs.cloudbase.net/en/authentication-v2/auth/auth-pg)

官方 RN 适配文档列出 RN 0.76+ / Expo 52+，但示例使用 MMKV 3；MMKV 3 要求新架构，苏宿当前 `newArchEnabled=false`。应先做最小原生构建，验证可否保留 AsyncStorage 或适配兼容版本；这些替代办法本轮未验证，不能为接后端直接连带升级整个原生架构。[RN 适配器](https://docs.cloudbase.net/en/api-reference/webv3-pg/adapter/rn-adapter)、[MMKV 3 官方限制](https://raw.githubusercontent.com/mrousavy/react-native-mmkv/v3.3.3/README.md)

费用不能只看个人套餐。共享 PG 按 5 分钟窗口、0.5 核统计；窗口里有数据库访问或内部定时 / 函数处理就算使用。产品页给出的 CPU 单价为 ¥0.342/核·小时。**如果两个每分钟 Cron 原样迁入并持续运行，按这套公开规则估算，30 天计算用量为 0.5 × 24 × 30 = 360 核·小时，价值约 ¥123.12**，尚未包含其他资源，套餐点数可抵扣，不能再简单与套餐价机械相加。账号是否适用及实际账单仍待控制台确认。[计量规则](https://cloud.tencent.com/document/product/876/120713)、[产品单价](https://cloud.tencent.com/product/tcbs)

因此 CloudBase 若进入实施，必须一并设计调度方式，避免空转保活。减少定时频率会影响无人在线时的超时结算时效；必须明确取舍，不能静默丢掉此能力。

### 香港自建：4GB 可做，但不符合“不想运维”的约束

当前 Supabase 官方 Docker 文档给全组件最低配置为 **4 GB RAM / 2 核 / 40 GB SSD**，推荐 8 GB+；可裁掉不用的服务。故“六个人一定需要 8–16GB”不成立，“4GB 一定稳定”也不成立。[官方要求](https://supabase.com/docs/guides/self-hosting/docker)

本项目尚未使用的 Storage / imgproxy 可考虑不跑，日志分析和 Studio 可按需；Auth、Postgres、PostgREST、网关，以及实际需要的 Realtime / Functions 要保留或提供替代。裁组件之后仍要测试，不能随意删依赖。

如用户将来愿意承担运维，可采用自动化的每日加密逻辑备份、异机保存、配置与密钥单独备份，并定期在空环境恢复。每日备份通常意味着最多约一天数据损失窗口；更低 RPO 需连续归档 / PITR。单盘快照或同一台机器里的备份不能代替异机恢复能力。

具体日常工作是检查告警、备份结果、磁盘 / 容器健康、证书和账单；升级前测试与备份，按月演练恢复。稳定期每周可安排 15–30 分钟巡检、每月额外安排升级和恢复窗口，这是工作预算建议，不是保证；出现安全补丁、损坏或网络故障时，耗时不可预测。VPS 月租也不包括全部备份、域名和人的维护成本。

本轮没有取得能代表室友运营商的香港线路持续拨测，故不推荐具体 VPS 厂商，也不承诺“香港就不丢包”。

## 5. 真正要迁移的内容

代码核对表明迁移不止一个 `IDataProvider`：

| 范围 | 已有依赖 | 迁移必须保留 / 验证 |
| --- | --- | --- |
| 主数据 | `supabaseDataProvider.ts`，8 个核心业务 RPC、会话恢复、直接成员查询 | 事务、行锁、身份绑定、半数门槛、冻结资格、幂等完成、PIN 尝试限制 |
| 消息 | `NotificationContext.tsx` / `notificationClient.ts` 直接依赖客户端 | 私人消息 RLS、已读、未读数、订阅、前台补拉 |
| 日志 | `diagnostics.ts` 直接用客户端 | 脱敏、权限、重复报告去重、上传限流与 30 天清理 |
| 推送设备 | `pushRuntime.ts` 直接调用 RPC | 设备归属、换身份失效、登记 / 解绑；派发开关保持明确 |
| 服务端调度 | 两个分钟任务、一个每日清理任务 | 过期投票、派发门控、保留期，不能只迁表而忘掉任务 |
| 服务端函数与密钥 | `push-dispatch`、Vault、`pg_net` 与一次性 HMAC | Functions 运行时 / 环境变量、密钥读取、nonce 防重放、失败重试与投递记录 |

如果目标缺少 `pg_cron`，可由受控定时云函数调用狭窄的服务器入口；缺 Vault 可使用目标平台 Secrets，在服务端取密钥；缺 Edge Functions 可移植到受支持的云函数运行时。**这不是重写投票状态机，而是替换调度与派发外壳**，但仍需改运行时 API、权限和鉴权，不是复制一份 JS 就完成。

如采用反代且后端仍是同一个 Supabase，原 JWT 可能继续有效，但当前 SDK 默认会话存储键取 URL hostname 的首段。仅改域名可能使旧会话读不到，应显式设计存储键兼容。若是换后端实例，旧 JWT / refresh token 通常不能直接沿用，需验证身份迁移或通过现有昵称 + PIN 安全重新绑定，避免生成重复成员。[Supabase 官方迁移边界](https://supabase.com/docs/guides/self-hosting/restore-from-platform)

迁移还需确认旧平台可导出的 Auth 资料、目标平台允许导入的对象与版本；不得往新库直接重跑 `docs/DATABASE.sql` 覆盖已有数据，不能用 service role 放进 APK 来绕过 RLS。

## 6. 实时性与轮询

**六人清洁任务可以接受 30 秒前台轮询作为兜底，不必为保留 WebSocket 而放弃稳定的主链路；投票进行中仍适合秒级刷新。** 服务端裁决始终以事务最新状态为准，轮询间隔不会改变半数门槛。

现有每轮实际有一条宿舍详情 RPC，加上消息列表、未读统计两条请求，约 **3 条 / 30 秒 / 前台设备**，未计订阅、写入、Auth 刷新与首次加载。6 人每人每天前台使用 1 小时，30 天基础轮询约 64,800 次；若都全天前台则约 155.52 万次。不能只用“人数少”估算调用额度。

建议后续做自适应前台同步：活跃投票时 3–5 秒、普通查看 30–60 秒，后台停止轮询，恢复前台立即补拉；Realtime 成功时可适当降低轮询频率。该方案尚未实现，也需结合目标平台请求与活跃窗口计费测试。当前通知推送尚未验收，后台及时提醒不能由轮询或 Realtime 代替。

超时与重试仍应保留，但读取可安全重试与写入需区分。创建任务 / 发起投票等写入发生响应丢失时，不能盲目重放；先补读确认结果或引入服务端幂等请求 ID，避免“重试一次多建一个任务”。

## 7. 验收门槛与执行顺序

“所有室友不用 VPN 能日常使用”应变成可记录的门槛。下面是建议验收方案，**全部尚未在候选服务执行**，不是声称已经达到的指标。

1. **先过资源关**：确认中国大陆地域、正式月费 / 续费 / 超额、最低持续费用、HTTPS 和域名需求、数据库与管理端暴露范围、备份恢复、版本与扩展清单；免费开发测试资源仅做试验。使用平台提供的入口也要核实其实际 App 接入要求，不笼统承诺“平台备案就不需要任何其他手续”。
2. **再过网络关**：原来失败的同学手机必须参加；覆盖室友实际使用的移动 / 联通 / 电信以及校园 Wi-Fi，不具备的运营商明确记未测。使用独立空测试环境和合成数据，不在生产库压测。
3. **每个设备 / 网络组合**：建议至少 20 次冷启动与会话恢复、200 次分散在不同时段的读取，记录首次成功率、有限重试后的结果和耗时分位数。首次失败必须单列，不能用最终重试成功掩盖。冷启动复用测试登录态，少量新建匿名身份，避免把测试做成大量匿名注册。
4. **跨设备业务关**：至少两台手机做加入、投票、同时投票、完成、重复完成、换成员与隔离测试；恢复昵称 + PIN 身份；验证 Auth token 过期后刷新、飞行模式恢复、Wi-Fi / 流量切换、后台停留后恢复。关键读写建议以正常网络 P95 小于 2 秒为目标，首次建会话单列；目标值可按实测调整，不能当作厂商 SLA。
5. **至少 48–72 小时观察**：包含晚高峰和次日会话恢复。不得出现某位室友持续无法登录；权限与重复履约必须零错误。有限样本全通过只代表本轮验收通过，不能统计上证明未来 100% 可用。
6. **迁移演练关**：在可丢弃测试库运行现有业务数据库回归和迁移适配回归；演练备份恢复、Auth 重新绑定、调度、日志和推送关闭状态。完成后再计划生产备份与切换。

实际下一步建议是取得 **阿里 ADB 正式报价与开发测试资格、MemFire 兼容性确认、现有 CloudBase PG 环境配置**，先按上面资源关筛掉不合适的候选，再把最合适的一个接入独立测试 APK。这里的“第一候选”不是购买授权，也不是正式迁移决定。

正式切换时保留旧库，在短暂写入暂停窗口迁移并验证，只允许一个业务写入源。切换后如果新库已经产生数据，回滚必须处理这些增量；不能只改 URL 就丢弃新记录，也不建议当前规模引入双写或自动跨库故障切换。

## 8. 本轮完成与未完成

- 已完成：工作区文档与关键代码核对、开发者案例检索、当前官方能力与计费复核、以上选型建议。
- 未完成：任何候选服务账号 / 控制台验收、正式报价、真实手机网络测试、数据库迁移、代码修改、APK 构建或发布。
- 原有未提交资料保留。本轮仅新增此复核文件，未改写原始网络证据与用户选型问题。
- 官方 Changelog 已检查；2026-10-12 公告称最早 2026-11-10 移除少数旧 TLS 1.2 密码套件。这是后续验收时需留意的变更，**不能倒过来解释已发生的 10 月故障**。[官方变更公告](https://supabase.com/changelog/cbc-tls-ciphers-deprecated)
