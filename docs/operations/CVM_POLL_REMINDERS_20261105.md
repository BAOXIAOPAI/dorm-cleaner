# 投票提醒：从"每小时"改为"三个关键节点"

2026-11-05。用户提出"投票进行中每小时推送一次"，评估后改为三节点方案，已实现并部署。

## 为什么不按每小时

- 投票有效期 24 小时，每小时最多 24 条；多人宿舍会立刻引起反感并关闭通知。
- 11 月 4 日密集对照中，曾出现 `received=1` 而未观察到通知；但后续反馈确认原业务通知收到过。不能据此确定是系统合并或限流，更不能把供应商计数当作终端展示回执。
- 边际效果递减：对方没投，多半是没看到或不打算投，不差第 3 条提醒。

## 实际方案

| 时机 | 收件人 | 说明 |
| --- | --- | --- |
| 发起时（已有） | 有资格且未投的人 | `POLL_STARTED`，不变 |
| 发起满 12 小时（**按时间算，不是票数**） | 仍未投票的人 | 新增 `POLL_REMINDER`，stage=half |
| 临期（剩不足 2 小时） | 仍未投票的人 | 新增 `POLL_REMINDER`，stage=final |

投票一旦通过、被否决或过期，后续提醒不再生成；提醒在发出前若收件人已投票，会被判为失效而不发送。

## 实现

- 迁移 `backend/cvm/migrations/20261105_poll_reminders.sql`（增量、有台账、可重复安装时跳过）：
  - 扩展 `dorm_private.notification_events.kind` 约束，加入 `POLL_REMINDER`（动态删除旧约束后重建，不依赖自动生成的约束名）。
  - 新增 `dorm_private.remind_pending_voters()`：按 `poll + stage` 生成唯一 `event_key` 做幂等，同一阶段无论维护跑多少次都只发一次。
  - 覆盖 `dorm_private.push_message_is_current()`：`POLL_REMINDER` 与 `POLL_STARTED` 同样要求投票仍在进行且收件人未投票。
  - 覆盖 `public.maintain_notifications()`：在超时结算之后、清理窗口更新之前调用提醒，保持原有 `FOUND` 语义不变，返回值新增 `reminded` 字段。
- `supabase/functions/_shared/pushCore.ts`：`kind` 白名单与标题映射加入 `POLL_REMINDER`（标题“投票还没结束”，不带任务名，锁屏不泄露内容）。
- 回归：`pnpm check` 170 项通过，覆盖六种 kind 的渠道与优先级断言。

## 验证

1. **可丢弃库完整初始化**：新建 `susu_cvm_ci` → `bootstrap.sql`（含新迁移）→ `BOOTSTRAP OK`，说明增量迁移与全新建库两条路径都能走通。
2. **功能测试（事务内执行后回滚，未污染任何库）**：构造 3 人宿舍、1 个创建于 13 小时前的进行中投票。
   - 第一次调用生成 3 条 12 小时提醒；
   - 第二次调用生成 0 条（幂等）；
   - 一人投票并将投票改为剩 1 小时后，生成 2 条临期提醒（已投者被排除）；
   - 共 5 条通知、5 条 outbox 记录，标题与正文正确。
3. 测试库已删除。

## 部署

- `/opt/susu-cvm/releases/cvm-reminders-20261105T0115Z`，前一目录保留。
- 迁移台账：`20261103_realtime`、`20261105_poll_reminders`；`notification_events` 约束已包含 `POLL_REMINDER`。
- API / push 均 active，`maintenance_last_run_at` 按 15 秒节奏推进，发送配置仍为 `enabled=true / production`。

## 尚待验收

- **真机未验证**：提醒依赖“创建满 12 小时”，无法即时构造，只能等一次真实的长投票自然触发。部署当天没有验证到真实提醒送达，不能写成已验收。
- 提醒与其它通知共用 `susu_actions`（HIGH），请求横幅与声音；实际是否展示受系统、通知权限、勿扰及用户渠道设置影响，尚待真机验收。
- 若之后要调整节点（例如改为 12 小时 + 6 小时 + 2 小时），只需改 `remind_pending_voters()` 的时间条件与 stage 命名，并配套新迁移。
