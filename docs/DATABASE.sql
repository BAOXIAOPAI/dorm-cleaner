-- ==============================================================================
-- 宿舍清洁管理系统 (DormCleaner) - Supabase / PostgreSQL 完整数据库定义与触发器
-- ==============================================================================

-- 启用扩展（UUID生成）
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. 宿舍群组表 (dorm_groups)
CREATE TABLE IF NOT EXISTS dorm_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(16) UNIQUE NOT NULL, -- 6-8位邀请码，如 DORM602
    leader_id UUID,                  -- 舍长ID，创建后由member回填
    webhook_url TEXT,                 -- 可选：微信/钉钉群机器人 Webhook
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 宿舍成员表 (members)
CREATE TABLE IF NOT EXISTS members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dorm_id UUID NOT NULL REFERENCES dorm_groups(id) ON DELETE CASCADE,
    name VARCHAR(50) NOT NULL,
    pin_code VARCHAR(32) NOT NULL DEFAULT '1234', -- 简易免密验证或PIN码
    role VARCHAR(16) NOT NULL DEFAULT 'MEMBER',    -- 'LEADER' (舍长), 'MEMBER' (室友)
    avatar_color VARCHAR(16) DEFAULT '#3B82F6',   -- 随机个性化头像底色
    expo_push_token TEXT,                         -- 手机推送 Token
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_name_per_dorm UNIQUE (dorm_id, name)
);

-- 外键关联回填
ALTER TABLE dorm_groups 
    DROP CONSTRAINT IF EXISTS fk_dorm_leader;
ALTER TABLE dorm_groups 
    ADD CONSTRAINT fk_dorm_leader FOREIGN KEY (leader_id) REFERENCES members(id) ON DELETE SET NULL;

-- 3. 清洁项目表 (tasks)
CREATE TABLE IF NOT EXISTS tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dorm_id UUID NOT NULL REFERENCES dorm_groups(id) ON DELETE CASCADE,
    title VARCHAR(100) NOT NULL,                  -- '扫厕所', '刷洗脸池', '倒垃圾'
    description TEXT DEFAULT '',
    status VARCHAR(32) NOT NULL DEFAULT 'CLEAN',  -- 'CLEAN'(正常), 'VOTING'(投票中), 'PENDING_CLEAN'(待打扫)
    current_roster_index INT NOT NULL DEFAULT 0,  -- 当前轮班指针索引 (0 .. N-1)
    last_cleaned_at TIMESTAMPTZ,
    last_cleaned_by UUID REFERENCES members(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. 任务轮换排班队列 (task_rosters)
CREATE TABLE IF NOT EXISTS task_rosters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    order_index INT NOT NULL,                     -- 轮流顺位: 0, 1, 2, ...
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_task_member UNIQUE (task_id, member_id)
);

-- 5. 投票表 (polls)
CREATE TABLE IF NOT EXISTS polls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dorm_id UUID NOT NULL REFERENCES dorm_groups(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    initiator_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    target_member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE, -- 当前应打扫人
    reason VARCHAR(255) DEFAULT '感觉有点脏了，发起大家投票',
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE', -- 'ACTIVE'(投票中), 'APPROVED'(已判定脏), 'REJECTED'(驳回/未过半)
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

-- 6. 投票选票表明细 (poll_votes)
CREATE TABLE IF NOT EXISTS poll_votes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id UUID NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    decision VARCHAR(16) NOT NULL,                -- 'AGREE'(确实脏了), 'DISAGREE'(觉得还好)
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_member_vote UNIQUE (poll_id, member_id)
);

-- 7. 打扫历史记录表 (cleaning_logs)
CREATE TABLE IF NOT EXISTS cleaning_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    poll_id UUID REFERENCES polls(id) ON DELETE SET NULL,
    cleaned_at TIMESTAMPTZ DEFAULT NOW(),
    note TEXT
);

-- ==============================================================================
-- 核心索引 (Indexes)
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_members_dorm ON members(dorm_id);
CREATE INDEX IF NOT EXISTS idx_tasks_dorm ON tasks(dorm_id);
CREATE INDEX IF NOT EXISTS idx_rosters_task ON task_rosters(task_id, order_index);
CREATE INDEX IF NOT EXISTS idx_polls_active ON polls(task_id, status);
CREATE INDEX IF NOT EXISTS idx_votes_poll ON poll_votes(poll_id);

-- ==============================================================================
-- 核心业务函数：计票与自动裁决触发器
-- ==============================================================================

-- 1. 计票与状态跃迁函数
CREATE OR REPLACE FUNCTION check_poll_threshold()
RETURNS TRIGGER AS $$
DECLARE
    v_dorm_id UUID;
    v_task_id UUID;
    v_target_member_id UUID;
    v_total_members INT;
    v_agree_votes INT;
    v_threshold INT;
    v_leader_id UUID;
    v_is_leader_vote BOOLEAN := FALSE;
BEGIN
    -- 获取该投票关联的宿舍、任务与目标责任人
    SELECT dorm_id, task_id, target_member_id INTO v_dorm_id, v_task_id, v_target_member_id
    FROM polls WHERE id = NEW.poll_id;

    -- 获取宿舍总人数与舍长ID
    SELECT count(*), d.leader_id INTO v_total_members, v_leader_id
    FROM members m
    JOIN dorm_groups d ON d.id = m.dorm_id
    WHERE m.dorm_id = v_dorm_id
    GROUP BY d.leader_id;

    -- 计算赞成票数
    SELECT count(*) INTO v_agree_votes
    FROM poll_votes
    WHERE poll_id = NEW.poll_id AND decision = 'AGREE';

    -- 判断是否舍长赞成
    IF NEW.member_id = v_leader_id AND NEW.decision = 'AGREE' THEN
        v_is_leader_vote := TRUE;
    END IF;

    -- 阈值设定：过半数 (ceil(N / 2.0))
    v_threshold := CEIL(v_total_members::numeric / 2.0);

    -- 如果达到过半数或者舍长直接赞成
    IF v_agree_votes >= v_threshold OR v_is_leader_vote THEN
        -- 1. 更新投票为 APPROVED
        UPDATE polls 
        SET status = 'APPROVED', resolved_at = NOW() 
        WHERE id = NEW.poll_id AND status = 'ACTIVE';

        -- 2. 更新任务状态为 PENDING_CLEAN
        UPDATE tasks 
        SET status = 'PENDING_CLEAN' 
        WHERE id = v_task_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 绑定投票插入触发器
DROP TRIGGER IF EXISTS trigger_tally_votes ON poll_votes;
CREATE TRIGGER trigger_tally_votes
AFTER INSERT OR UPDATE ON poll_votes
FOR EACH ROW
EXECUTE FUNCTION check_poll_threshold();


-- 2. 完成打扫任务与轮换指针自增存储过程
CREATE OR REPLACE FUNCTION complete_cleaning(
    p_task_id UUID,
    p_member_id UUID,
    p_note TEXT DEFAULT ''
)
RETURNS JSONB AS $$
DECLARE
    v_roster_count INT;
    v_current_index INT;
    v_next_index INT;
    v_poll_id UUID;
BEGIN
    -- 检查任务状态
    SELECT current_roster_index INTO v_current_index FROM tasks WHERE id = p_task_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'message', 'Task not found');
    END IF;

    -- 获取该任务的排班总人数
    SELECT count(*) INTO v_roster_count FROM task_rosters WHERE task_id = p_task_id;
    IF v_roster_count = 0 THEN
        v_next_index := 0;
    ELSE
        v_next_index := (v_current_index + 1) % v_roster_count;
    END IF;

    -- 查询是否有未完结的 APPROVED 投票
    SELECT id INTO v_poll_id FROM polls 
    WHERE task_id = p_task_id AND status = 'APPROVED' 
    ORDER BY created_at DESC LIMIT 1;

    -- 记录打扫日志
    INSERT INTO cleaning_logs (task_id, member_id, poll_id, note)
    VALUES (p_task_id, p_member_id, v_poll_id, p_note);

    -- 更新任务状态为 CLEAN，并将轮换队列索引指针推进到下一位
    UPDATE tasks
    SET status = 'CLEAN',
        current_roster_index = v_next_index,
        last_cleaned_at = NOW(),
        last_cleaned_by = p_member_id
    WHERE id = p_task_id;

    RETURN jsonb_build_object('success', true, 'next_index', v_next_index);
END;
$$ LANGUAGE plpgsql;


-- ==============================================================================
-- 启用 Supabase Realtime 实时同步发布订阅
-- ==============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE dorm_groups;
ALTER PUBLICATION supabase_realtime ADD TABLE members;
ALTER PUBLICATION supabase_realtime ADD TABLE tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE task_rosters;
ALTER PUBLICATION supabase_realtime ADD TABLE polls;
ALTER PUBLICATION supabase_realtime ADD TABLE poll_votes;
ALTER PUBLICATION supabase_realtime ADD TABLE cleaning_logs;
