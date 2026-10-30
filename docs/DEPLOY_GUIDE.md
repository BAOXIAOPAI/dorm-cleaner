# 运行、体验与 APK 构建

本项目使用 Expo SDK 52。先用浏览器验证业务流程，再测试 Android 原生通知与安装包。

## 浏览器与手机网页

```bash
pnpm install --frozen-lockfile
pnpm web --host lan --port 8081
```

电脑访问终端显示的 Web 地址；手机连接同一 Wi-Fi，访问 `http://电脑局域网IP:8081`。开发服务需要保持运行。浏览器只用于体验页面与业务流程，不能代替 Android 通知、权限和后台行为的真机测试。

本机数据保存于当前来源的浏览器存储。例如 `localhost:8081` 和 `192.168.1.10:8081` 是两套独立数据；切换地址不代表数据丢失。更换设备、浏览器、清除站点数据或卸载应用也不会保留本机数据。多人跨设备协作需要云端模式。

## 本机演示流程

首次进入后点击 **“体验602演示寝室”**。预置宿舍为 **602 神仙居**，邀请码 **60201**。四位成员 PIN 都为 **1234**：老王 (舍长)、小李、阿强、大明。仅该预置宿舍提供顶部身份切换，供单机模拟室友操作。

1. 切换为阿强，针对厕所任务发起投票。
2. 切换为大明，查看投票并赞成。四人宿舍需两票；舍长赞成可直接通过。
3. 切换为小李，确认完成打扫，检查任务恢复洁净、下一位变为阿强。
4. 查看打扫历史，刷新网页或重启应用，确认操作结果仍在。
5. 尝试创建自己的宿舍，再退出并用生成的邀请码、原昵称和原 PIN 登录。

本机模式用于体验，所有数据只在本机，预置成员的快捷切换也不能代替云端权限测试。

## Android 开发预览

```bash
pnpm start --host lan
```

项目锁定 SDK 52，手机端 Expo Go 必须支持该 SDK；当前应用商店版本可能不支持旧 SDK。请从 [Expo Go 官方下载页](https://expo.dev/go) 选择 Android 与 SDK 52，或使用下面的独立 APK 构建流程。不要在反馈测试中临时升级整个 Expo SDK。

电脑和手机在同一局域网时，用兼容的 Expo Go 扫描终端二维码。Android 首次运行需同意通知权限；通知是否显示还受系统通知渠道设置影响。

## 接入 Supabase 云端

1. 创建 Supabase 项目，在 Authentication 设置中开启 **Anonymous Sign-ins**。
2. 阅读 [DATABASE.md](DATABASE.md)，在**新数据库**中执行 [DATABASE.sql](DATABASE.sql)。旧版数据库包含不同身份和 PIN 结构，应先导出备份并按数据库说明迁移，不能直接覆盖。
3. 复制根目录 `.env.example` 为 `.env.local`，填写 `EXPO_PUBLIC_SUPABASE_URL` 与 `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。使用客户端 Publishable key；禁止放入 `service_role`、Secret key 或数据库密码。
4. 重启开发服务或重新构建。舍长创建宿舍后，把生成的邀请码给室友；室友各自在设备上用自己的昵称与 PIN 加入。
5. 先用两个设备验证投票同步与角色权限，再给整个宿舍使用。

服务端负责校验 PIN 和身份、限定宿舍数据、判定投票及推进排班。匿名身份的会话保存在当前设备；重新安装后需要凭原宿舍邀请码、昵称与 PIN 恢复成员。新设备登录同一成员会重新绑定身份，旧设备失去该成员权限。PIN 连续错误五次锁定十五分钟；请自行保存 PIN，当前没有手机号找回流程。

保持私有凭据 schema `dorm_private` 不在 API 的 Exposed schemas 中。先小范围体验再公开分发；匿名注册防滥用与客户端 CAPTCHA 流程需要在公开上线前补齐。

## 可安装 APK

当前体验包采用 GitHub Actions 原生构建，在本机使用固定私有体验签名签署，无需 Expo 账号。包名为 `com.dorm.cleaner.preview`，显示名“苏宿”，内含 JS 和资源。构建、来源校验、签名保存与保数据回滚步骤见 [ANDROID_PREVIEW.md](ANDROID_PREVIEW.md)。最终签署 APK 经校验后发布到 [公开发行仓库](https://github.com/BAOXIAOPAI/susu-downloads/releases)，室友从[固定下载页](https://susu-android-download.qyy197.chatgpt.site/)下载，无需私有源码权限。私有 Release 保存源码标签、校验值、构建来源和指南，链接同一公开 APK。

### EAS 备用构建路线（尚未在本工作区验收）

仓库的 `eas.json` 已包含 `preview` 配置：内部测试分发、APK 格式。按照 [Expo 内部分发文档](https://docs.expo.dev/build/internal-distribution/)，APK 可供 Android 设备直接安装。

首次构建需要登录 Expo 并关联项目：

```bash
pnpm dlx eas-cli login
pnpm dlx eas-cli init
pnpm dlx eas-cli build --platform android --profile preview
```

按终端提示选择自己的 Expo 项目与 Android 签名凭据。构建完成后，从 Expo 给出的地址下载 APK 并安装。EAS 的账号权限、排队与额度由 Expo 账号决定。

现有 EAS 配置未设置 `DORM_ANDROID_PREVIEW=1`，默认使用原包名 `com.dorm.cleaner`。EAS 管理的签名也与本机体验签名独立，不能把该路线的 APK 当作 GitHub 体验包的直接覆盖升级。

`production` 配置生成面向商店的 AAB，不能直接当成 APK 安装。

本地编译则需要 Android SDK、构建工具和匹配的 JDK，例如先运行 `pnpm exec expo run:android` 生成原生工程并构建开发包。当前工作区未包含原生 Android 工程，单独执行 `pnpm export:android` 仅导出 JS/资源，不会生成 APK。

## 通知能力

本轮 Android 通知流程是：应用收到待打扫状态 → 安排本地通知。需要通知权限，显示方式由 Android 系统决定。关闭或杀掉应用后，客户端不再可靠接收实时数据；当前没有服务端推送、推送 Token 注册或后台常驻服务。

因此本轮重点验证应用内流程和应用运行时的通知。群 Webhook、可靠后台催办与拍照存证属于后续工作。

## 检查与回滚

```bash
pnpm check
pnpm export:web
pnpm export:android
```

GitHub Actions 在 push、pull request 和手动触发时执行同样的检查，并保存 Web 导出产物。CI 导出的 Android JS 包不能替代真机或 APK 验证。

稳定版本应提交到 Git 并创建明确标签；需要回滚时，在独立分支检出相应标签，再运行冻结依赖安装和上述检查。避免直接硬重置有未提交修改的工作区。Git 标签仅恢复代码，不会回滚已经写入的本机或云端数据；数据库变更前需要独立备份。
