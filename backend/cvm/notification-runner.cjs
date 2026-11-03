const { Pool } = require('pg');
const { workerRpc, rpcQuery, transaction } = require('./rpc.cjs');
const { createDirectNotificationWorker } = require('./worker.cjs');
const pool = new Pool({ max: 4, connectionTimeoutMillis: 3000, idleTimeoutMillis: 1000, application_name: 'susu-cvm-notifications' });
pool.on('error', () => console.error('{"event":"pool_error"}'));
const rpc = (name, args) => transaction(pool, async db => {
  await db.query('SET LOCAL ROLE service_role');
  return (await db.query(rpcQuery(workerRpc, name, args))).rows[0].result;
});
(async () => {
  try {
    await pool.query('SELECT cvm_auth.prune_sessions()');
    const result = await createDirectNotificationWorker(key => process.env[key], rpc)();
    console.log(JSON.stringify(result));
  } catch {
    console.error('{"event":"notification_run_failed"}'); process.exitCode = 1;
  } finally { await pool.end(); }
})();
