# CVM 精简后端第一阶段实测

日期：2026-11-03（北京时间）。**已部署独立测试后端；当前公开 APK 仍是 0.3.7 / build4，连接 CloudBase。没有迁移或停用旧服务。**

后续已进入独立手机包阶段，最新入口和用户“不得覆盖旧版”的要求以 [CVM 独立手机测试](CVM_PHONE_TEST_20261103.md) 为准；下文保留第一阶段当时的实测范围。

## 本轮完成

使用原有专用 SSH 密钥和固定主机指纹接入独立 CVM `192.0.2.10`，无须重新添加公钥。原生安装 Ubuntu 仓库的 PostgreSQL 18.6、Node 22.22.1，没有安装 Docker 或整套 Supabase。App 开发机继续使用 Node 24.18 / pnpm 11.5.1。

实现位于 [backend/cvm](../../backend/cvm/README.md)：

- 独立 `susu_cvm_test` 数据库，保留原事务状态机、私有 PIN hash、宿舍隔离、冻结投票门槛/资格和自主排班。
- 256 位随机 token，数据库只存摘要；服务端验证身份后在同一事务设置 claims 和 anon 角色。原生会话不依赖 CloudBase Auth，也不能拿旧令牌直接登录。
- API / 通知后台使用不同系统和数据库账号、Unix socket peer 认证、NOINHERIT 与最小授权；没有数据库口令。
- `127.0.0.1:8787` HTTP 业务网关，固定 RPC 白名单、参数化 SQL、请求上限、限流、错误脱敏。PostgreSQL 没有 TCP 监听。未开放公网业务端口。
- systemd API 常驻；通知后台每分钟一次有界执行，保留租约、重试、持久 CID 与到期结算；目前发送关闭、没有厂商密钥。
- 每天北京时间 03:30 原子备份到服务器私有目录，本地保留七天；已额外下载一份私有测试备份到开发机。
- 构建产物携带锁文件、可移植 JS 依赖及 `BUILD.json` 来源；首次初始化拒绝覆盖已有库，发布目录和 previous 软链接用于代码回滚。

## 实际通过的验证

| 层次 | 实际结果 |
| --- | --- |
| App 检查 | `pnpm check`：类型检查、153 项回归全部通过；包含原有 CloudBase worker 回归 |
| 平台资源导出 | Web / Android 均成功；没有生成或发布新 APK |
| 业务 SQL | 可丢弃 `susu_cvm_regression`：宿舍隔离、PIN 锁定、状态机、通知租约/CID/重试、超时、最新自主排班与历史不变性全部通过 |
| 原生认证 SQL | 单独可丢弃 `susu_cvm_ci`：受限角色、摘要查询、过期拒绝、清理解绑但保留业务数据、后台维护通过 |
| 真实系统账号 | 以 susu_api 的 peer 登录验证：不能切 service_role，不能读凭证/会话表，不能调用后台维护；事务结束角色正确恢复 |
| 真实 HTTP | 服务器回环 35 请求：身份、跨宿舍拒绝、手选排班、冻结门槛、并发投票、并发重复完成、实际当班人归属、个人消息、PIN 换绑、续期/吊销通过；该轮 P95 87ms、最大 112ms |
| 有界并发 | 8 客户端、160 次同步，共 176 请求，均成功；该轮 P95 65ms、最大 113ms |
| 服务重启 | 重启 PostgreSQL 和 API 后，原 token、成员绑定和宿舍数据恢复通过 |
| 备份还原 | 最终快照还原到单独新库；19 张表 / 155 行完全一致，表/函数权限、RLS 开关与策略一致；私有备份下载到 Mac 后 SHA-256 一致 |
| 跨机器链路 | 开发机通过固定主机公钥校验的 SSH 隧道执行同一 35 请求验收通过；该轮 P95 260ms、最大 297ms，不能替代手机网络验收 |

源码提交 `2533978ebfbd996c1f670071ee3868f3d00a2124` 的两组远端检查均成功：[CVM PG18 / 原生身份 / 受限角色 HTTP / 业务回归](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41581540643)、[App 153 项回归 / 原有五组数据库回归 / Web 与 Android 资源导出](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41581540652)。服务器最终 release 为 `/opt/susu-cvm/releases/cvm-test-20261103.1`，`BUILD.json` 对应该源码提交，API、维护 timer 和备份 timer 最终均为 active，维护最近执行成功。

权限回归最初尝试在 postgres 会话 `SET ROLE susu_api` 后测试切换角色，发现 PostgreSQL 的 SET ROLE 授权仍按 session_user 判断，因此该夹具无法证明实际账号边界。已修正为角色成员关系断言，并另用真实 OS susu_api → peer 登录验收，未放宽任何运行账号权限。

性能数字仅代表本轮短时合成请求，不能推广为公网手机延迟、容量上限或长期稳定性。原接口执行角色约束未改；CVM 新入口只增加直接数据库适配，CloudBase 原入口仍要求原环境和服务端 key。

## 资源观察

8 客户端验收后，API systemd cgroup 峰值 **25,767,936 字节（约 24.6MiB）**，PostgreSQL cgroup 峰值 **62,980,096 字节（约 60.1MiB）**；通知维护 oneshot 首轮峰值约 17.8MiB，备份约 4.6MiB。机器总内存 1962MiB，可用约 **1424MiB**，Swap 使用 **0**。

这是系统报告的当时峰值，不是所有共享内存的简单可加总承诺。PG 配置为 shared_buffers 128MB、max_connections 24；API / worker 连接池各最多 4。尚未进行长期 soak、峰值写入或磁盘故障实验。

## 当前服务器位置与恢复边界

- 当前代码：`/opt/susu-cvm/current`，指向版本化 `releases/`；`previous` 保存前一版。
- PG 配置：`/etc/postgresql/18/main/conf.d/susu-cvm.conf`。
- systemd：`susu-cvm-api.service`、`susu-cvm-notifications.service/.timer`、`susu-cvm-backup.service/.timer`。
- 私有备份：服务器 `/var/backups/susu-cvm/`（0700）；开发机忽略 Git 的 `dist/backups/cvm-test-20261103.dump` 与 `cvm-test-20261103-final.dump`（0600）。含测试 PIN hash 与 token hash，不上传公开仓库或聊天。
- 已还原的是同一台 CVM 上的新库，开发机已取得副本；**异机数据库还原、整机重启和长期离机自动备份尚未验收**。
- `susu_cvm_ci`、`susu_cvm_regression`、`susu_cvm_restore_test` 均为本轮明确创建的合成可丢弃库；不能据此删除不在此清单内的库或用户数据。

所有新增数据库回归只在上述新库执行。原 CloudBase/Supabase 数据、调度器、发送开关和密钥均未操作。旧环境的资源消耗不会因本轮部署自动停止。

## 下一步

1. 确定并验证国内手机可访问的 HTTPS 入口；当前只有 SSH 隧道，不向 APK 配置明文 IP 地址。
2. 实现独立 CVM 认证客户端和 Provider 接入，接好消息、设备、诊断、退出/恢复路径，旧后端配置仍可回退。
3. 演练真实数据备份与增量迁移，以及新旧 Auth 的成员重新绑定；不能只复制业务表就认为身份已迁好。
4. 在授权范围内再处理厂商密钥传输与测试设备发送，验证后台/锁屏及重试；本轮没有发送真实推送。
5. 演练异机恢复、持续观察资源，确认试用到期处理，再发布同包名、同签名、递增 versionCode 的新版 APK，并由用户实际网络和手机验收。

Git 分支 `codex/cvm-lean-backend`、回滚标签 `cvm-test-20261103.1` 保存第一阶段测试版本；它不是新的公开 App 发布或生产切换声明。已知 schema 不变时可切回旧 release；下一次修改 schema 前必须先备份并设计迁移。
