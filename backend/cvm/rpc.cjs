// Every identifier and cast comes from this server-owned list, never HTTP input.
const member = { p_dorm_id: 'uuid', p_member_id: 'uuid' };
const task = { p_task_id: 'uuid', p_actor_id: 'uuid' };
const clientRpc = Object.freeze({
  join_or_create_dorm: { p_dorm_name: 'text', p_dorm_code: 'text', p_member_name: 'text', p_pin: 'text', p_is_creating: 'boolean' },
  restore_member_session: member,
  logout_member_session: {},
  get_dorm_details: { p_dorm_id: 'uuid' },
  sync_dorm: member,
  read_member_messages: { ...member, p_notification_id: 'uuid' },
  mark_notification_read: { p_notification_id: 'uuid' },
  create_cleaning_task: { p_dorm_id: 'uuid', p_actor_id: 'uuid', p_title: 'text', p_description: 'text', p_member_ids: 'uuid[]' },
  configure_task_roster: { ...task, p_member_ids: 'uuid[]' },
  create_cleaning_poll: { p_dorm_id: 'uuid', p_task_id: 'uuid', p_actor_id: 'uuid', p_reason: 'text' },
  cast_cleaning_vote: { p_poll_id: 'uuid', p_actor_id: 'uuid', p_decision: 'text' },
  resolve_cleaning_poll: { p_poll_id: 'uuid', p_actor_id: 'uuid', p_approve: 'boolean' },
  complete_cleaning: { ...task, p_note: 'text' },
  register_push_installation: { ...member, p_installation_id: 'uuid', p_registration_id: 'text', p_app_version: 'text' },
  unregister_push_installation: { p_installation_id: 'uuid' },
  submit_diagnostic_report: { p_report: 'jsonb', p_member_id: 'uuid' },
});
const workerRpc = Object.freeze({
  maintain_notifications: {}, get_notification_delivery_state: {},
  claim_push_notifications: { p_limit: 'integer' },
  validate_push_claim: { p_notification_id: 'uuid', p_claim_token: 'uuid' },
  persist_push_request: { p_notification_id: 'uuid', p_claim_token: 'uuid', p_request: 'jsonb' },
  finish_push_notification: { p_notification_id: 'uuid', p_claim_token: 'uuid', p_result: 'text', p_provider_message_id: 'text', p_error_code: 'text' },
  set_push_delivery_enabled: { p_enabled: 'boolean' },
});
function rpcQuery(registry, name, args) {
  if (!Object.hasOwn(registry, name) || !args || typeof args !== 'object' || Array.isArray(args)) {
    throw Object.assign(new Error('INVALID_RPC'), { status: 400, code: 'INVALID_RPC' });
  }
  const spec = registry[name];
  if (Object.keys(args).some(key => !Object.hasOwn(spec, key))
    || Object.keys(spec).some(key => !Object.hasOwn(args, key) && !(name === 'read_member_messages' && key === 'p_notification_id'))) {
    throw Object.assign(new Error('INVALID_ARGS'), { status: 400, code: 'INVALID_ARGS' });
  }
  const values = [];
  const params = Object.entries(spec).filter(([key]) => Object.hasOwn(args, key)).map(([key, type]) => {
    values.push(type === 'jsonb' ? JSON.stringify(args[key]) : args[key]);
    return `${key} => $${values.length}::${type}`;
  });
  return { text: `SELECT public.${name}(${params.join(', ')}) AS result`, values };
}
async function transaction(pool, run) {
  const db = await pool.connect();
  let discarded = false;
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL statement_timeout = '8s'");
    await db.query("SET LOCAL lock_timeout = '3s'");
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    // Discard a connection if rollback itself fails; never return dirty role/claims to the pool.
    try { await db.query('ROLLBACK'); } catch { discarded = true; db.release(true); throw error; }
    throw error;
  } finally { if (!discarded) db.release(); }
}
module.exports = { clientRpc, workerRpc, rpcQuery, transaction };
