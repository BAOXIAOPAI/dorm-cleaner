# CVM 精简后端：独立试用环境

这是已部署的独立测试后端。**CVM 0.3.8 / code 2 已发布，实时同步与后台远程通知已在 Android 31 AOSP 验收通过；旧 CloudBase 包和服务保留。** 当前进度见 [0.3.8 发布记录](../../docs/operations/VERSION_0.3.8_CVM.md)和 [当前交接入口](../../CURRENT_STATE.md)，第一阶段实测见 [CVM 验证记录](../../docs/operations/CVM_BACKEND_20261103.md)。真实数据未导入；厂商密钥仅在服务端私有配置，不在本目录。

实时升级见 [实时同步与通知](../../docs/operations/CVM_REALTIME_20261103.md)：现有库按台账执行增量迁移并先私有备份；WSS 使用独立 PG LISTEN 连接，验证 token / 当前成员 / 宿舍后只发送变更提示。`susu-cvm-push.service` 取代 CVM 每分钟通知 timer，事件唤醒 + 15 秒恢复检查，旧 CloudBase 单元不改。当前已配置独立推送应用，发送为 `enabled=true / mode=production`；华为实体锁屏送达仍待验收。

## 组成和权限

- Ubuntu 原生 PostgreSQL 18 + Node 22.22.1，API 连接池上限 4；App 本机开发继续使用 Node 24.18 / pnpm 11.5.1。
- API 仅监听 `127.0.0.1:8787`；PostgreSQL 仅 Unix socket，没有数据库 TCP 端口。手机测试另用 nginx 的 `https://192.0.2.10:443` 反代，不开放 8787。专用 CA 仅由独立测试包对该 IP 信任，普通浏览器不会自动信任。
- 原生随机 256 位 bearer token，数据库只保存 SHA-256；有效期 30 天，可在过期前续期，退出会吊销。安装 ID、成员 ID、昵称均不能充当凭证。过期清理解除身份绑定，保留成员及业务数据。
- `susu_api` / `susu_worker` 使用独立 OS 用户和 PostgreSQL peer 认证，无数据库口令；均为 NOINHERIT、非 owner、非 superuser、无 BYPASSRLS。API 只能切到 anon，后台只能切到 service_role。
- API 从私有会话表验证凭证后，在**同一个事务/连接**中设置服务端 claims 和 `SET LOCAL ROLE anon`，再执行固定白名单 RPC；不提供任意 SQL、表 REST、调用者自报 sub 或管理员接口。数据库继续执行宿舍隔离及实际身份校验。
- 从已提交的七个不可变业务迁移组装新库，只将环境标识替换为 `susu-cvm-test`。认证迁移独立放在 `auth.sql`；旧 CloudBase 和 Supabase SQL 未改写。
- `src/api/cvmHttpCore.ts` 负责独立认证，复用 Provider 的业务映射；它不兼容 CloudBase 登录协议。新包不同包名，旧包、凭证、数据和更新清单保留。

事务角色隔离遵循 [PostgreSQL SET ROLE 文档](https://www.postgresql.org/docs/current/sql-set-role.html)；HTTP 设置请求/头部超时、连接数与请求体上限，参见 [Node HTTP 文档](https://nodejs.org/api/http.html)。

## 构建与首次部署

在项目根目录：

```sh
pnpm install --frozen-lockfile
pnpm --dir backend/cvm install --ignore-workspace --frozen-lockfile --ignore-scripts
node scripts/build-cvm.cjs
COPYFILE_DISABLE=1 tar --no-xattrs -czf dist/susu-cvm-test.tgz -C dist/cvm .
```

`dist/cvm` 包含完整 JS 依赖、独立锁文件、组装 SQL、systemd 单元及来源元数据。依赖全部为可移植 JS，无需在服务器安装 pnpm。构建复制真实依赖目录并拒绝重复包名或未经审核的 scoped 包，避免把 Mac 符号链接直接上传给 Linux。`--no-xattrs` 是 macOS tar 选项；Linux 打包省略该选项即可。

使用 [已固定主机公钥的 SSH 接入](../../docs/operations/CVM_ACCESS_20261103.md)上传包。在已安装 PostgreSQL 18 / Node 的专用试用 CVM，将包解到**新的** `/opt/susu-cvm/releases/<version>`，在该目录运行 `sudo sh install-test.sh`。不要覆盖旧 release 目录。安装脚本只对新建的 `susu_cvm_test` 初始化；已有库须匹配 schema 标记，否则拒绝执行。后续 schema 变更必须设计增量迁移，不能修改标记或重跑 bootstrap。

安装脚本保留前一个 release 的软链接，设置数据库资源参数并重启测试 PG，启用 API、事件驱动通知 daemon、每天北京时间 03:30 本地备份；旧每分钟通知 timer 停用。**不开放防火墙、不安装 Docker、不切换 APK、不读取原环境密钥。**

## 接口

所有 POST 均使用 `Content-Type: application/json`，请求体上限 64KiB；除建会话外均需 `Authorization: Bearer <token>`。

| 路由 | 参数 / 返回 |
| --- | --- |
| `GET /healthz` | 数据库可用时 `{ok:true}` |
| `POST /v1/session` | `{}` → `{token, expiresAt}`；每 IP 每小时最多 20 次 |
| `POST /v1/session/renew` | `{}` → `{expiresAt}` |
| `POST /v1/session/logout` | `{}`；解除成员绑定、吊销会话 |
| `POST /v1/rpc/<name>` | 与 `rpc.cjs` 白名单一致的具名业务参数；直接返回业务 JSON |

IP 总限流每分钟 300 次、凭证每分钟 120 次，限流表最多 2048 项。只在显式启用且对端为本机 127.0.0.1 时，信任由 nginx 强制覆盖的 `X-Susu-Client-IP`；不信任 `X-Forwarded-For`。nginx 另按实际 TCP 来源限流，每秒 5 次、突发 20 次。SQL 错误仅映射到安全代码，不返回数据库正文；PIN 不匹配由业务函数返回 `PIN_INVALID` / `PIN_LOCKED`，以提交失败计数。

通知 daemon 使用共享的租约/CID/重试状态机，但直接连接本机数据库，没有 CloudBase 管理 key。PG 提交信号唤醒派发，15 秒恢复检查处理重试与到期结算；单次唤醒最多八批、每批八条。发送关闭时仍结算超时投票并维护保留期。当前正式发送已开启，凭据位于 root-only `/etc/susu-cvm/push.env`；不读取或打印其值。本机数据库查询不会产生 CloudBase PG 活跃窗口消耗。

## 验证和备份

- `pnpm check`：包含网关白名单、事务回滚、HTTP 认证/限流/脱敏及共享通知回归。
- `tests/cvm.integration.sql`：仅在全新 `susu_cvm_ci` 运行，测试原生身份与角色；`dist/cvm/business-regression.sql` 仅在全新 `susu_cvm_regression` 运行，覆盖历史升级顺序、业务/通知及最新自主排班。**绝不能在业务库运行。** GitHub `cvm-backend.yml` 使用 PG18 自动检查，并用受限 API 角色执行 HTTP 验收。
- 服务器：`node /opt/susu-cvm/current/verify.cjs`，35 请求合成验收；`load.cjs` 为 8 客户端 / 160 同步的有界验收，可能触发限流，不用于生产。`runtime-role-check.cjs` 必须以 OS 用户 susu_api 运行。
- `restart-check.cjs before` 创建私有临时凭证；重启 PG 和 API 后执行 `after` 验证原会话恢复并删除临时文件。仅是服务重启，不能等同于已验证整机重启。
- `backup-test.sh` 以 postgres 执行，写入 `/var/backups/susu-cvm/`（0700），dump / 摘要为 0600，原子落盘，本地保留 7 天。自动备份仍在同一台机器；下载到本机的私有副本须另行保存，不能提交 Git。
- 11 月 4 日发布后只读检查及私有备份副本见 [检查记录](../../docs/operations/CVM_POST_RELEASE_20261104.md)。备份的 SHA / `pg_restore --list` 检查仅验证传输完整性和目录可读，不替代完整还原演练。
- 还原到单独新建 `susu_cvm_restore_test`：预先建立原运行角色，用 `pg_restore --exit-on-error` 保留 owner、GRANT 和策略。先暂停维护 timer，避免对比期间源数据变化，再以 postgres 运行 `restore-check.cjs`；它对比全部表数据、表权限、函数权限、RLS 开关和策略，不打印记录。完成后恢复 timer。
- pg_dump 不替代角色/系统配置备份；恢复到另一台主机还须重建 OS/PG 角色、peer 认证、数据库 CONNECT/TEMP 权限和 systemd 配置。异机还原仍待演练。

## 回滚

只有服务代码变化、schema 标记仍为 `cvm-test-1` 时，才可将 `/opt/susu-cvm/current` 指向已知兼容的旧 release 并重启 API / daemon；保留新增 schema，不逆向删除数据。需要临时停止发送时用管理员 `set_push_delivery_enabled(false)`，保留业务消息；需要停止服务时明确停 API / daemon / 备份 timer 及测试 nginx，无需动 CloudBase。不要将软链接回滚当作数据库迁移回滚；不要删除数据库或清空客户端数据。真实数据与 Auth 关联迁移另行办理；用户已要求 CVM 包独立安装，不覆盖 CloudBase App。
