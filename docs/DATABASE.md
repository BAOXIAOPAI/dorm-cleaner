# 宿舍清洁管理系统 (DormCleaner) - 数据库架构与部署说明 (DATABASE.md)

本系统的后端基于 PostgreSQL（推荐通过 **Supabase** 或国内镜像 **MemFire Cloud** 零成本开箱使用）。

## 一、 数据实体关系 (ER 关系)

- **`dorm_groups` (宿舍群组)**
  - 拥有唯一的入舍邀请码（`code`，如 `DORM602`）。
  - 拥有舍长 `leader_id`（关联 `members.id`）。
  - 可配置群通知 Webhook。

- **`members` (宿舍成员)**
  - 归属于某一 `dorm_groups`。
  - 使用 `name` + `pin_code` 即可无手机号免密/简易校验登录。
  - 角色分为 `LEADER` (舍长) 和 `MEMBER` (室友)。

- **`tasks` (清洁任务项)**
  - 记录诸如“扫厕所”、“刷洗脸池”、“倒垃圾”等。
  - 维护关键字段 `status`:
    - `CLEAN`: 正常洁净状态。
    - `VOTING`: 室友发起投票中。
    - `PENDING_CLEAN`: 投票已裁决脏了，进入待打扫强提醒阶段。
  - 维护循环队列游标 `current_roster_index`（指向当前打扫人的序号）。

- **`task_rosters` (按需轮换队列)**
  - 多对多关联 `task_id` 和 `member_id`。
  - 包含 `order_index` (0, 1, 2, ... N-1) 代表轮流顺位。

- **`polls` 与 `poll_votes` (投票与计票表)**
  - 记录每次“我感觉脏了”的事件。
  - 数据库内建 `trigger_tally_votes` 触发器，每当有人投下赞成票，自动判断：
    - 赞成票数 $\ge \lceil N / 2 \rceil$ **或** 舍长投赞成票。
    - 条件满足时立刻将状态更新为 `APPROVED`，并将对应任务变为 `PENDING_CLEAN`。

- **`cleaning_logs` (清洁履约存证)**
  - 每次确认打扫完毕后存入，并自动将轮换指针后移推进：
    $$next\_index = (current\_index + 1) \pmod N$$

---

## 二、 如何在 Supabase / MemFire 中一键部署

1. 打开 [Supabase 官网](https://supabase.com)（或 MemFire Cloud）。
2. 点击 **"New Project"** 创建一个免费项目（耗时约 1-2 分钟）。
3. 在左侧菜单点击 **"SQL Editor"**。
4. 打开项目根目录中的 [DATABASE.sql](<docs/DATABASE.sql>)，复制全部内容。
5. 粘贴到 SQL Editor 中，点击右下角的 **"Run"**。
6. 完成！全部 7 张核心表、外键约束、自动计票触发器和存储过程即刻生效。

---

## 三、 获取 API 配置信息（用于 App 客户端）

部署完毕后，在 Supabase 控制台的 **Project Settings -> API** 中复制两项数据：
1. **Project URL** (如 `https://xyzcompany.supabase.co`)
2. **Project API anon public key** (如 `eyJhbGci...`)

将这两个参数填入 App 的 `src/config.ts` 或环境变量中即可实现全自动联网协同。
*(注：即使未填，App 内置 Mock 模式也可 100% 离线正常预览与测试功能)*
