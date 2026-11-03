# CVM 实时同步与通知升级

## 最终验收与发送状态（优先于下方历史记录）

0.3.8 / code 2 最终 APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，构建 [41632785742](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41632785742)。类型检查、168 项回归、Web/Android 导出和同提交 App/PG18 CI 均通过。

Android 31 AOSP 原生验收 [41657548962](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41657548962) 全部通过：旧 CVM code 1 覆盖升级至 code 2 保留会话；两次远端加入不刷新自动显示；完整排班、投票、完成与记录；后台实际收到远程系统通知，点击进入对应投票；关闭通知后设备注销，数据库 active=false。旧 CloudBase code 4 始终保持安装。先前失败发生在临时 CI 机器磁盘不足、App 未启动；清理 runner 不使用的 NDK/.NET 缓存后通过，未改最终 APK。

本轮只操作用户明确授权的新合成宿舍 `CVMPhone41657548962R1`。真实 SDK 登记后，管理员本机工具只允许该确切设备进入测试白名单；CI 没有 SSH 或管理员凭据。服务端确认该宿舍 outbox 有 sent/provider message ID，关闭后测试设备 inactive。实际密钥已存 root-only 配置并验证，本机临时秘密文件删除。

验收通过后再次私有备份，短暂停止 daemon，在事务内关闭发送、切 production、清空测试白名单、重新开启；历史 held 按函数规则过期，不补发。最终 **enabled=true / mode=production / testRegistrationIds=0**。API / push / 备份 timer active；短时可用内存约 1.38GB，Swap 2MB。旧 CloudBase 服务与调度不改。

最终 APK 沿用原 CVM 签名，v2/ZIP 通过；Manifest、resources、JS bundle、公开 CA 与已测 APK 逐字节相同。SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节。正确新华为 AppID 已确认在 APK 中。详情见 [0.3.8 发布记录](VERSION_0.3.8_CVM.md)。

实体华为手机锁屏与厂商离线送达尚未实测；荣耀/vivo 厂商通道受资质限制未接通。系统强行停止后需重新打开，不承诺该状态下送达。当前 IP HTTPS 叶证书约 （证书到期日见部署配置） 到期，无自动续签；CVM 为用户一个月试用资源。

## 以下为实施过程历史，待办和阻塞以以上最终记录为准

用户已反馈独立 CVM 包业务测试无异常，要求继续实时同步及通知。保持 `com.dorm.cleaner.cvmtest`，下一包 0.3.8 / code 2 使用原 CVM 签名覆盖 code 1；原 CloudBase 包、服务、推送应用和下载清单保留。

## 实现

- PostgreSQL 提交后发出宿舍变更指针，Node 专用 LISTEN 连接转成 WSS 提示。连接第一帧验证原生 token、当前成员绑定与宿舍，后续每个提示及心跳复查；没有把 token 放入 URL，也没有在 socket 广播任务、成员或消息正文。
- 客户端始终经原 RPC 授权获取最新快照，复用合并同步。后台断开 WSS，前台重连补同步，保留 60 秒兜底；身份切换和退出撤销原连接。
- 独立通知 daemon 监听提交后的 outbox 信号，租约、持久化 CID、重试、失效设备与接收人绑定检查沿用已测试的共享 worker。15 秒恢复检查处理漏掉的信号、重试与投票超时；不再等待原 CVM 每分钟 oneshot。旧 CloudBase 调度不改。
- 增量迁移 `20261103_realtime` 只增加函数、触发器和迁移台账。安装器在已有库先做私有 pg_dump，按台账跳过已执行迁移；不得在现有用户库重跑 bootstrap。回滚代码保留新增 schema，不能逆向删除用户数据。
- 新极光应用“苏宿 CVM”已经用户确认创建，包名 `com.dorm.cleaner.cvmtest`；只启用推送。公开配置在 `config/cvm-push.public.json`，旧极光配置不可复用。Master Secret、华为新 AppSecret 的传输另按明确指定的目的地确认，不提交 Git/APK。

## 已实测（截至本次提交）

- 本机类型检查及 167 项回归通过；Web / Android JS 资源导出通过（不等于 APK）。
- CVM 上全新可丢弃 `susu_cvm_ci` 初始化及增量迁移成功。原生身份 SQL：匿名客户端不能调用 realtime 授权助手；绑定身份允许，错误 token / 跨宿舍 / 过期 token 拒绝。
- 专用 PG 监听：提交前不可见、回滚不通知、同事务同宿舍事件合并；仅终止回归监听连接后，成功自动重新 LISTEN。
- 真实 `susu_api` 系统账号 + peer 登录 + 独立 8788 端口：35 请求业务验收全部通过，P95 88ms / 最大 129ms。
- 同一测试服务的真实 WebSocket：同宿舍收到变更、跨宿舍订阅拒绝、PIN 换绑与退出后旧连接关闭，socket 只有 type 字段；本轮操作到提示 15ms。该数字是 CVM 本机回环测试，不能当成公网/手机延迟承诺。

## 尚待完成

原生 Android 双远端操作自动刷新、0.3.8 固定签名打包与发布，以及独立新应用的华为配置和服务端推送凭据验证。发送当前仍关闭；未验收手机锁屏送达，不能标记为通知最终交付。

## 服务端实际部署及当前阻塞

**后续用户已确认全部指定凭据步骤及新增独立验收宿舍，原审批阻塞已解除。** 还确认了华为分类申请须知。新 AppID `100000001`、项目 `100000000000000000`、包名 `com.dorm.cleaner.cvmtest`、原 CVM 公钥指纹已保存；极光华为通道启用，`WORK` 工作事项提醒于北京时间 19:48 提交后已审核通过。公开字段配置位于 `config/huawei-cvm.public.json`，官方无密钥文件下载未返回产物，采用此前 AGCP/HMS 验证过的最小公开配置格式。

新服务端目录 `/opt/susu-cvm/releases/cvm-push-e9130b9`，迁移台账跳过已执行项，再次私有备份，旧目录保留。新极光 Master Secret 已经 SSH stdin 传入 root-only 安装工具，0600 保存并通过 JPush CID 无发送验证，daemon 重启；本机临时文件已删除。未将实际密钥写入 Git、APK 或构建日志。

公网完整 HTTPS/WSS 验收已在本轮独立合成宿舍通过：同宿舍提示、跨宿舍拒绝、PIN 重新绑定和退出撤销；本轮从操作到提示 77ms。拟进行 Android 31 覆盖升级、双远端加入自动刷新、后台实际接收、点击进入指定投票及关闭注销验收。仅真实 SDK 登记后，管理员工具才允许该确切 CI 宿舍的设备进入测试白名单，CI 中没有 SSH / 管理员凭据。尚未开启正式发送或发布最终 APK。

- 部署目录 `/opt/susu-cvm/releases/cvm-realtime-13adb51`，旧 `/opt/susu-cvm/releases/cvm-phone-e05497c` 保留。库的增量台账为 `20261103_realtime`，未重建用户库。
- 升级前私有备份 `/var/backups/susu-cvm/pre-realtime-20261103T100106Z.dump`，已完整还原到指定可丢弃 `susu_cvm_restore_test`，还原库撤销 PUBLIC CONNECT；含 19 个宿舍 / 27 个成员。
- API、push daemon、每日备份 timer 为 active，原 CVM 每分钟 timer 已停，CloudBase 调度未改。短时 API / push 内存各约 18MB，可用内存约 1.38GB，Swap 0。
- [App 检查 41615627620](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41615627620)及 [PG18 41615627636](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41615627636)全部通过。公网 WSS 严格校验证书、Upgrade 与无效 token 拒绝通过，此只读检查不创建会话或记录。
- 安装过程健康探测先于进程 ready，命令首次 exit 7；实际服务正常。`0747298` 增加有限就绪重试，待后续 release 使用，未把此误报描述成服务宕机。
- 自动审批拒绝公网写入验收，理由是现有 `susu_cvm_test` 已有真实 beta 数据，要求针对新增合成宿舍的明确授权。已向用户说明并提出确认；未经回复不运行写入测试或原生在线验收。APK 构建默认只打包，手动在线原生验收独立选择。
- 华为新 APP ID 创建表单已填在用户当前“苏宿”项目，未提交；用户待确认华为创建、华为新 AppSecret → 新极光通道、极光新 Master Secret → 自有 CVM `/etc/susu-cvm/push.env` 三个指定步骤。密钥不进 Git、日志或 APK。
- 客户端准备提交 `948a6fe` 已备份，原生只打包构建 [41617002067](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41617002067)；未获在线写入验收授权前不会运行其 native acceptance。后续华为新 AppID 配好后需重新构建最终候选，不能将目前未含华为配置的准备包当成最终通知版发布。
- `install-push.cjs` 是 root-only 私有配置工具：凭据只从 SSH stdin 输入，拒绝旧 AppKey、额外环境变量及 shell 表达式，原子创建 0600 文件且拒绝覆盖既有配置；先运行独立的无发送 provider preflight，通过后再重启 daemon。代码准备并通过 168 项回归，目前未使用真实密钥。

新旧 release 目录、备份路径、CI / APK 来源和实际送达结果将在完成后补记。荣耀 / vivo 既有资质限制仍需单独解决，不能用构建成功声称其离线厂商通道可用。
