# CVM 独立手机测试包

2026-11-03，已交付独立测试预发布。**用户要求独立测试，保留以前版本；不得用同包名升级覆盖。**

## 隔离边界

- 新 App 名称：`苏宿 CVM 测试`；包名 `com.dorm.cleaner.cvmtest`；版本 0.3.7 / code 1。
- 原 `苏宿云端体验` / `com.dorm.cleaner.cloudbaseverify` / 0.3.7 code 4 继续使用 CloudBase。原下载清单、APK、发布标签、签名及数据均不修改。
- 更早的 `com.dorm.cleaner.preview` 也保持原状。
- 新包使用 CVM 的 `susu_cvm_test`，与 CloudBase 不共享数据、认证、邀请码或推送登记；新建测试宿舍。客户端 token、成员记录、消息和诊断均使用独立范围，不在失败后回退旧后端。
- CVM 历史测试 release 保留，后端只调整本机可信反代的来源 IP，不重建数据库。原生推送在新包中明确关闭，无厂商密钥传输。

## HTTPS 测试入口

地址 `https://192.0.2.10`，nginx 转发至原回环 API；PostgreSQL 仍只有 Unix socket，8787 仍不开放公网。HTTPS 只提供健康检查与白名单业务入口，API 不返回 SQL/令牌/PIN 相关错误正文。

这是专用测试 CA，公开证书保存在 `config/cvm-test-ca.pem`；CA 和服务端私钥只存在 CVM 的 `/etc/susu-cvm/tls/`（0700，私钥 0600），不复制到本机或 Git。新 APK 通过 [Android 官方 Network Security Configuration](https://developer.android.com/privacy-and-security/security-config) 仅对该 IP 信任此 CA，其他地址继续使用系统 CA，明文流量关闭。无需用户向系统安装证书，也没有关闭 TLS 校验。普通浏览器不会自动信任该私有 CA，不能把健康检查地址当作公开网页下载入口。

证书初次签发于本日，叶子证书有效期 90 天；轮换需用原 CA 签发并核对 IP SAN。当前仅用于一个月试用，未配置生产长期续期/异机证书恢复。

## 已验证 / 待验证

- 已通过：公网 HTTPS 严格证书校验；同一客户端创建宿舍、任务、投票、完成、消息、全新客户端恢复和服务端/本机退出，旧后端请求为 0；163 项回归（含旧包隔离、TLS、存储错误保留、过期会话恢复、写请求不重放、可信反代限流）。
- 已通过：GitHub 原生构建；Android 31 同时安装原 CloudBase 0.3.7 / code 4 与独立 CVM 包；原生 HTTPS、创建宿舍、手选任务参与人、投票、完成、履约记录、强行停止后恢复身份和数据。最终本机签名 v2 校验通过，签名后已测试的 manifest、资源、证书与 JS payload 字节一致。
- 真机待用户测试：华为 / 荣耀 / iQOO，普通移动网络和 Wi-Fi，不开 VPN；本轮不承诺锁屏推送。

## 交付方式

使用现有 `BAOXIAOPAI/susu-downloads` 仓库新增独立测试 Release `v0.3.7-cvm-test.1`，**不得设为 latest，也不得替换旧附件或更新旧版清单**。安装链接：[独立 APK](https://github.com/BAOXIAOPAI/susu-downloads/releases/download/v0.3.7-cvm-test.1/susu-0.3.7-cvm-test.apk)。App 内的“版本与下载”在 CVM 包指向该测试 Release，不读取 CloudBase 的更新清单。

安装后应出现第二个图标，名称含 `CVM 测试`；原 App 无需卸载或清空数据。如系统显示要替换“苏宿云端体验”，应立即取消并核对所下载包名。

## 最终来源和核对

- 源码：`e05497c12c2a992e5e42787a9c424dbefa44b57f`；回滚标签 `v0.3.7-cvm-test.1`；构建 [41584179883](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41584179883) 的 APK 成功生成，后续 Google 镜像许可阶段失败，未接受该额外许可。之后复用同一个、经摘要核对的 APK 进行 AOSP 验收。
- 原生实测：[41588561267 全部成功](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41588561267)。初次原生测试已通过创建/任务/投票，但正常的“轮到你打扫了”提醒挡住状态；验收脚本补点“知道了”后完成全流程，未修改 APK 业务代码。
- 本机安装包：`dist/cvm-phone-release/susu-0.3.7-cvm-test.apk`，65,652,171 字节。SHA-256 `20fd26ddcf907fc08db2a6ffe9c42bb8bf1f945fb2fb77c7cca7bf9cd3ecfdc5`。
- 固定项目证书摘要 `EXAMPLE_SIGNING_FINGERPRINT`；本机使用原既有私钥签名，没有上传、轮换或打印私钥。公钥证书仅作用于 CVM 新包；原 CloudBase APK 的签名和字节保持原样。
- App / 旧数据库 / CVM PG18 CI 均通过。APK 真实业务覆盖使用原生 x86_64 模拟器；华为、荣耀、iQOO 真机和实际网络仍需用户体验确认，不能称已完成这些真机验收。
- 以后构建的整合流程也使用已跑通的专用 AOSP emulator runner，不再依赖手动启动脚本。旧 `latest.json`、`cloudbase/latest.json` 和 latest Release 均保留。
