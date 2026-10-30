# Android 系统推送配置与验收

核对日期：2026-10-30。适用当前 Expo 52 / React Native 0.76 体验包；本页描述接入和配置条件，不代表厂商账号已开通或真机已通过。线上实际部署状态以本次实施记录为准。

## 账号与厂商通道

极光账号只是第一步。Huawei、HONOR 和 iQOO / vivo 的锁屏、进程退出通知依赖对应厂商通道。仅装入极光 SDK 或获取 Registration ID，不能证明退出 App 后通知可达。

| 手机 | 准备事项 | 当前外部条件 |
| --- | --- | --- |
| 华为 | 华为开发者实名认证；AGC 项目与 Android 应用；启用 Push；配置包名和固定签名 SHA-256；下载 agconnect-services.json；在极光配置华为服务凭据 | 极光文档列为个人开发者可接入、不要求上架。仍需本人完成实名认证及协议，取得真实配置 |
| 荣耀 | 荣耀开发者资质、Android 应用、推送服务协议及推送参数；按平台要求申请消息自分类 | 极光列为企业开发者、不要求上架；荣耀个人应用管理目前仅限 Web。若只有个人资质，需要先向平台确认是否有适用通道，不能假定普通极光注册能解决 |
| iQOO / vivo | vivo 开发者资质、应用及推送参数；测试手机加入 vivo 测试设备，生产发送还需满足上架 / 分类要求 | 极光列为企业开发者且正式推送要求上架。测试推送参数不会授予开发者资格或代替厂商测试设备配置 |

依据：[极光厂商参数申请指南](https://docs.jiguang.cn/jpush/client/Android/android_3rd_param)、[荣耀实名认证权益](https://developer.honor.com/cn/doc/guides/100619)、[荣耀消息分类标准](https://developer.honor.com/cn/docs/11002/guides/notification-class)。厂商规则会更新，以实际账号申请结果为准。

## 项目参数

- 现有体验包包名是 `com.dorm.cleaner.preview`。极光和厂商应用必须使用同一包名，华为等平台还需使用固定体验签名的 SHA-256；不可每次重建签名。
- 客户端公开构建参数：`EXPO_PUBLIC_JPUSH_APP_KEY`（真实的 24 位 AppKey）、可选 `EXPO_PUBLIC_JPUSH_CHANNEL`。没有 AppKey 时 SDK 不初始化，界面显示未配置，不伪造注册成功。
- 华为客户端配置：`JPUSH_HUAWEI_AGCONNECT_FILE` 指向本机配置文件；插件校验文件包名后复制到生成的 Android 工程。文件需通过私有构建配置提供，不能把服务账号私钥当成客户端文件。
- 荣耀客户端配置：`EXPO_PUBLIC_JPUSH_HONOR_APP_ID`。
- vivo 客户端配置：同时提供 `EXPO_PUBLIC_JPUSH_VIVO_APP_ID`、`EXPO_PUBLIC_JPUSH_VIVO_APP_KEY`。
- 极光 Master Secret、厂商 AppSecret / 服务账号私钥只进入服务端或极光控制台，不能放入 `EXPO_PUBLIC_*`、App、公开 Git 仓库或聊天记录。
- 后端发送器需要真实极光 AppKey / Master Secret、调度鉴权 secret 和明确的 test / production 模式。测试模式还需后端 Registration ID 白名单；vivo 的厂商测试设备是另一层配置。

插件固定 JPush Android 6.3.0、JCore 5.6.0（RN 包 3.3.0 / 2.3.8），厂商插件跟随 JPush 6.3.0，华为 AGC Gradle 插件 1.9.1.301。厂商配置只在真实参数存在时加入。依据：[厂商 SDK 集成指南](https://docs.jiguang.cn/jpush/client/Android/android_3rd_guide)。

自定义接收器使用 `cn.jpush.android.intent.RECEIVER_MESSAGE`（RECEIVER 带末尾 R）；这是 JPush 5.4.0 起的配置要求，并与当前安装包 Manifest 一致。控制台可能仍展示旧示例，不能据此改成 `RECEIVE_MESSAGE`。依据：[Android SDK 集成指南](https://docs.jiguang.cn/jpush/client/Android/android_guide)。

## 用户同意与设备绑定

初次登录不自动授权极光。用户在消息入口阅读说明、主动开启后，申请系统通知权限，再初始化 SDK。已同意的设备可以在登录和回前台时恢复。退出登录先停止本机 SDK 并注销云端设备绑定；服务端身份重绑还会撤销旧身份的设备。拒绝权限仍可查看 App 内消息。

没有打开额外唤醒或后台长连接；不使用轮询冒充系统推送。插件移除位置、电话、存储等可选权限，关闭相关可选采集，关闭 SDK 调试日志。SDK 必需的设备 / 网络及推送标识处理仍需在隐私说明中披露。依据：[极光 Android API](https://docs.jiguang.cn/jpush/client/Android/android_api)。

通知点击只传递校验后的消息、宿舍、任务、投票 UUID，App 再通过当前身份的 RLS 读取权威消息。为避免冷启动时 JS 尚未就绪丢点击，原生接收器会在私有 SharedPreferences 临时保留最近一次点击的 UUID 指针，最多一天；不保存正文或密钥。只有恢复到相同宿舍后才消费，退出登录清理。该缓冲代码和自动测试不等于真机冷启动已验收。

## 发布前验收

1. 真实签名 APK 安装到每种手机，确认该设备有极光 Registration ID，并在极光设备查询中确认厂商 token。
2. 分别验证前台、后台、锁屏、正常划掉进程、断网后重连。系统设置里的“强行停止”可能阻止后续消息，应单列记录。
3. 由其他成员发起投票、产出结果、轮到本机成员打扫、完成任务。确认操作人不会收到自己的重复提醒；前台仅一条 App 提示；同一事件网络重试不会重复系统提醒。
4. 验证通知点击（运行中与冷启动）、过期 / 已读消息不迟到提醒、退出和换身份不串消息。
5. 核对系统通知渠道、声音、震动、锁屏展示；厂商配额、消息分类和用户设置会影响最终提醒样式。vivo 测试必须在厂商后台测试设备中，不能用测试模式向未授权设备发送。

自动检查覆盖权限弹窗返回与退出登录竞态、旧会话不得停止新会话、点击重复回放去重、配置注入与 Manifest 注册。厂商凭据有效性、真实送达、系统展示和冷启动行为必须在账号配置完成后使用真机验收。
