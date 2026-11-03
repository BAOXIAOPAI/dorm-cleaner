// Only compare these two known synthetic databases, without printing any records.
const assert=require('node:assert/strict');
const {Pool}=require('pg');
const quote=s=>'"'+s.replaceAll('"','""')+'"';
const source=new Pool({host:'/var/run/postgresql',database:'susu_cvm_test',user:'postgres',max:1});
const restored=new Pool({host:'/var/run/postgresql',database:'susu_cvm_restore_test',user:'postgres',max:1});
(async()=>{
  try {
    const tables=await source.query("SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','dorm_private','cvm_auth') ORDER BY schemaname,tablename");
    let rows=0;
    for(const t of tables.rows) {
      const sql=`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS data FROM ${quote(t.schemaname)}.${quote(t.tablename)} t`;
      const a=(await source.query(sql)).rows[0].data,b=(await restored.query(sql)).rows[0].data;
      assert.deepEqual(b,a,`Restore mismatch: ${t.schemaname}.${t.tablename}`);rows+=a.length;
    }
    const grants="SELECT table_schema,table_name,grantee,privilege_type FROM information_schema.role_table_grants WHERE table_schema IN ('public','dorm_private','cvm_auth') ORDER BY 1,2,3,4";
    assert.deepEqual((await restored.query(grants)).rows,(await source.query(grants)).rows);
    const functions="SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),p.prosecdef,p.proacl FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','dorm_private','cvm_auth','auth') ORDER BY 1,2,3";
    assert.deepEqual((await restored.query(functions)).rows,(await source.query(functions)).rows);
    const policies="SELECT * FROM pg_policies WHERE schemaname IN ('public','dorm_private','cvm_auth') ORDER BY schemaname,tablename,policyname";
    assert.deepEqual((await restored.query(policies)).rows,(await source.query(policies)).rows);
    const rls="SELECT n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','dorm_private','cvm_auth') AND c.relkind='r' ORDER BY 1,2";
    assert.deepEqual((await restored.query(rls)).rows,(await source.query(rls)).rows);
    console.log(JSON.stringify({ok:true,tables:tables.rows.length,rows,tableGrantsMatch:true,functionPermissionsMatch:true,rlsMatch:true}));
  } finally {await source.end();await restored.end();}
})().catch(()=>{console.error('{"ok":false,"code":"RESTORE_MISMATCH"}');process.exitCode=1;});
