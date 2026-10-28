# 云端数据库 v2

本轮首先提供可持续保存数据的本机体验。云端需要单独创建 Supabase 项目并部署；没有填写云端配置时不会访问服务器。

## 在新项目中部署

1. 创建独立的 Supabase 项目，在 Authentication 的设置中开启 **Anonymous Sign-ins**。
2. 在 SQL Editor 执行本目录的 `DATABASE.sql`，确认事务执行成功。
3. 保持 `dorm_private` 不在 API 的 **Exposed schemas** 列表中；客户端只访问默认的 `public`。
4. 复制根目录 `.env.example` 为 `.env.local`，填入 Project URL 和 **Publishable key**：
   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://你的项目标识.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_你的公开密钥
   ```
   `.env.local` 已被 Git 忽略。Expo 会把这两个值打包进应用，所以不要填写 `service_role`、`sb_secret_`、数据库密码或个人访问令牌。
5. 重启开发服务。舍长创建宿舍后获得 6 位邀请码，室友使用各自设备加入。
6. 用两个设备分别验证加入、投票、完成、重启恢复和跨宿舍隔离，再投入使用。

`DATABASE.sql` 只适用于没有 DormCleaner 表的新库。检测到已有 `dorm_groups` 时会主动中止，事务不会覆盖数据。SQL 初始化需要 Supabase 的 `auth.users`、`auth.uid()`、`anon` / `authenticated` 角色和 `supabase_realtime` publication，不能直接当作普通 PostgreSQL 的通用建表脚本运行。

## 身份与权限

- 设备建立持久化匿名 Auth 会话；`members.auth_user_id` 绑定经过服务端验证的 `auth.uid()`。
- PIN 为 4 至 6 位数字，仅以 bcrypt hash 保存在非公开 `dorm_private.member_credentials` 表，成员列表、RPC 返回及 Realtime 不包含 PIN。
- 昵称存在时，服务端验证 PIN 后重新绑定当前设备的 Auth。**同一成员在新设备登录后，旧设备会失去该成员的数据权限**。这不是多设备账号同步系统。
- PIN 连续失败 5 次锁定该成员 15 分钟；锁定和失败次数由服务器持久化。卸载或丢失设备会话后，需要邀请码、昵称和 PIN 重新登录。
- 所有公开表启用 RLS，仅允许读取自己加入的宿舍；客户端没有表的 INSERT / UPDATE / DELETE 权限。
- 写操作全部通过事务 RPC，服务端再次校验成员、舍长、当班责任人和任务状态，不能通过伪造前端角色或成员 ID 越权。
- 公开 RPC 为 `SECURITY INVOKER` 包装；特权实现放在 `dorm_private`，固定 `search_path` 并逐项授予执行权限。内部拼装和更新函数不授权给客户端。

匿名 Auth 仍需服务端注册限流。部署到公开互联网前应配置 Supabase 的防滥用策略；本轮没有集成客户端 CAPTCHA 流程，适合先在受控的小范围内验收。

## 业务一致性

- 七张公开业务表：`dorm_groups`、`members`、`tasks`、`task_rosters`、`polls`、`poll_votes`、`cleaning_logs`。PIN hash 另外存在私有表。
- 创建、加入、投票、裁决、改排班、完成清洁都在单次事务执行，先锁宿舍再锁任务或投票，避免并发写入导致重复轮换。
- 投票门槛为发起时人数的 `ceil(N / 2)`；当次参与资格和门槛冻结。舍长赞成或直接通过可立即裁决。
- 每个任务最多一个 ACTIVE 投票，投票结束后不能继续改票。满 24 小时的投票在读取宿舍或进行相关操作时懒清理，无需定时任务；刷新后可见超时结果。
- 新成员立即加入成员列表；仅 CLEAN 任务立即补入队尾，进行中任务在清洁完成、驳回或超时后补入，避免改变当轮责任人。
- 进行中的任务不能改排班；洁净任务重排时保持原来的当班人。
- 只有当轮当班人或舍长可以确认清洁；日志归属实际当班人。任务锁和日志的唯一投票约束保证重复请求不会多推进队列。
- 宿舍详情和历史记录通过服务端按宿舍过滤，在一次 RPC 中返回。Realtime 订阅仅关注当前宿舍。

## 旧版数据怎么处理

旧版使用明文 PIN、没有 Auth 绑定，也没有隔离策略，不能通过只改客户端实现安全升级。

如果旧库尚未真实使用，最稳妥的方式是另建 Supabase 项目部署 v2，保留旧库作备份，然后重新创建宿舍。不要直接删除已有数据库。

如果已有需要保留的真实数据：先停用旧客户端并备份数据库，导出七张业务表，在独立测试库完成转换：将 PIN 转为 hash、生成匿名 Auth 绑定、补齐投票资格和门槛、关联每条清洁记录的 poll、处理旧版重复/卡住的投票，最后验证 RLS 与回滚。**当前脚本没有自动执行这项数据迁移。** 在迁移核实前保留旧项目，不执行破坏性 SQL。

## 本轮边界

本轮修复了云端身份、权限和状态事务的代码与建库脚本，但只有实际部署后的多设备验收才能确认具体 Supabase 项目的 Auth、RLS、Realtime 配置正确。当前没有服务端远程推送和群 Webhook 调度；本地通知依赖应用运行并收到状态更新，不能保证应用被关闭后仍提醒。

实现参考：[Supabase Anonymous Sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous)、[Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)、[Database Functions](https://supabase.com/docs/guides/database/functions)。
