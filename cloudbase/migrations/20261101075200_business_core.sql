-- CloudBase isolated business environment. No data import, Realtime or scheduler.
DO $$
BEGIN
  IF to_regclass('public.dorm_groups') IS NOT NULL THEN
    RAISE EXCEPTION 'DormCleaner tables already exist. Do not overwrite data; use a new Supabase project or the migration procedure in DATABASE.md.';
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS dorm_private;
REVOKE ALL ON SCHEMA dorm_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA dorm_private TO anon, authenticated;

CREATE TABLE public.dorm_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6}$'),
  leader_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  join_order bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  role text NOT NULL CHECK (role IN ('LEADER', 'MEMBER')),
  avatar_color text NOT NULL DEFAULT '#2563EB',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dorm_id, name)
);
ALTER TABLE public.dorm_groups ADD CONSTRAINT fk_dorm_leader FOREIGN KEY (leader_id) REFERENCES public.members(id);
CREATE TABLE dorm_private.member_credentials (
  member_id uuid PRIMARY KEY REFERENCES public.members(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz
);
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  status text NOT NULL DEFAULT 'CLEAN' CHECK (status IN ('CLEAN', 'VOTING', 'PENDING_CLEAN')),
  current_roster_index integer NOT NULL DEFAULT 0 CHECK (current_roster_index >= 0),
  member_cutoff bigint NOT NULL DEFAULT 0,
  last_cleaned_at timestamptz,
  last_cleaned_by uuid REFERENCES public.members(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.task_rosters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  order_index integer NOT NULL CHECK (order_index >= 0),
  UNIQUE (task_id, member_id), UNIQUE (task_id, order_index)
);
CREATE TABLE public.polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  initiator_id uuid NOT NULL REFERENCES public.members(id),
  target_member_id uuid NOT NULL REFERENCES public.members(id),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 255),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'APPROVED', 'REJECTED')),
  threshold integer NOT NULL CHECK (threshold > 0),
  eligible_member_ids uuid[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  resolved_at timestamptz
);
CREATE UNIQUE INDEX one_active_poll_per_task ON public.polls(task_id) WHERE status = 'ACTIVE';
CREATE TABLE public.poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id),
  decision text NOT NULL CHECK (decision IN ('AGREE', 'DISAGREE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, member_id)
);
CREATE TABLE public.cleaning_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id),
  poll_id uuid NOT NULL UNIQUE REFERENCES public.polls(id),
  cleaned_at timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000)
);

CREATE TABLE dorm_private.member_sessions (
  environment text NOT NULL DEFAULT 'susu-example-project' CHECK (environment='susu-example-project'),
  auth_subject text NOT NULL CHECK (auth_subject NOT IN ('anon','service_account')),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(environment,auth_subject), UNIQUE(member_id)
);
CREATE INDEX member_sessions_member ON dorm_private.member_sessions(member_id);
ALTER TABLE dorm_private.member_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.member_sessions FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION dorm_private.require_subject() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sub text := auth.uid(); v_jwt jsonb := auth.jwt();
BEGIN
  IF v_sub IS NULL OR v_sub IN ('anon', 'service_account')
    OR (v_jwt->>'aud') IS DISTINCT FROM 'susu-example-project'
    OR coalesce(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR (auth.role() = 'anon' AND (v_jwt->>'is_anonymous') IS DISTINCT FROM 'true')
    OR (CASE WHEN coalesce(v_jwt->>'exp', '') ~ '^[0-9]{1,12}$'
      THEN (v_jwt->>'exp')::bigint <= extract(epoch FROM now())
      ELSE true END)
  THEN
    RAISE EXCEPTION 'Real user session required' USING ERRCODE = '42501';
  END IF;
  RETURN v_sub;
END $$;
REVOKE ALL ON FUNCTION dorm_private.require_subject() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION dorm_private.lock_identity() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:identity:' || dorm_private.require_subject(),0));
END $$;
CREATE FUNCTION dorm_private.current_member_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT member_id FROM dorm_private.member_sessions WHERE environment='susu-example-project'
    AND auth_subject=dorm_private.require_subject();
$$;
CREATE INDEX tasks_dorm_idx ON public.tasks(dorm_id);
CREATE INDEX polls_dorm_idx ON public.polls(dorm_id, status);
CREATE INDEX logs_task_idx ON public.cleaning_logs(task_id, cleaned_at DESC);

-- Helpers are outside the exposed API schema. Privileged functions always pin search_path.
CREATE FUNCTION dorm_private.is_member(p_dorm_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.members WHERE dorm_id = p_dorm_id AND id = (SELECT dorm_private.current_member_id()));
$$;
CREATE FUNCTION dorm_private.can_read_task(p_task_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.tasks t JOIN public.members m ON m.dorm_id = t.dorm_id
    WHERE t.id = p_task_id AND m.id = (SELECT dorm_private.current_member_id()));
$$;
CREATE FUNCTION dorm_private.can_read_poll(p_poll_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.polls p JOIN public.members m ON m.dorm_id = p.dorm_id
    WHERE p.id = p_poll_id AND m.id = (SELECT dorm_private.current_member_id()));
$$;
CREATE FUNCTION dorm_private.require_actor(p_dorm_id uuid, p_actor_id uuid, p_leader boolean DEFAULT false)
RETURNS public.members LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_member public.members;
BEGIN
  SELECT * INTO v_member FROM public.members
    WHERE id = p_actor_id AND dorm_id = p_dorm_id AND id = dorm_private.current_member_id();
  IF NOT FOUND OR (p_leader AND v_member.role <> 'LEADER') THEN
    RAISE EXCEPTION '没有操作权限，请重新登录或联系舍长' USING ERRCODE = '42501';
  END IF;
  RETURN v_member;
END $$;

-- Append new members only when a task is CLEAN. Active poll eligibility and responsibility stay fixed.
CREATE FUNCTION dorm_private.sync_roster(p_task_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task public.tasks; v_member public.members; v_index integer;
BEGIN
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF v_task.status <> 'CLEAN' THEN RETURN; END IF;
  SELECT count(*) INTO v_index FROM public.task_rosters WHERE task_id = p_task_id;
  FOR v_member IN SELECT m.* FROM public.members m WHERE m.dorm_id = v_task.dorm_id
    AND m.join_order > v_task.member_cutoff
    AND NOT EXISTS (SELECT 1 FROM public.task_rosters r WHERE r.task_id = p_task_id AND r.member_id = m.id)
    ORDER BY m.join_order LOOP
    INSERT INTO public.task_rosters(task_id, member_id, order_index) VALUES (p_task_id, v_member.id, v_index);
    v_index := v_index + 1;
  END LOOP;
  UPDATE public.tasks SET member_cutoff = (SELECT coalesce(max(join_order), 0) FROM public.members WHERE dorm_id = v_task.dorm_id),
    updated_at = now() WHERE id = p_task_id;
END $$;
CREATE FUNCTION dorm_private.expire_polls(p_dorm_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_poll public.polls;
BEGIN
  FOR v_poll IN SELECT * FROM public.polls WHERE dorm_id = p_dorm_id
    AND status = 'ACTIVE' AND expires_at <= now() ORDER BY task_id FOR UPDATE LOOP
    UPDATE public.polls SET status = 'REJECTED', resolved_at = now(), updated_at = now() WHERE id = v_poll.id;
    UPDATE public.tasks SET status = 'CLEAN', updated_at = now() WHERE id = v_poll.task_id AND status = 'VOTING';
    PERFORM dorm_private.sync_roster(v_poll.task_id);
  END LOOP;
END $$;

CREATE FUNCTION dorm_private.member_json(p_member public.members) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('id', p_member.id, 'dormId', p_member.dorm_id, 'name', p_member.name,
    'role', p_member.role, 'avatarColor', p_member.avatar_color, 'createdAt', p_member.created_at);
$$;
CREATE FUNCTION dorm_private.poll_json(p_poll_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', p.id, 'dormId', p.dorm_id, 'taskId', p.task_id, 'taskTitle', t.title,
    'initiatorId', p.initiator_id, 'initiatorName', i.name, 'targetMemberId', p.target_member_id,
    'targetMemberName', m.name, 'reason', p.reason, 'status', p.status, 'createdAt', p.created_at,
    'resolvedAt', p.resolved_at, 'threshold', p.threshold,
    'expiresAt', p.expires_at, 'eligibleMemberIds', p.eligible_member_ids,
    'agreeCount', (SELECT count(*) FROM public.poll_votes WHERE poll_id = p.id AND decision = 'AGREE'),
    'disagreeCount', (SELECT count(*) FROM public.poll_votes WHERE poll_id = p.id AND decision = 'DISAGREE'),
    'votes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'pollId', v.poll_id,
      'memberId', v.member_id, 'memberName', vm.name, 'decision', v.decision, 'createdAt', v.created_at)
      ORDER BY v.created_at, v.id) FROM public.poll_votes v JOIN public.members vm ON vm.id = v.member_id
      WHERE v.poll_id = p.id), '[]'::jsonb))
  FROM public.polls p JOIN public.tasks t ON t.id = p.task_id
    JOIN public.members i ON i.id = p.initiator_id JOIN public.members m ON m.id = p.target_member_id
  WHERE p.id = p_poll_id AND dorm_private.is_member(p.dorm_id);
$$;
CREATE FUNCTION dorm_private.task_json(p_task_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', t.id, 'dormId', t.dorm_id, 'title', t.title, 'description', t.description,
    'status', t.status, 'currentRosterIndex', t.current_roster_index, 'lastCleanedAt', t.last_cleaned_at,
    'lastCleanedByName', m.name,
    'rosters', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'taskId', r.task_id,
      'memberId', r.member_id, 'memberName', rm.name, 'orderIndex', r.order_index, 'avatarColor', rm.avatar_color)
      ORDER BY r.order_index) FROM public.task_rosters r JOIN public.members rm ON rm.id = r.member_id
      WHERE r.task_id = t.id), '[]'::jsonb),
    'activePoll', (SELECT dorm_private.poll_json(p.id) FROM public.polls p WHERE p.task_id = t.id AND p.status = 'ACTIVE'))
  FROM public.tasks t LEFT JOIN public.members m ON m.id = t.last_cleaned_by
  WHERE t.id = p_task_id AND dorm_private.is_member(t.dorm_id);
$$;
CREATE FUNCTION dorm_private.dorm_json(p_dorm_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', d.id, 'name', d.name, 'code', d.code, 'leaderId', d.leader_id, 'createdAt', d.created_at)
  FROM public.dorm_groups d WHERE d.id = p_dorm_id AND dorm_private.is_member(d.id);
$$;

CREATE FUNCTION dorm_private.join_or_create_dorm(
  p_dorm_name text, p_dorm_code text, p_member_name text, p_pin text, p_is_creating boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_dorm public.dorm_groups; v_member public.members; v_credential dorm_private.member_credentials;
  v_code text; v_task uuid; v_name text := btrim(p_member_name); v_attempts integer;
BEGIN
  PERFORM dorm_private.require_subject();
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION '昵称须为 1 至 50 个字符'; END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4,6}$' THEN RAISE EXCEPTION 'PIN 须为 4 至 6 位数字'; END IF;
  IF p_is_creating THEN
    IF p_dorm_name IS NULL OR length(btrim(p_dorm_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '请输入宿舍名称（最多 100 字）'; END IF;
    -- Random six-character hex code, uniqueness enforced by the database, collision retried.
    LOOP
      v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      BEGIN
        INSERT INTO public.dorm_groups(name, code) VALUES (btrim(p_dorm_name), v_code) RETURNING * INTO v_dorm;
        EXIT;
      EXCEPTION WHEN unique_violation THEN NULL;
      END;
    END LOOP;
    INSERT INTO public.members(dorm_id, name, role)
      VALUES (v_dorm.id, v_name, 'LEADER') RETURNING * INTO v_member;
    INSERT INTO dorm_private.member_credentials(member_id, pin_hash)
      VALUES (v_member.id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));
    UPDATE public.dorm_groups SET leader_id = v_member.id WHERE id = v_dorm.id;
  ELSE
    SELECT * INTO v_dorm FROM public.dorm_groups WHERE code = upper(btrim(p_dorm_code)) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '邀请码不正确，请核对后重试'; END IF;
    SELECT * INTO v_member FROM public.members WHERE dorm_id = v_dorm.id AND name = v_name FOR UPDATE;
    IF FOUND THEN
      SELECT * INTO v_credential FROM dorm_private.member_credentials WHERE member_id = v_member.id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '成员凭据不存在，请联系舍长'; END IF;
      IF v_credential.locked_until > now() THEN
        RETURN jsonb_build_object('error', 'PIN_LOCKED');
      END IF;
      IF extensions.crypt(p_pin, v_credential.pin_hash) <> v_credential.pin_hash THEN
        v_attempts := CASE WHEN v_credential.locked_until IS NOT NULL THEN 1 ELSE v_credential.failed_attempts + 1 END;
        UPDATE dorm_private.member_credentials SET failed_attempts = v_attempts,
          locked_until = CASE WHEN v_attempts >= 5 THEN now() + interval '15 minutes' ELSE NULL END
          WHERE member_id = v_member.id;
        RETURN jsonb_build_object('error', 'PIN_INVALID');
      END IF;
      UPDATE dorm_private.member_credentials SET failed_attempts = 0, locked_until = NULL WHERE member_id = v_member.id;
    ELSE
      INSERT INTO public.members(dorm_id, name, role, avatar_color)
        VALUES (v_dorm.id, v_name, 'MEMBER', '#10B981') RETURNING * INTO v_member;
      INSERT INTO dorm_private.member_credentials(member_id, pin_hash)
        VALUES (v_member.id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));
      FOR v_task IN SELECT id FROM public.tasks WHERE dorm_id = v_dorm.id AND status = 'CLEAN' ORDER BY id LOOP
        PERFORM dorm_private.sync_roster(v_task);
      END LOOP;
    END IF;
  END IF;
  DELETE FROM dorm_private.member_sessions WHERE member_id=v_member.id
    AND auth_subject<>dorm_private.require_subject();
  INSERT INTO dorm_private.member_sessions(environment,auth_subject,member_id)
    VALUES('susu-example-project',dorm_private.require_subject(),v_member.id)
    ON CONFLICT(environment,auth_subject) DO UPDATE SET member_id=EXCLUDED.member_id,updated_at=now();
  RETURN jsonb_build_object('dorm', dorm_private.dorm_json(v_dorm.id), 'member', dorm_private.member_json(v_member));
END $$;

CREATE FUNCTION dorm_private.get_dorm_details(p_dorm_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.dorm_groups WHERE id = p_dorm_id FOR UPDATE;
  IF NOT dorm_private.is_member(p_dorm_id) THEN RAISE EXCEPTION '宿舍不存在或登录已失效' USING ERRCODE = '42501'; END IF;
  PERFORM dorm_private.expire_polls(p_dorm_id);
  RETURN jsonb_build_object('dorm', dorm_private.dorm_json(p_dorm_id),
    'members', coalesce((SELECT jsonb_agg(dorm_private.member_json(m) ORDER BY m.created_at, m.id)
      FROM public.members m WHERE m.dorm_id = p_dorm_id), '[]'::jsonb),
    'tasks', coalesce((SELECT jsonb_agg(dorm_private.task_json(t.id) ORDER BY t.created_at, t.id)
      FROM public.tasks t WHERE t.dorm_id = p_dorm_id), '[]'::jsonb),
    'logs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'taskId', l.task_id, 'taskTitle', t.title,
      'memberId', l.member_id, 'memberName', m.name, 'cleanedAt', l.cleaned_at, 'note', l.note) ORDER BY l.cleaned_at DESC, l.id)
      FROM public.cleaning_logs l JOIN public.tasks t ON t.id = l.task_id JOIN public.members m ON m.id = l.member_id
      WHERE t.dorm_id = p_dorm_id), '[]'::jsonb));
END $$;

CREATE FUNCTION dorm_private.create_cleaning_task(p_dorm_id uuid, p_actor_id uuid, p_title text, p_description text, p_member_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task uuid;
BEGIN
  PERFORM 1 FROM public.dorm_groups WHERE id = p_dorm_id FOR UPDATE;
  PERFORM dorm_private.require_actor(p_dorm_id, p_actor_id, true);
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '任务名称须为 1 至 100 字'; END IF;
  IF cardinality(p_member_ids) IS NULL OR cardinality(p_member_ids) = 0
    OR cardinality(p_member_ids) <> (SELECT count(DISTINCT requested.member_id) FROM unnest(p_member_ids) AS requested(member_id))
    OR EXISTS (SELECT 1 FROM unnest(p_member_ids) AS requested(member_id) WHERE NOT EXISTS
      (SELECT 1 FROM public.members m WHERE m.id = requested.member_id AND m.dorm_id = p_dorm_id)) THEN
    RAISE EXCEPTION '排班成员无效或重复';
  END IF;
  INSERT INTO public.tasks(dorm_id, title, description, member_cutoff)
    VALUES(p_dorm_id, btrim(p_title), coalesce(p_description, ''),
      (SELECT coalesce(max(join_order), 0) FROM public.members WHERE dorm_id = p_dorm_id)) RETURNING id INTO v_task;
  INSERT INTO public.task_rosters(task_id, member_id, order_index)
    SELECT v_task, id, (position - 1)::integer FROM unnest(p_member_ids) WITH ORDINALITY AS ids(id, position);
  RETURN dorm_private.task_json(v_task);
END $$;
CREATE FUNCTION dorm_private.update_task_roster(p_task_id uuid, p_actor_id uuid, p_member_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task public.tasks; v_current_member uuid; v_dorm uuid;
BEGIN
  SELECT dorm_id INTO v_dorm FROM public.tasks WHERE id = p_task_id;
  PERFORM 1 FROM public.dorm_groups WHERE id = v_dorm FOR UPDATE;
  PERFORM dorm_private.require_actor(v_dorm, p_actor_id, true);
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF v_task.status <> 'CLEAN' THEN RAISE EXCEPTION '投票或打扫进行中，暂不能调整排班'; END IF;
  IF cardinality(p_member_ids) IS NULL OR cardinality(p_member_ids) = 0
    OR cardinality(p_member_ids) <> (SELECT count(DISTINCT requested.member_id) FROM unnest(p_member_ids) AS requested(member_id))
    OR EXISTS (SELECT 1 FROM unnest(p_member_ids) AS requested(member_id) WHERE NOT EXISTS
      (SELECT 1 FROM public.members m WHERE m.id = requested.member_id AND m.dorm_id = v_dorm)) THEN
    RAISE EXCEPTION '排班成员无效或重复';
  END IF;
  IF cardinality(p_member_ids) <> (SELECT count(*) FROM public.task_rosters WHERE task_id = p_task_id)
    OR EXISTS (SELECT 1 FROM unnest(p_member_ids) AS requested(member_id) WHERE NOT EXISTS
      (SELECT 1 FROM public.task_rosters r WHERE r.task_id = p_task_id AND r.member_id = requested.member_id)) THEN
    RAISE EXCEPTION '目前仅支持调整原排班队列的顺序，不能增删成员';
  END IF;
  SELECT member_id INTO v_current_member FROM public.task_rosters WHERE task_id = p_task_id AND order_index = v_task.current_roster_index;
  IF NOT v_current_member = ANY(p_member_ids) THEN RAISE EXCEPTION '请保留本轮当班成员'; END IF;
  DELETE FROM public.task_rosters WHERE task_id = p_task_id;
  INSERT INTO public.task_rosters(task_id, member_id, order_index)
    SELECT p_task_id, id, (position - 1)::integer FROM unnest(p_member_ids) WITH ORDINALITY AS ids(id, position);
  UPDATE public.tasks SET current_roster_index = array_position(p_member_ids, v_current_member) - 1, updated_at = now() WHERE id = p_task_id;
  RETURN dorm_private.task_json(p_task_id);
END $$;

CREATE FUNCTION dorm_private.create_cleaning_poll(p_dorm_id uuid, p_task_id uuid, p_actor_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task public.tasks; v_actor public.members; v_target uuid; v_eligible uuid[]; v_threshold integer; v_poll uuid;
BEGIN
  PERFORM 1 FROM public.dorm_groups WHERE id = p_dorm_id FOR UPDATE;
  v_actor := dorm_private.require_actor(p_dorm_id, p_actor_id);
  PERFORM dorm_private.expire_polls(p_dorm_id);
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id AND dorm_id = p_dorm_id FOR UPDATE;
  IF NOT FOUND OR v_task.status <> 'CLEAN' THEN RAISE EXCEPTION '任务不存在或已有投票/待打扫任务'; END IF;
  SELECT member_id INTO v_target FROM public.task_rosters WHERE task_id = p_task_id AND order_index = v_task.current_roster_index;
  IF v_target IS NULL THEN RAISE EXCEPTION '排班尚未初始化'; END IF;
  SELECT array_agg(id ORDER BY id) INTO v_eligible FROM public.members WHERE dorm_id = p_dorm_id;
  v_threshold := ceil(cardinality(v_eligible) / 2.0)::integer;
  INSERT INTO public.polls(dorm_id, task_id, initiator_id, target_member_id, reason, threshold, eligible_member_ids)
    VALUES(p_dorm_id, p_task_id, p_actor_id, v_target, coalesce(p_reason, ''), v_threshold, v_eligible) RETURNING id INTO v_poll;
  INSERT INTO public.poll_votes(poll_id, member_id, decision) VALUES(v_poll, p_actor_id, 'AGREE');
  IF v_threshold <= 1 OR v_actor.role = 'LEADER' THEN
    UPDATE public.polls SET status = 'APPROVED', resolved_at = now(), updated_at = now() WHERE id = v_poll;
    UPDATE public.tasks SET status = 'PENDING_CLEAN', updated_at = now() WHERE id = p_task_id;
  ELSE
    UPDATE public.tasks SET status = 'VOTING', updated_at = now() WHERE id = p_task_id;
  END IF;
  RETURN dorm_private.poll_json(v_poll);
END $$;
CREATE FUNCTION dorm_private.cast_cleaning_vote(p_poll_id uuid, p_actor_id uuid, p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_poll public.polls; v_actor public.members; v_dorm uuid; v_agree integer; v_disagree integer; v_status text;
BEGIN
  SELECT dorm_id INTO v_dorm FROM public.polls WHERE id = p_poll_id;
  PERFORM 1 FROM public.dorm_groups WHERE id = v_dorm FOR UPDATE;
  v_actor := dorm_private.require_actor(v_dorm, p_actor_id);
  PERFORM dorm_private.expire_polls(v_dorm);
  SELECT * INTO v_poll FROM public.polls WHERE id = p_poll_id FOR UPDATE;
  IF v_poll.status <> 'ACTIVE' THEN RAISE EXCEPTION '投票已结束或已超时，请刷新'; END IF;
  IF NOT p_actor_id = ANY(v_poll.eligible_member_ids) THEN RAISE EXCEPTION '本次投票发起后加入的成员无法参与，请等待下一次投票'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('AGREE', 'DISAGREE') THEN RAISE EXCEPTION '无效选票'; END IF;
  INSERT INTO public.poll_votes(poll_id, member_id, decision) VALUES(p_poll_id, p_actor_id, p_decision)
    ON CONFLICT(poll_id, member_id) DO UPDATE SET decision = excluded.decision;
  SELECT count(*) FILTER (WHERE decision = 'AGREE'), count(*) FILTER (WHERE decision = 'DISAGREE')
    INTO v_agree, v_disagree FROM public.poll_votes WHERE poll_id = p_poll_id;
  v_status := CASE WHEN v_agree >= v_poll.threshold OR (v_actor.role = 'LEADER' AND p_decision = 'AGREE') THEN 'APPROVED'
    WHEN v_disagree > cardinality(v_poll.eligible_member_ids) - v_poll.threshold THEN 'REJECTED' ELSE 'ACTIVE' END;
  UPDATE public.polls SET status = v_status, updated_at = now(), resolved_at = CASE WHEN v_status <> 'ACTIVE' THEN now() ELSE NULL END WHERE id = p_poll_id;
  UPDATE public.tasks SET status = CASE v_status WHEN 'APPROVED' THEN 'PENDING_CLEAN' WHEN 'REJECTED' THEN 'CLEAN' ELSE 'VOTING' END,
    updated_at = now() WHERE id = v_poll.task_id;
  IF v_status = 'REJECTED' THEN PERFORM dorm_private.sync_roster(v_poll.task_id); END IF;
  RETURN jsonb_build_object('poll', dorm_private.poll_json(p_poll_id), 'task', dorm_private.task_json(v_poll.task_id));
END $$;
CREATE FUNCTION dorm_private.resolve_cleaning_poll(p_poll_id uuid, p_actor_id uuid, p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_poll public.polls; v_dorm uuid;
BEGIN
  SELECT dorm_id INTO v_dorm FROM public.polls WHERE id = p_poll_id;
  PERFORM 1 FROM public.dorm_groups WHERE id = v_dorm FOR UPDATE;
  PERFORM dorm_private.require_actor(v_dorm, p_actor_id, true);
  PERFORM dorm_private.expire_polls(v_dorm);
  SELECT * INTO v_poll FROM public.polls WHERE id = p_poll_id FOR UPDATE;
  IF v_poll.status <> 'ACTIVE' THEN RAISE EXCEPTION '投票已结束或已超时，请刷新'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION '请选择裁决结果'; END IF;
  UPDATE public.polls SET status = CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END, resolved_at = now(), updated_at = now() WHERE id = p_poll_id;
  UPDATE public.tasks SET status = CASE WHEN p_approve THEN 'PENDING_CLEAN' ELSE 'CLEAN' END, updated_at = now() WHERE id = v_poll.task_id;
  IF NOT p_approve THEN PERFORM dorm_private.sync_roster(v_poll.task_id); END IF;
  RETURN jsonb_build_object('poll', dorm_private.poll_json(p_poll_id), 'task', dorm_private.task_json(v_poll.task_id));
END $$;
CREATE FUNCTION dorm_private.complete_cleaning(p_task_id uuid, p_actor_id uuid, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_task public.tasks; v_actor public.members; v_dorm uuid; v_poll public.polls; v_count integer;
BEGIN
  SELECT dorm_id INTO v_dorm FROM public.tasks WHERE id = p_task_id;
  PERFORM 1 FROM public.dorm_groups WHERE id = v_dorm FOR UPDATE;
  v_actor := dorm_private.require_actor(v_dorm, p_actor_id);
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF v_task.status <> 'PENDING_CLEAN' THEN RAISE EXCEPTION '任务尚未进入待打扫状态，或已确认完成'; END IF;
  SELECT p.* INTO v_poll FROM public.polls p WHERE p.task_id = p_task_id AND p.status = 'APPROVED'
    AND NOT EXISTS (SELECT 1 FROM public.cleaning_logs l WHERE l.poll_id = p.id)
    ORDER BY p.created_at DESC, p.id DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '找不到本轮清洁任务'; END IF;
  IF v_actor.id <> v_poll.target_member_id AND v_actor.role <> 'LEADER' THEN RAISE EXCEPTION '只有本轮当班成员或舍长能确认完成' USING ERRCODE = '42501'; END IF;
  -- Unique poll_id plus task lock make repeated/concurrent completion harmless to the queue.
  INSERT INTO public.cleaning_logs(task_id, member_id, poll_id, note)
    VALUES(p_task_id, v_poll.target_member_id, v_poll.id, CASE WHEN v_actor.id <> v_poll.target_member_id
      THEN left(coalesce(p_note, ''), 900) || '（由舍长 ' || v_actor.name || ' 代确认）' ELSE coalesce(p_note, '') END);
  UPDATE public.tasks SET status = 'CLEAN', last_cleaned_at = now(), last_cleaned_by = v_poll.target_member_id, updated_at = now() WHERE id = p_task_id;
  PERFORM dorm_private.sync_roster(p_task_id);
  SELECT count(*) INTO v_count FROM public.task_rosters WHERE task_id = p_task_id;
  UPDATE public.tasks SET current_roster_index = (v_task.current_roster_index + 1) % v_count WHERE id = p_task_id;
  RETURN dorm_private.task_json(p_task_id);
END $$;

-- No direct client writes. RLS also protects Realtime subscriptions and direct reads.
ALTER TABLE public.dorm_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cleaning_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.member_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dorm_groups, public.members, public.tasks, public.task_rosters,
  public.polls, public.poll_votes, public.cleaning_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE dorm_private.member_credentials FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.members_join_order_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.dorm_groups, public.members, public.tasks, public.task_rosters,
  public.polls, public.poll_votes, public.cleaning_logs TO anon, authenticated;
CREATE POLICY dorm_read ON public.dorm_groups FOR SELECT TO anon, authenticated USING (dorm_private.is_member(id));
CREATE POLICY members_read ON public.members FOR SELECT TO anon, authenticated USING (dorm_private.is_member(dorm_id));
CREATE POLICY tasks_read ON public.tasks FOR SELECT TO anon, authenticated USING (dorm_private.is_member(dorm_id));
CREATE POLICY rosters_read ON public.task_rosters FOR SELECT TO anon, authenticated USING (dorm_private.can_read_task(task_id));
CREATE POLICY polls_read ON public.polls FOR SELECT TO anon, authenticated USING (dorm_private.is_member(dorm_id));
CREATE POLICY votes_read ON public.poll_votes FOR SELECT TO anon, authenticated USING (dorm_private.can_read_poll(poll_id));
CREATE POLICY logs_read ON public.cleaning_logs FOR SELECT TO anon, authenticated USING (dorm_private.can_read_task(task_id));

CREATE FUNCTION public.join_or_create_dorm(p_dorm_name text, p_dorm_code text, p_member_name text, p_pin text, p_is_creating boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.join_or_create_dorm(p_dorm_name, p_dorm_code, p_member_name, p_pin, p_is_creating); END $$;
CREATE FUNCTION public.get_dorm_details(p_dorm_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.get_dorm_details(p_dorm_id); END $$;
CREATE FUNCTION public.create_cleaning_task(p_dorm_id uuid, p_actor_id uuid, p_title text, p_description text, p_member_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.create_cleaning_task(p_dorm_id, p_actor_id, p_title, p_description, p_member_ids); END $$;
CREATE FUNCTION public.update_task_roster(p_task_id uuid, p_actor_id uuid, p_member_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.update_task_roster(p_task_id, p_actor_id, p_member_ids); END $$;
CREATE FUNCTION public.create_cleaning_poll(p_dorm_id uuid, p_task_id uuid, p_actor_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.create_cleaning_poll(p_dorm_id, p_task_id, p_actor_id, p_reason); END $$;
CREATE FUNCTION public.cast_cleaning_vote(p_poll_id uuid, p_actor_id uuid, p_decision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.cast_cleaning_vote(p_poll_id, p_actor_id, p_decision); END $$;
CREATE FUNCTION public.resolve_cleaning_poll(p_poll_id uuid, p_actor_id uuid, p_approve boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.resolve_cleaning_poll(p_poll_id, p_actor_id, p_approve); END $$;
CREATE FUNCTION public.complete_cleaning(p_task_id uuid, p_actor_id uuid, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.complete_cleaning(p_task_id, p_actor_id, p_note); END $$;


CREATE FUNCTION public.restore_member_session(p_dorm_id uuid,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.members;
BEGIN
  PERFORM dorm_private.lock_identity();
  SELECT * INTO m FROM public.members WHERE id=p_member_id AND dorm_id=p_dorm_id
    AND id=dorm_private.current_member_id();
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('dorm',dorm_private.dorm_json(m.dorm_id),'member',dorm_private.member_json(m));
END $$;
CREATE FUNCTION public.logout_member_session() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM dorm_private.lock_identity();
  DELETE FROM dorm_private.member_sessions WHERE environment='susu-example-project' AND auth_subject=dorm_private.require_subject();
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA dorm_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION dorm_private.is_member(uuid),dorm_private.can_read_task(uuid),dorm_private.can_read_poll(uuid) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.join_or_create_dorm(text,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.join_or_create_dorm(text,text,text,text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.get_dorm_details(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_dorm_details(uuid) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.create_cleaning_task(uuid,uuid,text,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_cleaning_task(uuid,uuid,text,text,uuid[]) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.update_task_roster(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.update_task_roster(uuid,uuid,uuid[]) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.create_cleaning_poll(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_cleaning_poll(uuid,uuid,uuid,text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.cast_cleaning_vote(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cast_cleaning_vote(uuid,uuid,text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.resolve_cleaning_poll(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_cleaning_poll(uuid,uuid,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.complete_cleaning(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_cleaning(uuid,uuid,text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.restore_member_session(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.restore_member_session(uuid,uuid) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.logout_member_session() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.logout_member_session() TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
