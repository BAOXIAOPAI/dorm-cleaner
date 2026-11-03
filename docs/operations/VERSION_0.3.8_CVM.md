# 苏宿 CVM 0.3.8 / build 2

2026-11-03：完成前台实时同步与服务端后台通知。覆盖原“苏宿 CVM 测试”0.3.7，保留原会话与记录；旧 CloudBase 包、数据、推送应用、默认下载清单和历史 APK 保留。

## 安装与使用

- [独立 CVM 下载页](https://baoxiaopai.github.io/susu-downloads/cvm/)
- [公开 Release](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.8-cvm.1)
- [APK](https://github.com/BAOXIAOPAI/susu-downloads/releases/download/v0.3.8-cvm.1/susu-0.3.8-cvm-test.apk)
- 直接安装到已有 CVM App，无需卸载。阅读用途说明并允许系统通知，或在顶部“消息”开启，等待“设备已登记”。关闭会注销设备。

## 来源与验证

- 包名 `com.dorm.cleaner.cvmtest`，Android 7.0+，arm64-v8a / armeabi-v7a / x86_64。
- APK 来源 `1bead403e143c85becacc058008a7d7bc16f641a`，源码标签 `v0.3.8-cvm.1`。构建 [41632785742](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41632785742)。
- 固定证书 SHA-256 `EXAMPLE_SIGNING_FINGERPRINT`，v2/ZIP 验证通过。CI APK 重签后 Manifest、resources、JS bundle、公开 CA 逐字节一致。
- 最终 APK SHA-256 `8d7c425a3c952136c49c8accd37adcfc9a1b481a581512f8cfe80d6451a5718e`，66,186,175 字节。本机忽略目录 `dist/cvm-phone-release-0.3.8` 保存包、摘要、来源及签名报告。
- 公开 Release 已发布；匿名 APK HEAD 返回 200、Content-Length 正确，GitHub 服务端资产 digest 与最终包一致。独立更新清单经过 App 实际解析器验证，code 1 可升级、code 2 不重复提示。下载页经浏览器实际检查与截图确认。
- 下载站提交 `2f65617e6ce6120aa67a375e6c178aee06f977d9`，只新增 `docs/cvm/` 三个文件。线上旧根清单与 CloudBase 清单分别与旧提交逐字节一致，GitHub 默认 latest 仍为 `v0.3.7-cloudbase.1`。
- 类型检查、168 项回归、Web / Android JS 导出通过；同提交 App / PG18 CI 通过。
- [Android 31 原生验收 41657548962](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41657548962) 通过覆盖升级保留会话、两次远端加入实时刷新、排班/投票/完成/记录、后台远程通知、点击进入对应投票、关闭注销。旧 CloudBase code 4 保持安装。私有 CI artifact 含 RESULT.json 和仅合成宿舍的截图。
- 本机截图目录 `dist/cvm-apk/native-41657548962`：`background-remote-notification.png` / `push-opened-poll.png` / `upgraded-with-session-preserved.png` / `push-disabled-and-unregistered.png`。没有将实际用户数据或密钥发到公开发行仓库。

## 服务端与回滚

服务目录 `/opt/susu-cvm/releases/cvm-push-e9130b9`，旧 `cvm-realtime-13adb51` 和 `cvm-phone-e05497c` 保留。增量迁移有台账，未重建用户数据库。升级前备份已在隔离库恢复，启用正式发送前再次备份成功。配置为 `enabled=true / mode=production / testRegistrationIds=0`；历史 held 过期、不补发。API、daemon、每日备份 timer active。

代码回退保留新增 schema，不逆向删除用户数据。需要临时停止发送时使用管理员 `set_push_delivery_enabled(false)`；不要删除用户消息或设备记录。Android versionCode 不降级，不通过卸载回退。新旧 APK 与源码标签均保留。

## 实测范围

后台实际送达已在 Android 31 AOSP 模拟器验证。华为新应用、签名、极光通道和 WORK 分类已完成；实体华为手机锁屏送达仍待实测。荣耀/vivo 厂商通道未接通，后台接收受系统省电策略影响；系统强行停止后需重新打开，不承诺该状态下送达。

CVM 仍是一个月试用资源。HTTPS 叶证书约 （证书到期日见部署配置） 到期，尚无自动续签；不把短时验收写成长期无人维护承诺。详细实现及权限测试见 [实时升级记录](CVM_REALTIME_20261103.md)。
