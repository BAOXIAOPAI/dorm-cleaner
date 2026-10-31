# Android 体验包构建

当前路线使用 GitHub Actions 上的 Android SDK 原生构建，无需 EAS 登录。CI 只生成未签名 APK；私有体验签名留在本机，下载构建产物后签署，再把可安装 APK 提供给用户。

## 0.3.4：消息与诊断日志已发布

源码版本为 0.3.4 / versionCode 7，消息中心、主动诊断上传及推送设备生命周期已接入；SDK 编译类路径、厂商 Activity 点击恢复及华为最小公开配置均已接入。`356331c` 将 Expo 原有 AGP 8.6.0 版本显式声明，解决 AGCP 无法识别间接版本的问题。[检查流水线](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41080027260)和[原生构建](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41080027208)均通过。

最终提交 `b26071a` 和版本标签 `v0.3.4-preview.1` 已推送；[检查 41088987402](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41088987402)与[原生构建 41088987774](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/41088987774)通过。最终 APK 已使用原证书签署，版本 0.3.4 / code 7、包名、v2/v3 签名、云端公开参数、华为资源与接收器、字体、ABI 和 ZIP CRC 均通过本机检查。大小 64,846,519 字节，SHA-256 为 `9d73b708b0407f4a0806002b1412e68acb21194616982291aba55970d3f54609`。

首次签名产物未通过中央目录检查，没有分发；重新运行既有签署脚本后，独立签名、ZIP CRC、版本及摘要核验通过。原因未确认，不归因为特定 JDK 缺陷。最终公开远端 APK 的 SHA-256 与上述本机值一致。

[固定下载页](https://susu-android-download.qyy197.chatgpt.site/)及[公开发行页](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.4-preview.1)已上线；下载站版本 3、源码 `6587a02e93c8b0464610b01e6f43e72970da5796`。线上清单通过应用解析函数检查：旧 code 6 可升级，当前 code 7 不重复提示。私有 Release 保留源码标签、校验值、来源及指南，链接同一公开 APK；0.3.3 继续保留回滚。

真实 Supabase 已部署消息、诊断、定时结算与一次性鉴权，`push-dispatch` v2 的 CID 凭据预检通过；这不等于手机推送验收。派发仍关闭、模式为空，华为客户端最小公开配置已准备，极光华为凭据已保存、通道已启用并刷新核对，荣耀 / vivo 企业资质当前不具备。构建完成后仍需实体手机的厂商 Token、权限、锁屏、进程退出、通知点击及覆盖升级验收，见[实施记录](RELEASE_AND_NOTIFICATION_PROGRESS.md)。

## 0.3.3：固定下载与版本检查

[固定下载页](https://susu-android-download.qyy197.chatgpt.site)提供最新安装包、更新说明、安装指南和分享二维码。公开 APK 单独保存在 [susu-downloads](https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.3-preview.1)，不需要私有源码仓库权限；[原私有 Release](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.3-preview.1)继续保留回滚资料。

版本 0.3.3 / versionCode 6，包名和原签名不变，可覆盖原体验包。源提交 `5c0d5bea81e08413a708d407fcf5b17d7c19d499`，[原生构建 40903560278](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560278)与[业务 / 数据库检查 40903560322](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40903560322)通过。

APK SHA-256：`9b725ae6158f8c4afe3adef638d85bd7bb9e55f1e600b3ecbc0a049289952c62`。已验证原固定签名、构建来源和 ZIP 完整性；真机安装与原生检查更新仍需体验反馈。当前没有 OTA 或已验收的可靠后台推送。2026-10-30 通知及诊断后端已部署，0.3.4 / versionCode 7 客户端候选构建进行中；实际派发仍关闭，公开下载站仍为 0.3.3，见[实施记录](RELEASE_AND_NOTIFICATION_PROGRESS.md)。

## 0.3.2 苏宿：下载与安装

当前版本：[v0.3.2-preview.1](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.2-preview.1)。下载 `hezhu-0.3.2-preview.apk`，安装后名称为“苏宿”。使用原体验签名和包名，versionCode 5，可覆盖升级。

原生源提交 `66b459b7ba083dbe65ea91a372b02955c3f5fee0`，[构建 40863280727](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40863280727) 通过。已检查 Android 资源中的“苏宿”名称、包内两份衬线字体的品牌字形、原签名指纹一致，以及云端公开配置和资源完整性。真机安装和系统显示仍待反馈。

SHA-256：`5042a409f6de7cd15506b7c95f981fca386d6fa1ec874b8844bc16e1ede46cf7`。操作见 [用户指南](USER_GUIDE.md)。

## 历史版本 0.3.1

历史体验版本：[v0.3.1-preview.1](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.1-preview.1)。下载 `hezhu-0.3.1-preview.apk`，使用与 0.3.0 相同的私有体验签名，versionCode 提高为 4，可覆盖升级。新寝室默认空任务，首页使用紧凑任务列表，主要操作保留在首屏。

原生源提交 `86d317d52b491fbb615960d64a7961a07defc662`，[构建 40857184107](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40857184107) 通过。已验证 v2/v3 签名、原签名指纹一致、内置云端公开配置、三份字体、arm64/arm32 运行库和 CRC；真机安装与系统交互仍待反馈。

SHA-256：`d39740c988efd2a2b817dcde5c92a76f83545cf4449bc7caa90e558de93bcabf`。详细操作见 [用户指南](USER_GUIDE.md)。

## 历史版本 0.3.0

已签署版本：[v0.3.0-preview.1](https://github.com/BAOXIAOPAI/dorm-cleaner/releases/tag/v0.3.0-preview.1)。下载 `hezhu-0.3.0-preview.apk` 后传到 Android 手机安装，启动时不需要 Metro。首次进入创建自己的宿舍、记住邀请码/昵称/PIN，再让室友加入；云端协作需要联网。私有 GitHub 附件需要仓库访问权限，本机副本在 `dist/android-preview/`。

原生构建：[40826862920](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/40826862920)，源提交 `08992f2bd1e3fc0fe295aa83623221fad6f380cf`。本机已验证 APK v2/v3 签名、CRC、内置云端公开配置和字体/运行库；真机安装与系统交互仍待验收。附件的 `.build.json` 保留完整构建与签名来源。

## 范围

- `DORM_ANDROID_PREVIEW=1` 由 `app.config.js` 选择独立包名 `com.dorm.cleaner.preview` 和“苏宿”。正常构建继续使用原正式包名。
- APK 是 release 构建，内含 JS/字体/资源，签署后无需 Metro 开发服务器。`pnpm export:android` 仅导出 JS/资源，不能替代 APK 构建。
- 这是内部体验包；打包成功不等于真机安装与多人云端协作已经验收。
- CI 不生成、上传或打印私有签名密钥，不使用 Expo 模板附带的公知 debug 签名发行体验包。本机首次签署会创建固定私有体验签名，后续复用。

## 已核实的工具链

当前锁文件安装 Expo 52.0.49 / React Native 0.76.7。官方 SDK 52 模板的工具链为 Gradle 8.10.2、AGP 8.6.0、Java 17、compile SDK 35、build-tools 35.0.0、target SDK 34、min SDK 24、NDK 26.1.10909125、Kotlin 1.9.25。

Workflow 通过固定模板的官方 npm tarball 与 sha512 校验，再离线 prebuild。固定 `ubuntu-24.04`、Node 24.18.0、pnpm 11.5.1 和模板 `expo-template-bare-minimum@52.0.79`，避免 `ubuntu-latest` 或最新 Expo 模板在未来变化。GitHub runner 已预装 Android SDK 和许可；安装匹配的 NDK/CMake，不自动执行 `yes | sdkmanager --licenses`，也不注册新账号或接受新账户协议。

Expo 52 的可选 DOM WebView peer 可能被 pnpm 解析到面向新 SDK 的原生版本。本应用未使用该模块，`package.json` 的 Expo autolinking 明确排除 `@expo/dom-webview`，回归检查实际解析的原生模块保持在 SDK 52 家族。

同一工具链在 pnpm 符号链接下可能漏读 Expo 自带 React Native 配置，错误地生成旧 `expo.core.ExpoModulesPackage` 导入。项目 `react-native.config.js` 显式使用实际存在的 `expo.modules.ExpoModulesPackage`；回归调用真正的 React Native autolinking 并与安装包内 Kotlin 类所在包名比较。

## GitHub 配置与触发

仓库 Actions Variable 配置公开 URL，Actions Secret 配置同样公开的 publishable key（仅用于自动遮蔽构建日志，不改变其客户端公开属性）：

```text
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
```

只允许客户端公开 URL 与 publishable/anon key。不要填写 service-role、私有数据库连接、PIN 或私有签名。缺少配置会直接失败，避免出一个意外落入本机模式的“云端体验包”。这些公开变量会进入客户端包，不能作为秘密。

`.github/workflows/android-preview.yml` 在 `codex/native-design` 分支 push 时运行，也声明 `workflow_dispatch`。GitHub 要求手动触发的 workflow 首先存在于默认分支；保持 main 不动时，首次采用分支 push 触发。并发构建只保留同一 ref 的最新一轮。SDK manager 从预装 SDK 的实际路径调用，不依赖 runner 的 PATH。

CI 执行 frozen install → 类型/业务回归 → Expo prebuild（不重新安装依赖）→ 只移除生成 Gradle release 块的默认 debug 签名 → assembleRelease → 收集产物。`scripts/prepare-android-preview.cjs` 检查包名和签名结构；未知模板结构时失败，不宽泛替换 Gradle 配置。

## 构建产物与本机签名

从 0.3.5 源码准备版开始，Actions artifact 名为 `susu-android-unsigned-<version>-<commit>`，保存 14 天，包含：

- `susu-android-unsigned-<version>-<commit>.apk`：尚不能安装的原生构建结果。
- `apksigner.jar`：runner 预装 Android SDK Build Tools 35.0.0 的官方签名工具。
- `SHA256SUMS`：APK 和工具的 SHA-256。
- `BUILD_README.md`：包名、版本、提交、签名界限与验收说明。

下载到独立目录后，使用仓库脚本校验 SHA-256、固定签名和证书指纹：

```sh
node scripts/sign-android-preview.cjs /absolute/path/to/downloaded-artifact
```

签署产物位于 `dist/android-preview/susu-<version>-preview.apk`，附有 `.sha256`、`.build.json` 和 `SIGNATURE.txt`。脚本要求输入目录只有一个 APK，文件名必须与构建说明中的版本及提交一致；输出名采用产物版本，来源 sidecar 保存完整提交、versionCode、源和签后 hash 与证书指纹，不受本机 checkout 版本影响。旧 `hezhu` 前缀的 unsigned artifact 仍可按原版本验证并签署为 `susu` 文件名；包名、私钥、证书和 `hezhu-preview` alias 保持不变。公开已发布的 0.3.4 附件仍保留原名，不覆盖或替换。

私有签名在项目下被 Git 忽略的 `.android-signing/`，目录权限 700、密钥和密码文件权限 600；不能提交或作为 Release 附件。应将整个目录另行安全备份；丢失签名后无法覆盖升级同包名的现有安装。

手动签署的等效命令为：

```sh
java -jar apksigner.jar sign --ks /absolute/path/to/preview.jks --out hezhu-preview.apk original-unsigned.apk
java -jar apksigner.jar verify --verbose --print-certs hezhu-preview.apk
```

密码应从受限文件、stdin 或专用环境变量读取，不直接放到命令参数/日志。keystore 及密码必须保持 Git 忽略并安全备份，不能每次重新生成；同包名覆盖升级依赖同一签名。签署后不要再改 APK。正式发行包应有独立且长期管理的生产签名和发行流程。

私有仓库的 Actions artifact 下载需要仓库访问权，仅供构建与签署流程使用。给手机体验的最终签署 APK 发布到公开发行仓库；私有 Release 保留源码标签、校验值、来源及指南并链接该 APK。室友无需私有仓库权限，不要把未签署 artifact 页面当作公开安装入口。

## 代码回滚与手机覆盖升级

Git 标签保存代码，Release 保存对应安装包；本地数据、云端数据库和私有签名不在 Git 版本中。回滚前需分别考虑使用中的数据，不能重新执行新库初始化 SQL。

Android 通常拒绝用更低的 `versionCode` 覆盖已有安装。需要保留手机数据回退行为时，应从旧标签恢复代码，使用同一私有体验签名，将 `versionCode` 提高到已安装版本以上后重新构建。不要把“下载旧 APK”当作一定能保数据覆盖安装的回滚方式。卸载后重装会清除本机数据；云端记录仍在，但需要原邀请码、昵称和 PIN 重新登录。[Android 版本规则](https://developer.android.com/studio/publish/versioning)

## 官方依据

- [Expo SDK 52 Android 模板工具链](https://github.com/expo/expo/blob/sdk-52/templates/expo-template-bare-minimum/android/build.gradle)
- [Expo SDK 52 默认签名配置](https://github.com/expo/expo/blob/sdk-52/templates/expo-template-bare-minimum/android/app/build.gradle)
- [Expo APK 构建格式](https://docs.expo.dev/build-reference/apk/)
- [Expo 公开环境变量](https://docs.expo.dev/guides/environment-variables/)
- [GitHub Ubuntu 24.04 runner](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
- [GitHub 手动运行 workflow 的默认分支要求](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [Android apksigner](https://developer.android.com/tools/apksigner)
