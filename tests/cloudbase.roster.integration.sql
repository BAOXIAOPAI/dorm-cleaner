\set ON_ERROR_STOP on
-- Establish and test the original deployed schema first, then test its additive upgrade.
\ir cloudbase.business.integration.sql
\ir ../cloudbase/migrations/20261101101000_manual_task_rosters.sql
DO $$
DECLARE leader jsonb; a jsonb; b jsonb; outsider jsonb; t jsonb; p jsonb; r jsonb; d jsonb; newcomer jsonb;
  task_id uuid; dorm_id uuid; leader_id uuid; a_id uuid; b_id uuid; voters jsonb; old_poll uuid;
BEGIN
 SET LOCAL ROLE anon;
 PERFORM pg_temp.become(41);
 leader:=public.join_or_create_dorm('排班升级合成','', '舍长','5678',true);
 dorm_id:=(leader#>>'{dorm,id}')::uuid; leader_id:=(leader#>>'{member,id}')::uuid;
 t:=public.create_cleaning_task(dorm_id,leader_id,'仅指定成员','',ARRAY[leader_id]);task_id:=(t->>'id')::uuid;
 PERFORM pg_temp.become(42);a:=public.join_or_create_dorm('',leader#>>'{dorm,code}','甲','5678',false);a_id:=(a#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(43);b:=public.join_or_create_dorm('',leader#>>'{dorm,code}','乙','5678',false);b_id:=(b#>>'{member,id}')::uuid;
 d:=public.get_dorm_details(dorm_id);
 PERFORM pg_temp.assert_true(jsonb_array_length(d#>'{tasks,0,rosters}')=1,'joining never enrolls new members');
 PERFORM pg_temp.expect_error(format('select public.configure_task_roster(%L,%L,%L::uuid[])',task_id,b_id,ARRAY[b_id]),'权限');
 PERFORM pg_temp.become(41);
 t:=public.configure_task_roster(task_id,leader_id,ARRAY[a_id,b_id]);
 PERFORM pg_temp.assert_true(t#>>'{rosters,0,memberId}'=a_id::text AND t->>'currentRosterIndex'='0','CLEAN reassignment applies immediately and removes leader');
 PERFORM pg_temp.expect_error(format('select public.configure_task_roster(%L,%L,%L::uuid[])',task_id,leader_id,ARRAY[]::uuid[]),'无效');
 PERFORM pg_temp.expect_error(format('select public.configure_task_roster(%L,%L,%L::uuid[])',task_id,leader_id,ARRAY[a_id,a_id]),'无效');
 PERFORM pg_temp.become(44);outsider:=public.join_or_create_dorm('另一间','', '外部','5678',true);
 PERFORM pg_temp.become(41);
 PERFORM pg_temp.expect_error(format('select public.configure_task_roster(%L,%L,%L::uuid[])',task_id,leader_id,ARRAY[(outsider#>>'{member,id}')::uuid]),'无效');
 PERFORM pg_temp.become(42);
 p:=public.create_cleaning_poll(dorm_id,task_id,a_id,'进行中换班');voters:=p->'eligibleMemberIds';
 PERFORM pg_temp.become(41);
 t:=public.configure_task_roster(task_id,leader_id,ARRAY[b_id]);
 PERFORM pg_temp.assert_true(t#>>'{activePoll,targetMemberId}'=b_id::text AND t#>'{activePoll,eligibleMemberIds}'=voters
   AND t#>>'{activePoll,threshold}'=p->>'threshold' AND t#>>'{activePoll,agreeCount}'='1','VOTING retarget preserves electorate, threshold and vote');
 PERFORM pg_temp.become(43);r:=public.cast_cleaning_vote((p->>'id')::uuid,b_id,'AGREE');
 PERFORM pg_temp.assert_true(r#>>'{task,status}'='PENDING_CLEAN','existing poll can approve after reassignment');
 PERFORM pg_temp.become(41);t:=public.configure_task_roster(task_id,leader_id,ARRAY[a_id,leader_id]);
 PERFORM pg_temp.become(43);
 PERFORM pg_temp.expect_error(format('select public.complete_cleaning(%L,%L,%L)',task_id,b_id,''),'只有本轮');
 PERFORM pg_temp.become(41);t:=public.complete_cleaning(task_id,leader_id,'改派后代确认');old_poll:=(p->>'id')::uuid;
 PERFORM pg_temp.assert_true(t#>>'{rosters,1,memberId}'=leader_id::text AND t->>'currentRosterIndex'='1','completion advances once in configured queue');
 d:=public.get_dorm_details(dorm_id);
 PERFORM pg_temp.assert_true(d#>>'{logs,0,memberId}'=a_id::text,'completion credits reassigned cleaner');
 PERFORM pg_temp.expect_error(format('select public.complete_cleaning(%L,%L,%L)',task_id,leader_id,''),'已确认');
 PERFORM public.configure_task_roster(task_id,leader_id,ARRAY[b_id]);
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT target_member_id=a_id FROM public.polls WHERE id=old_poll),'completed poll history never rewritten');
 PERFORM pg_temp.assert_true((SELECT count(*) FROM public.cleaning_logs l WHERE l.task_id=(t->>'id')::uuid)=1,'one completion');
 SET LOCAL ROLE anon;
 PERFORM pg_temp.expect_error('select * from dorm_private.roster_changes','permission denied');
 PERFORM pg_temp.become(42);p:=public.create_cleaning_poll(dorm_id,task_id,a_id,'过期不加人');
 PERFORM pg_temp.become(45);newcomer:=public.join_or_create_dorm('',leader#>>'{dorm,code}','后来者','5678',false);
 PERFORM pg_temp.expect_error(format('select public.cast_cleaning_vote(%L,%L,%L)',p->>'id',newcomer#>>'{member,id}','AGREE'),'发起后加入');
 RESET ROLE;
 UPDATE public.polls SET expires_at=now()-interval '1 second' WHERE id=(p->>'id')::uuid;
 SET LOCAL ROLE anon;
 d:=public.get_dorm_details(dorm_id);
 PERFORM pg_temp.assert_true(d#>>'{tasks,0,status}'='CLEAN' AND jsonb_array_length(d#>'{tasks,0,rosters}')=1,'expiry never enrolls a newcomer');
 RAISE NOTICE 'PASS manual subsets, immediate CLEAN/VOTING/PENDING reassignment, permissions, frozen electorate and immutable completion';
END $$;
