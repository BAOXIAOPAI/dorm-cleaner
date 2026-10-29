-- Restore the previous creation behavior; existing dorms and tasks remain unchanged.
BEGIN;
CREATE OR REPLACE FUNCTION dorm_private.join_or_create_dorm(
  p_dorm_name text, p_dorm_code text, p_member_name text, p_pin text, p_is_creating boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_dorm public.dorm_groups; v_member public.members; v_credential dorm_private.member_credentials;
  v_code text; v_task uuid; v_name text := btrim(p_member_name); v_attempts integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE = '42501'; END IF;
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
    INSERT INTO public.members(dorm_id, auth_user_id, name, role)
      VALUES (v_dorm.id, auth.uid(), v_name, 'LEADER') RETURNING * INTO v_member;
    INSERT INTO dorm_private.member_credentials(member_id, pin_hash)
      VALUES (v_member.id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));
    UPDATE public.dorm_groups SET leader_id = v_member.id WHERE id = v_dorm.id;
    INSERT INTO public.tasks(dorm_id, title, description, member_cutoff) VALUES
      (v_dorm.id, '卫生间深度保洁', '洗手台、马桶和地面清洁', v_member.join_order),
      (v_dorm.id, '洗漱水池与镜面清洁', '清理水垢、毛发并擦亮镜面', v_member.join_order);
    INSERT INTO public.task_rosters(task_id, member_id, order_index)
      SELECT id, v_member.id, 0 FROM public.tasks WHERE dorm_id = v_dorm.id;
  ELSE
    SELECT * INTO v_dorm FROM public.dorm_groups WHERE code = upper(btrim(p_dorm_code)) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '邀请码不正确，请核对后重试'; END IF;
    SELECT * INTO v_member FROM public.members WHERE dorm_id = v_dorm.id AND name = v_name FOR UPDATE;
    IF FOUND THEN
      SELECT * INTO v_credential FROM dorm_private.member_credentials WHERE member_id = v_member.id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '成员凭据不存在，请联系舍长'; END IF;
      IF v_credential.locked_until > now() THEN
        RETURN jsonb_build_object('error', 'PIN 尝试过多，请 15 分钟后重试');
      END IF;
      IF extensions.crypt(p_pin, v_credential.pin_hash) <> v_credential.pin_hash THEN
        v_attempts := CASE WHEN v_credential.locked_until IS NOT NULL THEN 1 ELSE v_credential.failed_attempts + 1 END;
        UPDATE dorm_private.member_credentials SET failed_attempts = v_attempts,
          locked_until = CASE WHEN v_attempts >= 5 THEN now() + interval '15 minutes' ELSE NULL END
          WHERE member_id = v_member.id;
        RETURN jsonb_build_object('error', '昵称已存在且 PIN 不匹配（连续失败 5 次会锁定 15 分钟）');
      END IF;
      IF EXISTS (SELECT 1 FROM public.members WHERE dorm_id = v_dorm.id AND auth_user_id = auth.uid() AND id <> v_member.id) THEN
        RAISE EXCEPTION '此设备已登录本宿舍的其他成员，请先退出再切换账号';
      END IF;
      UPDATE public.members SET auth_user_id = auth.uid() WHERE id = v_member.id RETURNING * INTO v_member;
      UPDATE dorm_private.member_credentials SET failed_attempts = 0, locked_until = NULL WHERE member_id = v_member.id;
    ELSE
      IF EXISTS (SELECT 1 FROM public.members WHERE dorm_id = v_dorm.id AND auth_user_id = auth.uid()) THEN
        RAISE EXCEPTION '此设备已登录本宿舍，请先退出再创建新成员';
      END IF;
      INSERT INTO public.members(dorm_id, auth_user_id, name, role, avatar_color)
        VALUES (v_dorm.id, auth.uid(), v_name, 'MEMBER', '#10B981') RETURNING * INTO v_member;
      INSERT INTO dorm_private.member_credentials(member_id, pin_hash)
        VALUES (v_member.id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)));
      FOR v_task IN SELECT id FROM public.tasks WHERE dorm_id = v_dorm.id AND status = 'CLEAN' ORDER BY id LOOP
        PERFORM dorm_private.sync_roster(v_task);
      END LOOP;
    END IF;
  END IF;
  RETURN jsonb_build_object('dorm', dorm_private.dorm_json(v_dorm.id), 'member', dorm_private.member_json(v_member));
END $$;

COMMIT;
