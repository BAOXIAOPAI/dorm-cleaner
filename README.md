# 宿舍清洁卫士 (DormCleaner) 📱

> 基于 React Native (Expo) + Supabase 的轻量级宿舍清洁管理安卓应用。
> 解决宿舍卫生“按需轮替、事件驱动投票、自动提醒与履约存证”痛点。

---

## 🌟 核心特性

- 🚪 **免手机号极简入舍**：舍长一键建寝生成 6 位邀请码，室友凭昵称与简易 PIN 码即开即用，零隐私泄露风险。
- 🔄 **按需排班循环队列 (Round-Robin)**：排班仅代表执行顺位，不绑定机械固定的日期，按需激活。
- 🗳️ **事件驱动投票裁决机**：
  - 任意室友点击卡片“我感觉脏脏的”即可发起评议；
  - 赞成票过半数（$\ge \lceil N/2 \rceil$）或舍长一票通过，立即定责；
  - 舍长享有最终裁决权与一票驳回权。
- 🚨 **精准强提醒通知引擎**：
  - 命中当班责任人即刻触发 Android 最高优先级悬浮横幅通知 + 特征震动；
  - 支持宿舍群机器人 Webhook 联动（微信群/钉钉群 @催办）。
- 📑 **双引擎无感切换 (Mock / Cloud)**：
  - **离线演示模式**：开箱即用，单机随意切换室友身份模拟全套投票流转；
  - **云端实时模式**：配置 Supabase Key 即可秒变多端实时同步应用。

---

## 📁 目录与项目工程规范

```text
宿舍清洁管理/
├── docs/                       # 核心文档资产
│   ├── PRD.md                  # 产品需求文档（角色、状态机、交互定义）
│   ├── ARCHITECTURE.md         # 架构设计文档（技术选型、数据流向）
│   ├── DATABASE.sql            # Supabase / PostgreSQL 建表与触发器 SQL
│   ├── DATABASE.md             # 数据库模型与部署操作说明
│   └── DEPLOY_GUIDE.md         # 运行与 APK 打包指南（含安卓保活建议）
├── src/
│   ├── api/                    # 数据访问层（双引擎 Mock + Supabase）
│   │   ├── types.ts            # 全局 TypeScript 类型定义
│   │   ├── dataProvider.ts     # 数据抽象接口
│   │   ├── mockDataProvider.ts # 离线演示数据提供者
│   │   ├── supabaseClient.ts   # Supabase 初始化客户端
│   │   └── supabaseDataProvider.ts # 生产云端提供者
│   ├── components/             # 复用组件
│   │   ├── HeaderBar.tsx       # 顶部寝室码、身份与切换栏
│   │   ├── TaskCard.tsx        # 任务卡片（扫厕所/刷水池）
│   │   └── PollModal.tsx       # 投票进展与舍长特权表决弹窗
│   ├── context/
│   │   └── DormContext.tsx     # 全局状态管理与通知监听调度
│   ├── screens/                # 功能页面
│   │   ├── HomeScreen.tsx      # 任务看板与紧急警报横幅
│   │   ├── ManageScreen.tsx    # 排班队列编排与成员列表
│   │   ├── LogsScreen.tsx      # 清洁履约存证与历史打卡
│   │   └── JoinDormScreen.tsx  # 免手机号邀请码入舍
│   ├── utils/
│   │   ├── notification.ts     # Android 高优先级系统通知与 Webhook
│   │   └── storage.ts          # AsyncStorage 会话存储
│   └── config.ts               # 运行环境配置 (Supabase URL & Key)
├── App.tsx                     # 根入口与底部标签导航
├── app.json                    # Expo 应用配置（图标、包名、权限）
├── package.json
└── tsconfig.json
```

---

## 🚀 极速上手

### 1. 安装依赖
```bash
pnpm install
```

### 2. 启动开发服务器并在手机端预览
```bash
pnpm start
```
使用安卓手机下载 **Expo Go**，扫描终端中生成的二维码即可在真机上秒级运行并体验全流程！

### 3. 查看详细指南
- 欲了解业务规则与设计细节，请阅读 [PRD.md](<docs/PRD.md>)。
- 欲部署到云端或打包 APK，请阅读 [DEPLOY_GUIDE.md](<docs/DEPLOY_GUIDE.md>)。
