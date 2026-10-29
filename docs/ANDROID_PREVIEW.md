# Android 体验包构建

当前路线使用 GitHub Actions 上的 Android SDK 原生构建，无需 EAS 登录。CI 只生成未签名 APK；私有体验签名留在本机，下载构建产物后签署，再把可安装 APK 提供给用户。

## 范围

- `DORM_ANDROID_PREVIEW=1` 由 `app.config.js` 选择独立包名 `com.dorm.cleaner.preview` 和“合住体验版”。正常构建继续使用原正式包名。
- APK 是 release 构建，内含 JS/字体/资源，签署后无需 Metro 开发服务器。`pnpm export:android` 仅导出 JS/资源，不能替代 APK 构建。
- 这是内部体验包；打包成功不等于真机安装与多人云端协作已经验收。
- 不生成、上传或打印私有签名密钥，不使用 Expo 模板附带的公知 debug 签名发行体验包。

## 已核实的工具链

当前锁文件安装 Expo 52.0.49 / React Native 0.76.7。官方 SDK 52 模板的工具链为 Gradle 8.10.2、AGP 8.6.0、Java 17、compile SDK 35、build-tools 35.0.0、target SDK 34、min SDK 24、NDK 26.1.10909125、Kotlin 1.9.25。

Workflow 通过固定模板的官方 npm tarball 与 sha512 校验，再离线 prebuild。固定 `ubuntu-24.04`、Node 24.18.0、pnpm 11.5.1 和模板 `expo-template-bare-minimum@52.0.79`，避免 `ubuntu-latest` 或最新 Expo 模板在未来变化。GitHub runner 已预装 Android SDK 和许可；安装匹配的 NDK/CMake，不自动执行 `yes | sdkmanager --licenses`，也不注册新账号或接受新账户协议。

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

Actions artifact 名为 `hezhu-android-unsigned-<version>-<commit>`，保存 14 天，包含：

- `*-unsigned.apk`：尚不能安装的原生构建结果。
- `apksigner.jar`：runner 预装 Android SDK Build Tools 35.0.0 的官方签名工具。
- `SHA256SUMS`：APK 和工具的 SHA-256。
- `BUILD_README.md`：包名、版本、提交、签名界限与验收说明。

下载后先校验 SHA-256，再使用本机固定私有体验 keystore 签署：

```sh
java -jar apksigner.jar sign --ks /absolute/path/to/preview.jks --out hezhu-preview.apk original-unsigned.apk
java -jar apksigner.jar verify --verbose --print-certs hezhu-preview.apk
```

密码应从受限文件、stdin 或专用环境变量读取，不直接放到命令参数/日志。keystore 及密码必须保持 Git 忽略并安全备份，不能每次重新生成；同包名覆盖升级依赖同一签名。签署后不要再改 APK。正式发行包应有独立且长期管理的生产签名和发行流程。

私有仓库的 Actions artifact 下载需要仓库访问权；给手机体验的最终签署 APK应另行作为已授权的私有 GitHub Release 附件备份，或提供本地文件。不要把 artifact 页面当作公开直链。

## 官方依据

- [Expo SDK 52 Android 模板工具链](https://github.com/expo/expo/blob/sdk-52/templates/expo-template-bare-minimum/android/build.gradle)
- [Expo SDK 52 默认签名配置](https://github.com/expo/expo/blob/sdk-52/templates/expo-template-bare-minimum/android/app/build.gradle)
- [Expo APK 构建格式](https://docs.expo.dev/build-reference/apk/)
- [Expo 公开环境变量](https://docs.expo.dev/guides/environment-variables/)
- [GitHub Ubuntu 24.04 runner](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
- [GitHub 手动运行 workflow 的默认分支要求](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
- [Android apksigner](https://developer.android.com/tools/apksigner)
