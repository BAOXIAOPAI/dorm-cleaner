# CVM 运行检查：2026-11-07

北京时间 00:35 只读核验，没有修改服务、业务数据或推送配置，没有发人工通知。

- API / push / nginx active；API、push 自 11 月 5 日 09:15 运行，NRestarts=0。
- 维护最近成功时间 00:35:25.691685，enabled=true / production / 测试白名单为空。
- 活跃设备 1；outbox 69 expired / 15 sent，无 pending / sending。此前 16 条无活跃设备的 pending 已不再积压，sent 总数未增加。
- 自 11 月 6 日 00:00 起新增 outbox 分组查询返回空。没有新的自然提醒样本，不能把无积压视为终端送达验证。
- 迁移台账包含 realtime、poll_reminders、reminder_compatibility；消息读取函数仍有兼容映射。
- 预定固定错误事件统计未见 request_failed / push_pool_error / notification_batch_failed；历史 13 个非空批次报告 errors 合计 0。并非全部日志或真机体验的完整验收。
- 11 月 6 日 03:30:01 自动备份成功；最新 `susu_cvm_test-20261105T193001Z.dump`，212106 字节；SHA-256 与 sidecar 一致，pg_restore 目录读取成功；文件 0600、目录 0700。完整异机恢复仍待验收。
- 磁盘剩余约 41 GB；可用内存约 1.3 GB。

前轮提交 `4ba4780` 与标签 `cvm-server-20261106.1` 已备份。前轮 GitHub [应用检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/42069494687)及 [CVM 数据库检查](https://github.com/BAOXIAOPAI/dorm-cleaner/actions/runs/42069501832)均已通过，本轮仅补充运行记录，不重复构建。

待用户实际体验：高优先级横幅、锁屏展示与自然到点提醒。继续使用 CVM 0.3.8，无需重装。荣耀 / vivo 厂商通道限制保留。
