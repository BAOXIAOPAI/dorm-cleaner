# Android 系统推送配置与验收

核对日期：2026-10-31。适用当前 Expo 52 / React Native 0.76；0.3.4 / versionCode 7 已公开发布，后台派发仍关闭。下列实际账号配置、供应商 API 验证和手机后台送达分别记录，不能互相代替。

## 本次实际配置

- 极光“苏宿”应用已创建，真实公开 AppKey 已进入本地及 GitHub 构建配置，MasterSecret 保存在 Supabase Vault。`push-dispatch` v2 ACTIVE，管理员预检实际返回 HTTP 200、`PROVIDER_CREDENTIALS_VALID`、`valid=true`；只调用 CID GET，没有派发推送。
- 服务端采用限时、一次性、绑定用途的 HMAC 调度，Vault 调度密钥已在服务器内轮换；pg_net 不携带长期调度密钥或厂商凭据。发送仍关闭、模式为空、当前登记设备数为 0。详见[调度说明](operations/PUSH_CRON.md)。
- 华为开发者实名、服务协议已完成；AGC 项目 `100000000000000000`、Android AppID `100000003` 已建立，包名为 `com.dorm.cleaner.preview`，固定体验签名 SHA-256 已配置，Push Kit 已启用，数据处理位置使用控制台默认中国。
- 华为“工作事项提醒”消息分类已用真实宿舍投票 / 当班用途、通用通知示例提交，当前为“审核中”；审核通过前默认每设备每日 2 条，不把申请提交视为额度或分类已经生效。
- 用户重新登录后，已将明确授权的华为 AppSecret 保存到极光，华为通道已启用；刷新正式设置页后仍显示“华为 已启用”，AppID `100000003`、标题“苏宿”和 Activity `com.dorm.cleaner.preview.MainActivity` 正确。未上传可选服务账号私钥，未开通付费运营策略。
- AGC 官方“不包含密钥”文件在当前浏览器下载失败，0.3.4 已采用 `config/huawei-push.public.json`：仅含控制台核实的真实公开 AppID、项目 ID、包名，以及官方配置格式中的中国区域和版本字段。这是手动整理的最小 Push 配置，不是官方导出文件；不编造开发者 ID 或填入任何服务端密钥，不再要求用户手动下载。
- 用户确认没有企业开发者资质。荣耀及 vivo（iQOO）当前不能完成相应厂商接入，不继续让用户用个人注册反复尝试企业入口；测试模式也不能解除资质限制。
- 原生编译类路径、Activity 通知点击及最小华为配置已进入 0.3.4。固定 Expo 52 模板的本机 prebuild 及最终原生构建 `41088987774` 均已通过；签署 APK 已静态核验并公开发布，包含 JPush / Huawei 原生组件和 AGCP 资源。尚未在手机验证厂商 Token、锁屏、进程退出及点击恢复，APK 构建成功不能替代送达验收。

## 账号与厂商通道

极光账号只是第一步。Huawei、HONOR 和 iQOO / vivo 的锁屏、进程退出通知依赖对应厂商通道。仅装入极光 SDK 或获取 Registration ID，不能证明退出 App 后通知可达。

| 手机 | 准备事项 | 当前外部条件 |
| --- | --- | --- |
| 华为 | 华为开发者实名认证；AGC 项目与 Android 应用；启用 Push；配置包名和固定签名 SHA-256；注入客户端公开配置；在极光配置华为服务凭据 | 个人开发者可接入、不要求上架；本次账号、应用、公开配置及极光通道已准备，剩余分类审核及真机 Token / 送达验收 |
| 荣耀 | 荣耀开发者资质、Android 应用、推送服务协议及推送参数；按平台要求申请消息自分类 | 极光列为企业开发者、不要求上架；荣耀个人应用管理目前仅限 Web。本次没有企业资质，尚无可交付的荣耀厂商通道 |
| iQOO / vivo | vivo 开发者资质、应用及推送参数；测试手机加入 vivo 测试设备，生产发送还需满足上架 / 分类要求 | 极光列为企业开发者且正式推送要求上架；本次没有企业资质。测试参数不能授予开发者资格或代替厂商测试设备配置 |

依据：[极光厂商参数申请指南](https://docs.jiguang.cn/jpush/client/Android/android_3rd_param)、[荣耀实名认证权益](https://developer.honor.com/cn/doc/guides/100619)、[荣耀消息分类标准](https://developer.honor.com/cn/docs/11002/guides/notification-class)。厂商规则会更新，以实际账号申请结果为准。

## 项目参数

- 现有体验包包名是 `com.dorm.cleaner.preview`。极光和厂商应用必须使用同一包名，华为等平台还需使用固定体验签名的 SHA-256；不可每次重建签名。
- 客户端公开构建参数：`EXPO_PUBLIC_JPUSH_APP_KEY`（真实的 24 位 AppKey）、可选 `EXPO_PUBLIC_JPUSH_CHANNEL`。没有 AppKey 时 SDK 不初始化，界面显示未配置，不伪造注册成功。
- 华为客户端配置：带真实极光 AppKey 的 Android 体验构建默认使用 `config/huawei-push.public.json`，正式包名不会自动套用体验包的华为应用。也可通过 `JPUSH_HUAWEI_AGCONNECT_FILE` 指向 AGC 官方勾选“不包含密钥”的配置文件。插件检查包名和 AppID，拒绝含非空 `client_secret`、`api_key`、`private_key` 或 `master_secret` 的配置，再复制到生成的 Android 工程。不能把服务账号私钥当成客户端文件。
- 荣耀客户端配置：`EXPO_PUBLIC_JPUSH_HONOR_APP_ID`。
- vivo 客户端配置：同时提供 `EXPO_PUBLIC_JPUSH_VIVO_APP_ID`、`EXPO_PUBLIC_JPUSH_VIVO_APP_KEY`。
- 极光 Master Secret、厂商 AppSecret / 服务账号私钥只进入服务端或极光控制台，不能放入 `EXPO_PUBLIC_*`、App、公开 Git 仓库或聊天记录。
- 后端发送器需要真实极光 AppKey / Master Secret、调度鉴权 secret 和明确的 test / production 模式。测试模式还需后端 Registration ID 白名单；vivo 的厂商测试设备是另一层配置。

插件固定 JPush Android 6.3.0、JCore 5.6.0（RN 包 3.3.0 / 2.3.8），厂商插件跟随 JPush 6.3.0，华为 AGC Gradle 插件 1.9.1.301。厂商配置只在真实参数存在时加入。依据：[厂商 SDK 集成指南](https://docs.jiguang.cn/jpush/client/Android/android_3rd_guide)。

已核对实际 Maven POM：`huawei:6.3.0` → `huawei_th_push:6.3.0` → `com.huawei.hms:push:6.13.0.301`，不再额外加入另一版 HMS Push，避免重复依赖。来源：[极光 Huawei POM](https://repo.maven.apache.org/maven2/cn/jiguang/sdk/plugin/huawei/6.3.0/huawei-6.3.0.pom)、[转接包 POM](https://repo.maven.apache.org/maven2/cn/jiguang/sdk/plugin/huawei_th_push/6.3.0/huawei_th_push-6.3.0.pom)。

App 自己的原生接收器使用 JPush SDK 类型，因此 app 模块还显式声明同版 `cn.jiguang.sdk:jpush:6.3.0`。RN 桥内部的 `implementation` 依赖不会导出到 app 的 Java 编译类路径；Gradle 会合并同坐标依赖，最终 APK 不会因此装入两份 SDK。

启用华为时，插件还把 Expo 模板中无版本号的 AGP 声明显式写成 `com.android.tools.build:gradle:8.6.0`。这是固定 React Native 0.76.7 的 Gradle 版本目录本来就使用的版本，并非工具链升级。原因是 AGCP 1.9.1.301 检查声明的依赖版本，无法识别 Expo / RN 通过版本目录间接解析出的版本；撤去华为配置会恢复原声明。

“不包含密钥”是 AGC 官方选项，会省略客户端密钥及 API 密钥。AGC 云服务可能需要另行配置，这个 App 只接入 HMS Push。对实际下载的 HMS Push 6.13.0.301 及极光适配器进行静态检查，注册路径读取 AppID、包名和项目配置，未发现依赖 `client_secret` / `api_key`；这不替代真实华为手机的 token 注册验收。依据：[华为配置文件说明](https://developer.huawei.com/consumer/cn/doc/AppGallery-connect-Guides/harmony-api6-obtain-files-0000001553463638)。

最小配置的字段与 `configuration_version: "3.0"`、`region: "CN"` 来自[华为配置格式说明](https://developer.huawei.com/consumer/ru/doc/AppGallery-connect-Guides/agc-common-faq-0000001063210244)，三个身份字段来自实际控制台。已在独立 JVM 中运行真实 AGCP 1.9.1.301 `ConfigParser`，确认它能解析这五个公开叶子并生成正确 AppID / 项目 / 包名资源；AGC Manifest 处理器从 `/client/app_id` 生成 HMS AppID。测试对 Gradle 日志与资源容器使用最小桩，不代表完整 Gradle 或设备测试。后续取得官方无密钥配置文件时可替换；接入 AGC 其他云服务前须重新核验配置需要，不能把这个 Push 最小配置泛用于其他服务。

自定义接收器使用 `cn.jpush.android.intent.RECEIVER_MESSAGE`（RECEIVER 带末尾 R）；这是 JPush 5.4.0 起的配置要求，并与当前安装包 Manifest 一致。控制台可能仍展示旧示例，不能据此改成 `RECEIVE_MESSAGE`。依据：[Android SDK 集成指南](https://docs.jiguang.cn/jpush/client/Android/android_guide)。

## 用户同意与设备绑定

初次登录不自动授权极光。用户在消息入口阅读说明、主动开启后，申请系统通知权限，再初始化 SDK。已同意的设备可以在登录和回前台时恢复。退出登录先停止本机 SDK 并注销云端设备绑定；服务端身份重绑还会撤销旧身份的设备。拒绝权限仍可查看 App 内消息。

用户明确开启通知且授予系统权限后，初始化前配置 `setBackgroundEnable(true)`；Android 桥将其映射到 `setKeepLongConnInBackground`，避免退后台时主动断开极光连接。未同意或拒绝权限不启动连接，关闭通知或退出身份立即停止 SDK；这不会绕过系统省电策略，也不能代替杀进程后的厂商通道。自动回归覆盖同意、权限、连接配置顺序和退出停止。

没有打开额外唤醒；不使用轮询冒充系统推送。插件移除位置、电话、存储等可选权限，关闭相关可选采集，关闭 SDK 调试日志。SDK 必需的设备 / 网络及推送标识处理仍需在隐私说明中披露。依据：[极光 Android API](https://docs.jiguang.cn/jpush/client/Android/android_api)。

通知点击只传递校验后的消息、宿舍、任务、投票 UUID，App 再通过当前身份的 RLS 读取权威消息。为避免冷启动时 JS 尚未就绪丢点击，原生接收器会在私有 SharedPreferences 临时保留最近一次点击的 UUID 指针，最多一天；不保存正文或密钥。只有恢复到相同宿舍后才消费，退出登录清理。该缓冲代码和自动测试不等于真机冷启动已验收。

服务端采用官方固定的“打开应用首页” MAIN Intent。配置跳转目标后，SDK 的 `onNotifyMessageOpened` 不一定回调：原生桥同时监听初始 Activity 和 `onNewIntent`，从华为 Intent data、其他厂商 / 极光的 `JMessageExtra` 中提取 `n_extras`，只保留合法 UUID，再进入同一个消息核验流程。没有合法指针时只打开 App，仍可从消息列表查看。依据：[极光通知点击跳转说明](https://docs.jiguang.cn/jpush/practice/intent)。

## 发布前验收

1. 真实签名 APK 安装到每种手机，确认该设备有极光 Registration ID，并在极光设备查询中确认厂商 token。
2. 分别验证前台、后台、锁屏、正常划掉进程、断网后重连。系统设置里的“强行停止”可能阻止后续消息，应单列记录。
3. 由其他成员发起投票、产出结果、轮到本机成员打扫、完成任务。确认操作人不会收到自己的重复提醒；前台仅一条 App 提示；同一事件网络重试不会重复系统提醒。
4. 验证通知点击（运行中与冷启动）、过期 / 已读消息不迟到提醒、退出和换身份不串消息。
5. 核对系统通知渠道、声音、震动、锁屏展示；厂商配额、消息分类和用户设置会影响最终提醒样式。vivo 测试必须在厂商后台测试设备中，不能用测试模式向未授权设备发送。

自动检查覆盖权限弹窗返回与退出登录竞态、旧会话不得停止新会话、点击重复回放去重、配置注入与 Manifest 注册。厂商凭据有效性、真实送达、系统展示和冷启动行为必须在账号配置完成后使用真机验收。
