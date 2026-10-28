# 宿舍清洁管理系统 (DormCleaner) - 系统架构设计文档 (ARCHITECTURE)

## 一、 系统整体架构图

系统采用现代 **Client-First + Serverless BaaS（后端即服务）** 架构。前端为 React Native (Expo) 构建的 Android 应用，后端直接对接 Supabase (PostgreSQL + Realtime)。

```text
 ┌────────────────────────────────────────────────────────┐
 │                    Android Client                      │
 │                                                        │
 │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
 │  │  UI Screens  │  │ Domain State │  │ Notification │  │
 │  │(Home/Poll/..)│  │(Zustand/Ctx) │  │  (Expo Notif)│  │
 │  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
 │         │                 │                 │          │
 │         └────────────┬────┴─────────────────┘          │
 │                      ▼                                 │
 │         ┌─────────────────────────┐                    │
 │         │   Data Repository Layer │                    │
 │         │ (Supabase Client / Mock)│                    │
 │         └────────────┬────────────┘                    │
 └──────────────────────┼─────────────────────────────────┘
                        │ HTTPS REST API / WebSocket Realtime
                        ▼
 ┌────────────────────────────────────────────────────────┐
 │               Supabase Cloud / BaaS                    │
 │                                                        │
 │  ┌──────────────────────┐   ┌──────────────────────┐   │
 │  │  Auth & RLS Engine   │   │ Realtime (CDC PubSub)│   │
 │  └──────────┬───────────┘   └──────────┬───────────┘   │
 │             │                          │               │
 │             ▼                          ▼               │
 │  ┌─────────────────────────────────────────────────┐   │
 │  │        PostgreSQL Database & Triggers           │   │
 │  │  (dorm_groups, members, tasks, rosters, polls)  │   │
 │  └─────────────────────────────────────────────────┘   │
 └────────────────────────────────────────────────────────┘
```

---

## 二、 核心技术选型

| 层次 | 选定技术 | 选型理由 |
| :--- | :--- | :--- |
| **客户端框架** | **React Native + Expo (TypeScript)** | 1. 跨平台开发体验极佳，AI 生成代码精准。<br>2. 无需在宿主机安装繁重 Android Studio 即可通过 Expo Go 在真实安卓机扫码预览调试。<br>3. 打包 APK 一键托管（EAS Build）或本地 Gradle 编译。 |
| **BaaS 后端** | **Supabase (PostgreSQL)** | 1. 免去购买服务器、域名备案、配置 Nginx/Spring Boot 的繁琐与费用。<br>2. 自带 WebSocket 实时订阅，室友发起投票全员秒级刷新。<br>3. 支持 SQL 存储过程与触发器自动计票。 |
| **数据降级/开箱支持** | **双驱动模式 (Mock Engine + Supabase)** | 系统内建 `DataProvider` 接口。无需配置 Supabase Key 也能一键启动本地 Mock 演示，方便测试与无网调试。 |
| **本地通知引擎** | **`expo-notifications`** | 支持 Android 8.0+ Notification Channels、高优先级悬浮横幅 (Heads-up notification)、振动与自定义提示音。 |
| **样式与组件库** | **React Native Paper + Lucide/Vector Icons** | 遵循 Google Material Design 3 规范，美观现代化，原生触感。 |

---

## 三、 数据流与实时同步设计

### 3.1 投票自动判定管道 (Voting Pipeline)

```text
[ 室友 A 点击 "我感觉厕所脏了" ]
              │
              ▼
    INSERT INTO task_polls
              │
              ▼
    PostgreSQL 触发器 / 前端计算引擎:
    1. count(votes where decision = 'AGREE')
    2. if count >= ceil(total_members / 2) OR leader_vote == true:
         UPDATE tasks SET status = 'PENDING_CLEAN', target_user_id = current_roster.user_id
         UPDATE task_polls SET status = 'APPROVED'
              │
              ▼ Realtime 广播事件 (postgres_changes)
    所有在线室友手机接收更新:
    - 首页任务卡片变红 (PENDING_CLEAN)
    - 当班室友手机触发: NotificationEngine.triggerLocalAlert(...)
```

### 3.2 轮换队列流转逻辑 (Round-Robin Pointer)

1. 排班队列记录每个成员在任务中的 `order_index` (0, 1, 2, ... N-1)。
2. 任务表维护 `current_index`。
3. 当执行人点击“完成清洁”：
   $$next\_index = (current\_index + 1) \pmod N$$
4. 任务状态重置为 `CLEAN`，锁定新的当班责任人。

---

## 四、 目录工程结构规范

```text
宿舍清洁管理/
├── docs/                       # 沉淀的核心技术与需求文档
│   ├── PRD.md                  # 产品需求文档
│   ├── ARCHITECTURE.md         # 架构设计文档
│   ├── DATABASE.sql            # Supabase 数据库建表与触发器脚本
│   └── DEPLOY_GUIDE.md         # 运行与 APK 打包指南
├── App.tsx                     # 根组件与导航容器
├── app.json                    # Expo 项目配置文件（图标、包名、权限）
├── package.json                # 项目依赖
├── tsconfig.json               # TypeScript 严格配置
└── src/
    ├── api/                    # 数据访问层
    │   ├── types.ts            # 全局 TypeScript 实体接口定义
    │   ├── supabaseClient.ts   # Supabase 初始化与实时通道监听
    │   ├── dataProvider.ts     # 数据提供者统一抽象接口
    │   ├── mockDataProvider.ts # 离线/演示 Mock 实现（可即刻体验）
    │   └── supabaseDataProvider.ts # 真实 Supabase 生产实现
    ├── context/                # 全局上下文
    │   └── DormContext.tsx     # 当前寝室状态、当前登录人、全局任务流
    ├── components/             # 复用组件
    │   ├── TaskCard.tsx        # 任务卡片（扫厕所/刷水池）
    │   ├── PollModal.tsx       # 投票弹窗（赞成/反对/进度条）
    │   ├── RosterOrderList.tsx # 排班成员顺序拖拽/列表
    │   └── HeaderBar.tsx       # 顶部寝室码与切换状态
    ├── screens/                # 功能页面
    │   ├── HomeScreen.tsx      # 任务监控仪表盘与一键“脏了”
    │   ├── PollDetailScreen.tsx# 投票详情与舍长裁决
    │   ├── ManageScreen.tsx    # 舍长排班编排与成员管理
    │   └── JoinDormScreen.tsx  # 免手机号邀请码加入/登录
    └── utils/                  # 工具库
        ├── notification.ts     # Android 高优先级系统通知封装
        └── storage.ts          # 本地轻量缓存 (AsyncStorage)
```

---

## 五、 安卓权限与保活策略

在 `app.json` 中明确声明 Android 核心权限：
- `POST_NOTIFICATIONS`: Android 13+ 通知权限
- `VIBRATE`: 强提醒震动
- `RECEIVE_BOOT_COMPLETED`: 开机自启监听（用于保活）
- `FOREGROUND_SERVICE`: 前台常驻通知服务（防止系统内存激进清理）
