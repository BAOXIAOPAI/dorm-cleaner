const assert=require('node:assert/strict');
const {Pool}=require('pg');
const pool=new Pool({host:'/var/run/postgresql',database:'susu_cvm_test',user:'susu_api',max:1});
(async()=>{
  try {
    const who=(await pool.query('SELECT session_user,current_user')).rows[0];
    assert.equal(who.session_user,'susu_api');assert.equal(who.current_user,'susu_api');
    for(const sql of ['SET ROLE service_role','SELECT * FROM cvm_auth.sessions','SELECT public.maintain_notifications()','SELECT cvm_auth.prune_sessions()']) {
      await assert.rejects(pool.query(sql),e=>e.code==='42501');
    }
    const db=await pool.connect();
    try {
      await db.query('BEGIN');await db.query('SET LOCAL ROLE anon');
      await assert.rejects(db.query('SELECT * FROM dorm_private.member_credentials'),e=>e.code==='42501');
      await db.query('ROLLBACK');
      const current=(await db.query('SELECT current_user')).rows[0].current_user;
      assert.equal(current,'susu_api');
    } finally {db.release();}
    console.log('{"ok":true,"realPeerLogin":true,"workerEscalationDenied":true,"privateTablesDenied":true,"transactionRoleReset":true}');
  } finally {await pool.end();}
})().catch(()=>{console.error('{"ok":false,"code":"RUNTIME_ROLE_CHECK_FAILED"}');process.exitCode=1;});
